import { createServer, constants, type Http2Server, type ServerHttp2Stream } from 'node:http2'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prepareSources } from '../src/main/importers'
import { encodeField, grpcFrame, isGrpcReflection, isGrpcUrl } from '../src/main/importers/grpc-reflection'
import { fetchImportUrl } from '../src/main/importers/source'

// Protobuf à mão, para o servidor de teste: varint e length-delimited.
const varint = (field: number, n: number) => {
  const out = [(field << 3) | 0]
  let v = n
  while (v > 0x7f) {
    out.push((v & 0x7f) | 0x80)
    v >>>= 7
  }
  out.push(v)
  return Uint8Array.from(out)
}
const join = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((p) => [...p]))
const msg = (field: number, ...parts: Uint8Array[]) => encodeField(field, join(...parts))
const str = encodeField

const field = (name: string, num: number, type: number, opts: { typeName?: string; repeated?: boolean } = {}) =>
  msg(2, str(1, name), varint(3, num), varint(4, opts.repeated ? 3 : 1), varint(5, type), ...(opts.typeName ? [str(6, opts.typeName)] : []))

const LOJA = join(
  str(1, 'loja/v1/loja.proto'),
  str(2, 'loja.v1'),
  str(3, 'google/protobuf/timestamp.proto'),
  str(3, 'loja/v1/comum.proto'),
  msg(
    4,
    str(1, 'CriarPedido'),
    field('cliente_id', 1, 9),
    field('itens', 2, 11, { typeName: '.loja.v1.Item', repeated: true }),
    field('etiquetas', 3, 11, { typeName: '.loja.v1.CriarPedido.EtiquetasEntry', repeated: true }),
    field('quando', 4, 11, { typeName: '.google.protobuf.Timestamp' }),
    field('situacao', 5, 14, { typeName: '.loja.v1.Situacao' }),
    msg(3, str(1, 'EtiquetasEntry'), field('key', 1, 9), field('value', 2, 9), msg(7, varint(7, 1)))
  ),
  msg(4, str(1, 'Pedido'), field('id', 1, 9)),
  msg(
    6,
    str(1, 'Pedidos'),
    msg(2, str(1, 'Criar'), str(2, '.loja.v1.CriarPedido'), str(3, '.loja.v1.Pedido')),
    msg(2, str(1, 'Enviar'), str(2, '.loja.v1.Item'), str(3, '.loja.v1.Pedido'), varint(5, 1))
  )
)
// Dependência que o servidor manda quando pedida pelo nome.
const COMUM = join(str(1, 'loja/v1/comum.proto'), str(2, 'loja.v1'), msg(4, str(1, 'Item'), field('sku', 1, 3)), msg(5, str(1, 'Situacao'), msg(2, str(1, 'ABERTO')), msg(2, str(1, 'PAGO'))))

function parseFrames(buf: Buffer): Buffer[] {
  const out: Buffer[] = []
  let i = 0
  while (i + 5 <= buf.length) {
    const len = buf.readUInt32BE(i + 1)
    out.push(buf.subarray(i + 5, i + 5 + len))
    i += 5 + len
  }
  return out
}

/** O pedido do reflection: o primeiro campo que vier (3 file_by_filename, 4 file_containing_symbol, 7 list_services). */
function requestOf(m: Buffer): { field: number; value: string } {
  const key = m[0]!
  const len = m[1]!
  return { field: key >>> 3, value: m.subarray(2, 2 + len).toString() }
}

describe('import de gRPC pelo server reflection', () => {
  let server: Http2Server
  let port = 0
  const paths: string[] = []

  beforeAll(async () => {
    server = createServer()
    server.on('stream', (stream: ServerHttp2Stream, headers) => {
      const path = String(headers[constants.HTTP2_HEADER_PATH])
      paths.push(path)
      if (path.includes('.v1.')) {
        // Só o v1alpha, como muitos servidores ainda.
        stream.respond({ ':status': 200, 'content-type': 'application/grpc', 'grpc-status': '12', 'grpc-message': 'unknown service' }, { endStream: true })
        return
      }
      stream.respond({ ':status': 200, 'content-type': 'application/grpc' }, { waitForTrailers: true })
      stream.on('wantTrailers', () => stream.sendTrailers({ 'grpc-status': '0' }))
      stream.on('data', (chunk: Buffer) => {
        for (const m of parseFrames(chunk)) {
          const r = requestOf(m)
          let answer: Uint8Array
          if (r.field === 7) answer = msg(6, msg(1, str(1, 'loja.v1.Pedidos')), msg(1, str(1, 'grpc.reflection.v1alpha.ServerReflection')))
          else if (r.field === 4 && r.value === 'loja.v1.Pedidos') answer = msg(4, str(1, LOJA))
          else if (r.field === 3 && r.value === 'loja/v1/comum.proto') answer = msg(4, str(1, COMUM))
          else answer = msg(7, varint(1, 5), str(2, `not found: ${r.value}`))
          stream.write(grpcFrame(answer))
        }
      })
      stream.on('end', () => stream.end())
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    port = (server.address() as AddressInfo).port
  })
  afterAll(() => server.close())

  it('lista os serviços, pede os arquivos com as dependências e monta os endpoints com o endereço do servidor', async () => {
    expect(isGrpcUrl(`grpc://127.0.0.1:${port}`)).toBe(true)
    expect(isGrpcUrl('https://x')).toBe(false)
    const data = await fetchImportUrl(`grpc://127.0.0.1:${port}`)
    expect(isGrpcReflection(data)).toBe(true)
    // Tentou o v1, recebeu UNIMPLEMENTED e falou o v1alpha.
    expect(paths).toEqual(['/grpc.reflection.v1.ServerReflection/ServerReflectionInfo', '/grpc.reflection.v1alpha.ServerReflection/ServerReflectionInfo'])

    const prepared = prepareSources([{ file: `grpc://127.0.0.1:${port}`, data, location: `grpc://127.0.0.1:${port}` }])
    expect(prepared.result.errors).toEqual([])
    expect(prepared.invalid).toEqual([])
    expect(prepared.result.sources).toEqual([{ file: `grpc://127.0.0.1:${port}`, kind: 'proto', name: 'loja.v1 (gRPC)' }])
    const [c] = prepared.result.connectors
    expect(c).toMatchObject({ id: 'loja-v1', config: { baseUrl: `grpc://127.0.0.1:${port}` } })
    expect(c!.endpoints!.map((e) => [e.name, e.path])).toEqual([
      ['Pedidos.Criar', '/loja.v1.Pedidos/Criar'],
      ['Pedidos.Enviar', '/loja.v1.Pedidos/Enviar']
    ])
    // Os tipos da dependência (Item, Situacao) entram no exemplo; o map vira objeto; sem .proto no endpoint.
    expect(c!.endpoints![0]!.plugin).toEqual({
      adapter: 'grpc',
      config: {
        service: 'loja.v1.Pedidos',
        method: 'Criar',
        message: { clienteId: 'texto', itens: [{ sku: '0' }], etiquetas: {}, quando: '2024-01-01T00:00:00Z', situacao: 'ABERTO' }
      }
    })
    expect(c!.endpoints![1]!.plugin!.config!['message']).toEqual([{ sku: '0' }])
    expect(prepared.result.warnings.map((w) => w.message).join('\n')).not.toContain('GRPC_URL')
  })

  it('servidor sem reflection dá um erro claro', async () => {
    const closed = createServer()
    closed.on('stream', (stream) => stream.respond({ ':status': 200, 'content-type': 'application/grpc', 'grpc-status': '12', 'grpc-message': 'unknown service' }, { endStream: true }))
    await new Promise<void>((r) => closed.listen(0, '127.0.0.1', r))
    try {
      await expect(fetchImportUrl(`grpc://127.0.0.1:${(closed.address() as AddressInfo).port}`)).rejects.toThrow(/unknown service/)
    } finally {
      closed.close()
    }
  })
})
