import { subscribe } from 'node:diagnostics_channel'
import type { TLSSocket } from 'node:tls'
import type { TlsInfo } from '../types'

/**
 * A conexão TLS de cada resposta (protocolo, cifra e o grupo da troca de chaves), para mostrar se a
 * requisição foi protegida contra "guardar agora, decifrar depois" (troca de chaves híbrida com
 * ML-KEM, como X25519MLKEM768).
 *
 * O undici não expõe o socket na resposta: os canais de diagnóstico dele dizem qual socket mandou
 * cada requisição. `trackTls` marca as requisições criadas dentro da chamada (a criação é síncrona
 * quando há conexão livre no pool); uma requisição que ficou na fila do pool nasce depois, sem marca,
 * e a resposta sai sem `tls`, nunca com o de outra.
 */

/** Grupos de troca de chaves com ML-KEM (FIPS 203), híbridos ou não. */
const POST_QUANTUM = /mlkem|ml-kem|kyber/i

/** O grupo híbrido que os clientes oferecem hoje (Node com OpenSSL 3.5, Electron, navegadores). */
export const POST_QUANTUM_GROUP = 'X25519MLKEM768'

export function isPostQuantumGroup(name: string | undefined): boolean {
  return !!name && POST_QUANTUM.test(name)
}

interface Slot {
  info?: TlsInfo
}

let current: Slot | null = null
const slots = new WeakMap<object, Slot>()
const described = new WeakMap<object, TlsInfo | null>()
let subscribed = false

function listen(): void {
  if (subscribed) return
  subscribed = true
  subscribe('undici:request:create', (message) => {
    if (current) slots.set((message as { request: object }).request, current)
  })
  subscribe('undici:client:sendHeaders', (message) => {
    const { request, socket } = message as { request: object; socket?: TLSSocket }
    const slot = slots.get(request)
    if (!slot || !socket) return
    const info = socketTls(socket)
    if (info) slot.info = info
    else delete slot.info
  })
}

/** Roda `send` marcando as requisições que ele cria; `tls()` lê a conexão da última que saiu. */
export function trackTls<T>(send: () => T): { result: T; tls: () => TlsInfo | undefined } {
  listen()
  const slot: Slot = {}
  const previous = current
  current = slot
  try {
    return { result: send(), tls: () => slot.info }
  } finally {
    current = previous
  }
}

/** O TLS de um socket (cacheado por socket: a conexão em keep-alive não muda). null sem TLS. */
export function socketTls(socket: TLSSocket): TlsInfo | null {
  if (described.has(socket)) return described.get(socket)!
  const info = socket.encrypted ? describeTls(socket) : null
  described.set(socket, info)
  return info
}

type TlsSocketLike = Pick<TLSSocket, 'getProtocol' | 'getCipher' | 'getEphemeralKeyInfo'> & {
  getNegotiatedGroup?: () => string | undefined
}

/**
 * Lê o grupo pela API que existir: `getNegotiatedGroup` (Node 27+), o `TLSGroup` do
 * `getEphemeralKeyInfo` (Electron, BoringSSL) ou a chave ECDH/DH. O Node com OpenSSL 3.5 devolve
 * `{}` para um grupo KEM: em TLS 1.3 toda troca de chaves usa um grupo, e o único KEM que ele
 * oferece é o X25519MLKEM768, então é ele.
 */
export function describeTls(socket: TlsSocketLike): TlsInfo {
  const protocol = socket.getProtocol() ?? undefined
  const cipher = socket.getCipher() as { name?: string; standardName?: string } | undefined
  let group: string | undefined
  try {
    group = socket.getNegotiatedGroup?.() ?? undefined
  } catch {
    group = undefined
  }
  if (!group) {
    const key = (socket.getEphemeralKeyInfo() ?? {}) as { type?: string; name?: string; size?: number }
    if (key.name) group = key.name
    else if (key.type === 'DH' && key.size) group = `ffdhe${key.size}`
    else if (protocol === 'TLSv1.3' && !key.type) group = POST_QUANTUM_GROUP
  }
  return {
    ...(protocol && { protocol }),
    ...((cipher?.standardName ?? cipher?.name) && { cipher: cipher!.standardName ?? cipher!.name }),
    ...(group && { group }),
    postQuantum: isPostQuantumGroup(group)
  }
}
