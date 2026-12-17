import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createHttpDispatcher } from '@vvpost/core/http/dispatcher'
import { writeZip } from '@vvpost/core/plugins/archive'
import { createMcpServer, type JsonRpcResponse, type McpServer } from '../src/main/mcp/server'
import { CONTEXT_ZIP_LIMITS, UPLOAD_PART_MAX, UPLOAD_SESSION_FILES } from '../src/main/mcp/context-tools'

/**
 * Iniciar um projeto com arquivos de contexto pelo MCP (contrato do relay v2, 2.4): enviar_arquivo em partes e
 * iniciar_projeto, que cria o projeto e o Git, grava em contexto/, extrai o .zip pelo leitor seguro e faz o commit.
 */
const dirs: string[] = []
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'vvpost-mcp-contexto-'))
  dirs.push(d)
  return d
}
const http = createHttpDispatcher()
afterAll(async () => {
  await http.close()
  for (const d of dirs) rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

let nextId = 1
type Result = { isError: boolean; structuredContent?: Record<string, any>; content: { text: string }[] }
const serverIn = (workspaceDir: string) => createMcpServer({ workspaceDir, http, auth: createAuthEngine(), uploadsDir: tmp(), trackExternalEdits: false })
async function call(server: McpServer, name: string, args: Record<string, unknown>) {
  const reply = (await server.handle({ jsonrpc: '2.0', id: nextId++, method: 'tools/call', params: { name, arguments: args } })) as JsonRpcResponse
  const r = reply.result as Result
  return { ...r, data: (r.structuredContent ?? JSON.parse(r.content[0]!.text)) as Record<string, any> }
}
const b64 = (data: string | Buffer) => Buffer.from(data).toString('base64')
const sha = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
const gitLog = (dir: string) => execFileSync('git', ['log', '--format=%s', '--name-only'], { cwd: dir, encoding: 'utf8' })

/** Manda um arquivo inteiro numa sessão (nova, sem upload), em partes do tamanho pedido. */
async function upload(server: McpServer, nome: string, data: Buffer, size = 4, id?: string) {
  const parts = Math.max(1, Math.ceil(data.length / size))
  let r!: Awaited<ReturnType<typeof call>>
  for (let i = 0; i < parts; i++) {
    r = await call(server, 'enviar_arquivo', { ...(id && { upload: id }), nome, base64: b64(data.subarray(i * size, (i + 1) * size)), parte: i + 1, total_partes: parts })
    expect(r.isError, JSON.stringify(r.data)).toBe(false)
    id = r.data['upload']
  }
  return r.data
}

describe('enviar_arquivo', () => {
  it('partes fora de ordem e repetidas valem; o arquivo fecha com o sha256 conferido', async () => {
    const server = serverIn(tmp())
    const text = 'abcdefghij'
    const first = await call(server, 'enviar_arquivo', { nome: '../../pasta/relatório.md', base64: b64('ghij'), parte: 3, total_partes: 3, sha256: sha(text) })
    expect(first.isError).toBe(false)
    expect(first.data).toMatchObject({ nome: 'relatório.md', recebidas: 1, total_partes: 3, completo: false, bytes: 4, faltam: [1, 2] })
    const upload = first.data['upload'] as string
    expect(upload).toMatch(/^[0-9a-f]{32}$/)
    // Repetida com o mesmo conteúdo: nada muda.
    expect((await call(server, 'enviar_arquivo', { upload, nome: 'relatório.md', base64: b64('ghij'), parte: 3, total_partes: 3 })).data).toMatchObject({ recebidas: 1, bytes: 4 })
    // Repetida com outro conteúdo: recusa, fica a primeira.
    const other = await call(server, 'enviar_arquivo', { upload, nome: 'relatório.md', base64: b64('XXXX'), parte: 3, total_partes: 3 })
    expect(other.isError).toBe(true)
    expect(other.data['code']).toBe('CONFLICT')
    // Total errado e parte fora do total: erro claro.
    const total = await call(server, 'enviar_arquivo', { upload, nome: 'relatório.md', base64: b64('abc'), parte: 1, total_partes: 4 })
    expect(total.data).toMatchObject({ code: 'INVALID_ARGS' })
    expect(total.data['error']).toMatch(/total_partes 4 não bate com o 3/)
    expect((await call(server, 'enviar_arquivo', { upload, nome: 'x.md', base64: b64('a'), parte: 3, total_partes: 2 })).data['error']).toMatch(/passa de total_partes/)
    await call(server, 'enviar_arquivo', { upload, nome: 'relatório.md', base64: b64('abc'), parte: 1, total_partes: 3 })
    const done = await call(server, 'enviar_arquivo', { upload, nome: 'relatório.md', base64: b64('def'), parte: 2, total_partes: 3 })
    expect(done.data).toEqual({ upload, nome: 'relatório.md', recebidas: 3, total_partes: 3, completo: true, bytes: 10 })
  })

  it('o sha256 que não confere descarta o arquivo para mandar de novo', async () => {
    const server = serverIn(tmp())
    const r = await call(server, 'enviar_arquivo', { nome: 'a.bin', base64: b64('conteudo'), parte: 1, total_partes: 1, sha256: sha('outro') })
    expect(r.isError).toBe(true)
    expect(r.data['code']).toBe('SHA_MISMATCH')
  })

  it('um arquivo descartado não deixa a pasta dele para outro: cada um monta só com as próprias partes', async () => {
    const server = serverIn(tmp())
    const a1 = await call(server, 'enviar_arquivo', { nome: 'a.bin', base64: b64('aa'), parte: 1, total_partes: 2, sha256: sha('nao confere') })
    const id = a1.data['upload']
    await call(server, 'enviar_arquivo', { upload: id, nome: 'b.bin', base64: b64('b1'), parte: 1, total_partes: 2 })
    const a2 = await call(server, 'enviar_arquivo', { upload: id, nome: 'a.bin', base64: b64('aa'), parte: 2, total_partes: 2, sha256: sha('nao confere') })
    expect(a2.data['code']).toBe('SHA_MISMATCH')
    await upload(server, 'c.bin', Buffer.from('c1'), 4, id)
    const b2 = await call(server, 'enviar_arquivo', { upload: id, nome: 'b.bin', base64: b64('b2'), parte: 2, total_partes: 2 })
    expect(b2.data).toMatchObject({ completo: true, bytes: 4 })
    const ws = tmp()
    const other = serverIn(ws)
    // O mesmo processo guarda as sessões: o servidor de outro workspace lê o upload e grava o b.bin como montado.
    const r = await other.handle({ jsonrpc: '2.0', id: nextId++, method: 'tools/call', params: { name: 'iniciar_projeto', arguments: { nome: 'Partes', arquivos: [{ upload: id, nome: 'b.bin' }, { upload: id, nome: 'c.bin' }] } } })
    expect((r as JsonRpcResponse & { result: Result }).result.isError).toBe(false)
    expect(readFileSync(join(ws, 'partes', 'contexto', 'b.bin'), 'utf8')).toBe('b1b2')
    expect(readFileSync(join(ws, 'partes', 'contexto', 'c.bin'), 'utf8')).toBe('c1')
  })

  it('limites: parte acima de 3 MiB, base64 inválido, nome vazio e arquivos demais na sessão', async () => {
    const server = serverIn(tmp())
    const big = await call(server, 'enviar_arquivo', { nome: 'g.bin', base64: b64(Buffer.alloc(UPLOAD_PART_MAX + 3)), parte: 1, total_partes: 2 })
    expect(big.data['code']).toBe('TOO_LARGE')
    expect((await call(server, 'enviar_arquivo', { nome: 'g.bin', base64: 'não é base64!', parte: 1, total_partes: 1 })).data['error']).toMatch(/base64 inválido/)
    expect((await call(server, 'enviar_arquivo', { nome: '..', base64: '', parte: 1, total_partes: 1 })).data['error']).toMatch(/nome de arquivo inválido/)
    const first = await upload(server, 'f0.txt', Buffer.from(''))
    for (let i = 1; i < UPLOAD_SESSION_FILES; i++) await upload(server, `f${i}.txt`, Buffer.from(''), 4, first['upload'])
    const over = await call(server, 'enviar_arquivo', { upload: first['upload'], nome: 'mais.txt', base64: '', parte: 1, total_partes: 1 })
    expect(over.data).toMatchObject({ code: 'TOO_LARGE' })
    expect((await call(server, 'enviar_arquivo', { upload: 'f'.repeat(32), nome: 'a', base64: '', parte: 1, total_partes: 1 })).data['code']).toBe('NOT_FOUND')
  })

  it('passa de 50 MiB por arquivo: recusa a parte que estoura', async () => {
    const server = serverIn(tmp())
    const part = b64(Buffer.alloc(UPLOAD_PART_MAX, 7))
    let id: string | undefined
    let last: Awaited<ReturnType<typeof call>> | undefined
    for (let n = 1; n <= 17; n++) {
      last = await call(server, 'enviar_arquivo', { ...(id && { upload: id }), nome: 'grande.bin', base64: part, parte: n, total_partes: 20 })
      id = last.data['upload'] ?? id
      if (last.isError) break
    }
    expect(last!.isError).toBe(true)
    expect(last!.data['error']).toMatch(/50 MiB/)
  })
})

describe('iniciar_projeto', () => {
  it('cria o projeto com Git, grava os arquivos em contexto/ e faz o commit; nas próximas vezes, "Contexto: N arquivos"', async () => {
    const ws = tmp()
    const server = serverIn(ws)
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3, 255])
    const sent = await upload(server, 'tela.png', png, 4)
    await upload(server, 'pagina.html', Buffer.from('<h1>oi</h1>'), 64, sent['upload'])
    const r = await call(server, 'iniciar_projeto', {
      nome: 'Loja Nova',
      descricao: 'A loja',
      arquivos: [{ upload: sent['upload'] }, { caminho: 'notas/briefing.md', texto: '# Briefing\n' }]
    })
    expect(r.isError, JSON.stringify(r.data)).toBe(false)
    expect(r.data).toMatchObject({ projeto: 'loja-nova', pasta: 'contexto', arquivos: ['contexto/notas/briefing.md', 'contexto/pagina.html', 'contexto/tela.png'] })
    expect(r.data['commit']).toMatch(/^[0-9a-f]{40}$/)
    expect(r.data['proximo']).toContain('vvbuilder_iniciar_projeto')
    const repo = join(ws, 'loja-nova')
    expect(readFileSync(join(repo, 'contexto', 'tela.png')).equals(png)).toBe(true)
    expect(gitLog(repo)).toMatch(/^Contexto inicial do projeto\n\ncontexto\/notas\/briefing.md\ncontexto\/pagina.html\ncontexto\/tela.png/)
    // O que a pessoa deixou mudado na pasta não entra no commit do contexto.
    writeFileSync(join(repo, 'rascunho.txt'), 'meu')
    const again = await call(server, 'iniciar_projeto', { nome: 'Loja Nova', arquivos: [{ caminho: 'mais.md', texto: 'x' }] })
    expect(again.data).toMatchObject({ projeto: 'loja-nova', existia: true, arquivos: ['contexto/mais.md'] })
    expect(gitLog(repo).split('\n')[0]).toBe('Contexto: 1 arquivos')
    expect(execFileSync('git', ['status', '--porcelain'], { cwd: repo, encoding: 'utf8' })).toContain('rascunho.txt')
    // Nada sobrescreve: o nome que já existe recusa tudo, sem gravar a metade.
    const clash = await call(server, 'iniciar_projeto', { nome: 'Loja Nova', arquivos: [{ caminho: 'novo.md', texto: 'a' }, { caminho: 'mais.md', texto: 'b' }] })
    expect(clash.data).toMatchObject({ code: 'CONFLICT' })
    expect(clash.data['error']).toMatch(/contexto\/mais.md já existe/)
    expect(existsSync(join(repo, 'contexto', 'novo.md'))).toBe(false)
  })

  it('usa o projeto que já existe (criado pelo create_project, sem Git: ganha o Git agora)', async () => {
    const ws = tmp()
    const server = serverIn(ws)
    expect((await call(server, 'create_project', { name: 'Estoque' })).isError).toBe(false)
    const r = await call(server, 'iniciar_projeto', { nome: 'Estoque', arquivos: [{ caminho: 'a.md', texto: 'a' }], pasta_contexto: 'docs/entrada' })
    expect(r.isError, JSON.stringify(r.data)).toBe(false)
    expect(r.data).toMatchObject({ projeto: 'estoque', existia: true, pasta: 'docs/entrada', arquivos: ['docs/entrada/a.md'] })
    expect(gitLog(join(ws, 'estoque'))).toContain('Contexto inicial do projeto')
  })

  it('extrai o .zip numa subpasta com o nome dele; extrair_zip: false grava o .zip', async () => {
    const ws = tmp()
    const server = serverIn(ws)
    const zip = writeZip([
      { path: 'leia.md', data: Buffer.from('leia') },
      { path: 'img/logo.svg', data: Buffer.from('<svg/>') }
    ])
    const sent = await upload(server, 'Marca.zip', zip, 64)
    const r = await call(server, 'iniciar_projeto', { nome: 'Marca', arquivos: [{ upload: sent['upload'], nome: 'Marca.zip' }] })
    expect(r.data['arquivos']).toEqual(['contexto/Marca/img/logo.svg', 'contexto/Marca/leia.md'])
    const raw = await call(server, 'iniciar_projeto', { nome: 'Marca', extrair_zip: false, arquivos: [{ upload: sent['upload'] }] })
    expect(raw.data['arquivos']).toEqual(['contexto/Marca.zip'])
  })

  it('zip inseguro (zip slip, link, bomba pelo limite) recusa sem gravar nada', async () => {
    const ws = tmp()
    const server = serverIn(ws)
    const slip = writeZip([{ path: '../../fora.txt', data: Buffer.from('x') }])
    const link = writeZip([{ path: 'link', data: Buffer.from('/etc/passwd') }])
    // O tipo do arquivo nos atributos do Unix (16 bits altos): link simbólico.
    link.writeUInt32LE((0o120777 << 16) >>> 0, link.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 38)
    const bomb = writeZip([{ path: 'grande.bin', data: Buffer.alloc(1024) }])
    // O tamanho descomprimido declarado passa do teto: o leitor recusa antes de inflar.
    bomb.writeUInt32LE(300 * 1024 * 1024, bomb.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 24)
    for (const [nome, data, message] of [
      ['slip.zip', slip, /\.\./],
      ['link.zip', link, /links simbólicos/],
      ['bomba.zip', bomb, /256 MB/]
    ] as const) {
      const sent = await upload(server, nome, data, 4096)
      const r = await call(server, 'iniciar_projeto', { nome: 'Seguro', arquivos: [{ upload: sent['upload'] }] })
      expect(r.isError, nome).toBe(true)
      expect(r.data['code'], nome).toBe('UNSAFE_ARCHIVE')
      expect(r.data['error'], nome).toMatch(message)
    }
    expect(existsSync(join(ws, 'seguro'))).toBe(false)
    expect(existsSync(join(ws, 'fora.txt'))).toBe(false)
  })

  it('caminhos de texto fora da pasta e pasta de contexto que é um link para fora são recusados', async () => {
    const ws = tmp()
    const server = serverIn(ws)
    for (const caminho of ['../fora.md', '/abs.md', 'a/../../b.md', 'x\u0000.md']) {
      const r = await call(server, 'iniciar_projeto', { nome: 'P', arquivos: [{ caminho, texto: 'a' }] })
      expect(r.data['code'], caminho).toBe('INVALID_ARGS')
    }
    expect((await call(server, 'iniciar_projeto', { nome: 'P', pasta_contexto: '../fora' })).data['code']).toBe('INVALID_ARGS')
    const outside = tmp()
    expect((await call(server, 'iniciar_projeto', { nome: 'P' })).isError).toBe(false)
    mkdirSync(join(ws, 'p', 'saida'))
    rmSync(join(ws, 'p', 'saida'), { recursive: true })
    symlinkSync(outside, join(ws, 'p', 'saida'))
    const r = await call(server, 'iniciar_projeto', { nome: 'P', pasta_contexto: 'saida', arquivos: [{ caminho: 'a.md', texto: 'a' }] })
    expect(r.data['code']).toBe('INVALID_ARGS')
    expect(existsSync(join(outside, 'a.md'))).toBe(false)
  })

  it('a pasta .git de um .zip fica de fora; .git em caminho ou pasta_contexto é recusado', async () => {
    const ws = tmp()
    const server = serverIn(ws)
    const zip = writeZip([
      { path: 'app/.git/config', data: Buffer.from('[core]\n\tfsmonitor = x') },
      { path: 'app/src/a.txt', data: Buffer.from('a') }
    ])
    const sent = await upload(server, 'app.zip', zip, 256)
    const r = await call(server, 'iniciar_projeto', { nome: 'Zipado', arquivos: [{ upload: sent['upload'] }] })
    expect(r.isError, JSON.stringify(r.data)).toBe(false)
    expect(r.data['arquivos']).toEqual(['contexto/app/app/src/a.txt'])
    expect(r.data['ignorados']).toMatch(/1 arquivos/)
    expect(existsSync(join(ws, 'zipado', 'contexto', 'app', 'app', '.git'))).toBe(false)
    expect((await call(server, 'iniciar_projeto', { nome: 'Zipado', pasta_contexto: '.git' })).data['code']).toBe('INVALID_ARGS')
    expect((await call(server, 'iniciar_projeto', { nome: 'Zipado', arquivos: [{ caminho: 'a/.GIT/x', texto: 'x' }] })).data['code']).toBe('INVALID_ARGS')
  })

  it('o mesmo arquivo do upload citado duas vezes é recusado antes de extrair', async () => {
    const server = serverIn(tmp())
    const sent = await upload(server, 'z.zip', writeZip([{ path: 'a.md', data: Buffer.from('a') }]), 256)
    const ref = { upload: sent['upload'], nome: 'z.zip' }
    const r = await call(server, 'iniciar_projeto', { nome: 'Dup', arquivos: [ref, ref, ref] })
    expect(r.data['code']).toBe('CONFLICT')
  })

  it('os .zip de um pedido somam um teto só: dois que cabem cada um, juntos, passam e nada é gravado', async () => {
    const ws = tmp()
    const server = serverIn(ws)
    const metade = Math.ceil(CONTEXT_ZIP_LIMITS.maxFiles * 0.6)
    const zipDe = (prefixo: string) => writeZip(Array.from({ length: metade }, (_, i) => ({ path: `${prefixo}/${i}.txt`, data: Buffer.from('x') })))
    const a = await upload(server, 'a.zip', zipDe('a'), 1024 * 1024)
    await upload(server, 'b.zip', zipDe('b'), 1024 * 1024, a['upload'])
    const um = await call(server, 'iniciar_projeto', { nome: 'Teto', arquivos: [{ upload: a['upload'], nome: 'a.zip' }] })
    expect(um.isError, JSON.stringify(um.data)).toBe(false)
    const dois = await call(server, 'iniciar_projeto', { nome: 'Teto2', arquivos: [{ upload: a['upload'] }] })
    expect(dois.data['code']).toBe('UNSAFE_ARCHIVE')
    expect(dois.data['hint']).toMatch(/somam no máximo/)
    expect(existsSync(join(ws, 'teto2', 'contexto'))).toBe(false)
  })

  it('a pasta de contexto vai ao Git como escrita: um padrão do Git ([x]) não leva outros arquivos para o commit', async () => {
    const ws = tmp()
    const server = serverIn(ws)
    expect((await call(server, 'iniciar_projeto', { nome: 'Lit' })).isError).toBe(false)
    writeFileSync(join(ws, 'lit', 'cx'), 'da pessoa')
    const r = await call(server, 'iniciar_projeto', { nome: 'Lit', pasta_contexto: 'c[x]', arquivos: [{ caminho: 'a.md', texto: 'a' }] })
    expect(r.isError, JSON.stringify(r.data)).toBe(false)
    const status = execFileSync('git', ['status', '--porcelain'], { cwd: join(ws, 'lit'), encoding: 'utf8' })
    expect(status).toContain('?? cx')
    expect(gitLog(join(ws, 'lit'))).toContain('c[x]/a.md')
  })

  it('upload que não terminou ou não existe: erro claro', async () => {
    const server = serverIn(tmp())
    const half = await call(server, 'enviar_arquivo', { nome: 'a.txt', base64: b64('a'), parte: 1, total_partes: 2 })
    const r = await call(server, 'iniciar_projeto', { nome: 'P', arquivos: [{ upload: half.data['upload'] }] })
    expect(r.data).toMatchObject({ code: 'INCOMPLETE' })
    expect((await call(server, 'iniciar_projeto', { nome: 'P', arquivos: [{ upload: '0'.repeat(32) }] })).data['code']).toBe('NOT_FOUND')
  })
})
