/**
 * Caminhos concretos de uma coleção (Postman, Insomnia, Bruno, HAR) viram caminhos com parâmetros
 * de rota: `/pedidos/ped-1001` vira `/pedidos/{id}` com `{ id: "ped-1001" }`, que o importador
 * guarda num cenário. Sem isso, cada id salvo na coleção virava um endpoint próprio, a documentação
 * mostrava um pedido de exemplo como rota da API e o merge de variações não tinha onde cair.
 *
 * Só vira parâmetro o segmento literal que tem cara de identificador: número (fora da versão da API,
 * como `/api/2`), UUID, hash ou ObjectId em hexadecimal, id com prefixo (`ped-1001`, `cus_9xY2`,
 * `PROJ-123`) ou um token longo com dígitos. Palavras (`/pedidos/abertos`), variáveis (`{{id}}`),
 * parâmetros já declarados (`:id`, `{id}`) e datas ficam como estão.
 *
 * Módulo puro.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DIGITS = /^\d+$/
const HEX = /^[0-9a-f]{16,}$/i
/** Prefixo curto, separador e um resto com pelo menos um dígito: ped-1001, cus_9xY2, PROJ-123. */
const PREFIXED = /^[A-Za-z][A-Za-z0-9]{0,11}[-_](?=[A-Za-z0-9]*\d)[A-Za-z0-9]+$/
/** Token sem separador, longo e com dígitos (ids em base 62 ou parecidos). */
const LONG_TOKEN = /^[A-Za-z0-9]{16,}$/
const WORD = /^[A-Za-z][A-Za-z0-9_-]*$/
/** Segmentos depois dos quais um número é a versão da API, não um id. */
const VERSION_PARENTS = new Set(['api', 'rest', 'v', 'version', 'versao'])

/** O segmento literal tem cara de identificador? */
export function looksLikeId(segment: string, previous: string | undefined): boolean {
  if (!segment || /[{}:]/.test(segment)) return false
  if (DIGITS.test(segment)) return previous !== undefined && !VERSION_PARENTS.has(plain(previous))
  if (UUID.test(segment)) return true
  if (HEX.test(segment) && /\d/.test(segment) && /[a-f]/i.test(segment)) return true
  if (PREFIXED.test(segment)) return true
  if (LONG_TOKEN.test(segment)) return (segment.match(/\d/g) ?? []).length >= 3 && /[A-Za-z]/.test(segment)
  return false
}

/** Minúsculas e sem acento, para comparar e montar nomes. */
function plain(word: string): string {
  return word.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

/** "pedidos" → "pedido", "categories" → "category", "notificacoes" → "notificacao". */
function singular(word: string): string {
  const w = plain(word)
  if (w.length <= 3) return w
  if (w.endsWith('ies')) return `${w.slice(0, -3)}y`
  if (w.endsWith('oes')) return `${w.slice(0, -3)}ao`
  if (w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1)
  return w
}

/** "itens-do-pedido" → "itensDoPedido". */
function camel(word: string): string {
  const parts = word
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
  return parts.map((p, i) => (i === 0 ? p.toLowerCase() : p[0]!.toUpperCase() + p.slice(1).toLowerCase())).join('')
}

export interface TemplatedPath {
  /** O caminho com os parâmetros: `/usuarios/{usuarioId}/pedidos/{id}`. */
  path: string
  /** O valor concreto de cada parâmetro, na ordem do caminho. Vazio quando nada mudou. */
  params: Record<string, string>
}

/**
 * Troca os segmentos com cara de id por parâmetros. O último vira `{id}`; os de antes ganham o nome
 * do segmento anterior no singular (`/usuarios/42/pedidos/7` → `/usuarios/{usuarioId}/pedidos/{id}`).
 */
export function templateConcretePath(path: string): TemplatedPath {
  const segments = path.split('/')
  const positions: number[] = []
  for (let i = 0; i < segments.length; i++) {
    const previous = segments.slice(1, i).filter(Boolean).at(-1)
    if (looksLikeId(segments[i]!, previous)) positions.push(i)
  }
  if (!positions.length) return { path, params: {} }

  const taken = new Set([...path.matchAll(/\{([^{}]+)\}/g)].map((m) => m[1]!))
  const params: Record<string, string> = {}
  positions.forEach((pos, k) => {
    const previous = segments[pos - 1]
    const base =
      k === positions.length - 1 || !previous || !WORD.test(previous) || looksLikeId(previous, undefined)
        ? 'id'
        : `${camel(singular(previous))}Id`
    let name = base || 'id'
    for (let n = 2; taken.has(name); n++) name = `${base}${n}`
    taken.add(name)
    params[name] = decodeSegment(segments[pos]!)
    segments[pos] = `{${name}}`
  })
  return { path: segments.join('/'), params }
}

function decodeSegment(s: string): string {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}
