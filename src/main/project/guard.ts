import { REQUIRED_SECRET, type Connector, type Environment, type Flow } from '@vvpost/schemas'
import { resolveConnector } from '@vvpost/core/connectors/resolve'
import { describeAuth } from '@vvpost/core/connectors/summary'
import { isSensitiveName, REDACTED } from '@vvpost/core/sanitizer'
import { SENSITIVE_HEADERS } from '@vvpost/core/secrets'
import { isProtectedEnvironment } from '@vvpost/core/policy/protected'
import type { Draft, DraftSnapshot } from './apply'
import { ProjectOpError, type ProjectApplyResult, type ProjectChange, type ProjectOp } from './ops'
import { codeFingerprint, flowReviewKey, insecureNodes, type ReviewOrigin } from './review'
import { t } from '../i18n'

/**
 * O que o usuário confirma em cada marca de revisão, para o app mostrar sem abrir o arquivo:
 * a auth e o destino efetivos do conector (com a herança) ou os nós de código do fluxo.
 */
export function reviewReasons(draft: Draft, keys: readonly string[]): Record<string, string> {
  const catalog = new Map([...draft.connectors].map(([id, e]) => [id, e.doc]))
  const reasons: Record<string, string> = {}
  for (const key of keys) {
    if (key.startsWith('flow:')) {
      const flow = draft.flows.get(key.slice('flow:'.length))?.doc
      const code = flow?.nodes.filter((n) => n.type === 'python' || n.type === 'plugin').map((n) => n.name) ?? []
      const insecure = flow ? insecureNodes(flow).map((n) => n.name) : []
      const parts = [
        ...(code.length ? [t('nós de código: {x1}', { x1: code.join(', ') })] : []),
        ...(insecure.length ? [t('sem verificar o certificado TLS: {x1}', { x1: insecure.join(', ') })] : [])
      ]
      if (parts.length) reasons[key] = parts.join(' · ')
      continue
    }
    try {
      const c = resolveConnector(key, catalog)
      const parts = [`auth: ${c.auth ? `${describeAuth(c.auth.config)} (de ${c.auth.from})` : 'nenhuma'}`]
      if (c.baseUrl) parts.push(`destino: ${c.baseUrl}${c.basePath}`)
      if (c.tls) parts.push(t('mTLS de {from}', { from: c.tls.from }))
      if (c.tls?.config.insecure) parts.push(t('sem verificar o certificado TLS (de {from})', { from: c.tls.from }))
      const insecure = c.endpoints.filter((e) => e.insecureTls === true).map((e) => e.id)
      if (insecure.length) parts.push(t('sem verificar o certificado TLS: {x1}', { x1: insecure.join(', ') }))
      reasons[key] = parts.join(' · ')
    } catch {
      // Herança quebrada: a validação do lote já recusou.
    }
  }
  return reasons
}

/**
 * O arquivo de cada marca e o texto dele antes do lote, para o aviso do app mostrar o diff do que a IA
 * mudou. Conector que mudou de arquivo compara com o arquivo de onde veio; sem mudança no arquivo (a
 * marca veio da herança ou de um ambiente), o "antes" é o texto de agora.
 */
export function reviewOrigins(draft: Draft, keys: readonly string[], changes: readonly ProjectChange[]): Record<string, ReviewOrigin> {
  const byPath = new Map(changes.map((c) => [c.path, c]))
  const origins: Record<string, ReviewOrigin> = {}
  for (const key of keys) {
    // Um conector que é fluxo-base volta aos fluxos no fim do lote, com o mesmo id.
    const entry = key.startsWith('flow:') ? draft.flows.get(key.slice('flow:'.length)) : (draft.connectors.get(key) ?? draft.flows.get(key))
    if (!entry) continue
    const from = entry.from ?? entry.file
    const change = byPath.get(from)
    const before = change ? (change.action === 'create' ? null : (change.before ?? null)) : (draft.originals.get(from) ?? null)
    origins[key] = { file: entry.file, before }
  }
  return origins
}

/**
 * Regras das escritas da IA pelo MCP (docs/mcp.md, "Editar o projeto"). A IA
 * organiza o projeto, mas não passa a mexer com credenciais:
 *
 * - nenhum valor de segredo entra pela IA (nem no vault: o usuário preenche no app);
 * - variável de nome de credencial só como segredo, e um segredo não vira texto puro;
 * - {{SEGREDO}} num fluxo é recusado: um nó pode mandar o valor para qualquer URL
 *   quando o usuário rodar o fluxo;
 * - auth, destino (origem da baseUrl e do token/login), headers de credencial e
 *   referências a segredos alterados num conector marcam o conector para revisão
 *   (review.ts): a IA só dispara com essa auth depois que o usuário confirmar no app;
 * - [REDACTED_SECRET] lido pela IA volta a ser o valor que estava no arquivo.
 */
export const aiGuard = {
  before(op: ProjectOp, draft: Draft): void {
    switch (op.op) {
      case 'storeSecret':
        throw new ProjectOpError(
          t('a IA não grava valores de segredo; crie a variável com secret: true e o usuário preenche o valor no app (Git › pendências)')
        )
      case 'setVariable': {
        const current = draft.environments.get(op.environmentId)?.doc.variables[op.name]
        const secret = op.secret ?? current?.isSecret ?? false
        if (current?.isSecret && op.secret === false) {
          throw new ProjectOpError(t('{name} é segredo em "{environmentId}"; a IA não transforma um segredo em texto puro', { name: op.name, environmentId: op.environmentId }))
        }
        if (secret && op.value !== undefined) {
          throw new ProjectOpError(
            t('{name}: a IA não grava valores de segredo; omita value (fica {REQUIRED_SECRET}) e o usuário preenche no app', { name: op.name, REQUIRED_SECRET })
          )
        }
        if (!secret && op.value !== undefined && isCredentialValue(op.name, op.value)) {
          throw new ProjectOpError(t('{name} tem nome de credencial: crie com secret: true, sem value', { name: op.name }))
        }
        return
      }
      case 'upsertEnvironment': {
        const doc = draft.environments.get(op.environment?.id)?.doc
        // A proteção e a escrita no banco são decisão de quem usa o app, não do agente.
        if (op.environment?.protected !== undefined || op.environment?.database !== undefined) {
          throw new ProjectOpError(t('a IA não muda protected nem database de um ambiente; a pessoa muda no app (Secrets › Configurações do ambiente)'))
        }
        // Renomear não tira a proteção de produção: quem libera é o usuário, com "protected": false no arquivo.
        if (doc && op.environment.name !== undefined && isProtectedEnvironment(doc) && !isProtectedEnvironment({ ...doc, name: op.environment.name })) {
          throw new ProjectOpError(t('"{id}" é ambiente protegido (produção); a IA não muda o nome para tirar a proteção', { id: doc.id }))
        }
        const current = doc?.variables ?? {}
        for (const [name, v] of Object.entries(op.environment?.variables ?? {})) {
          if (current[name]?.isSecret && !v.isSecret && op.overwriteValues) {
            throw new ProjectOpError(t('{name} é segredo em "{id}"; a IA não transforma um segredo em texto puro', { name, id: op.environment.id }))
          }
          if (!v.isSecret && isCredentialValue(name, v.value)) {
            throw new ProjectOpError(t('{name} tem nome de credencial: declare com isSecret: true e value {REQUIRED_SECRET}', { name, REQUIRED_SECRET }))
          }
        }
        return
      }
      default:
        return
    }
  },

  /**
   * A IA lê o projeto pelo sanitizer, então um valor que ela não pode ver volta como
   * [REDACTED_SECRET]. Ao gravar, cada [REDACTED_SECRET] volta a ser o valor que já
   * estava no mesmo lugar (mesmo id de conector, endpoint, cenário, variável ou nó);
   * sem valor anterior, é erro: a IA não tem como escrever o que não viu.
   */
  restore(draft: Draft, original: DraftSnapshot, result: ProjectApplyResult): void {
    const fix = <T>(doc: T, before: unknown, where: string, op: number): T => {
      const missing: string[] = []
      const out = restoreRedacted(doc, before, where, missing) as T
      for (const path of missing) {
        result.errors.push({ op, message: t('{path} é {redacted}: não há valor anterior nesse lugar para manter; use uma variável {{NOME}}', { path, redacted: REDACTED }) })
      }
      return out
    }
    for (const [id, e] of draft.connectors) {
      if (e.dirty) e.doc = fix(e.doc, original.connectors.get(draft.renamed.get(id) ?? id), id, e.op)
    }
    const envs = new Map(original.environments.map((env) => [env.id, env]))
    for (const [id, e] of draft.environments) if (e.dirty) e.doc = fix(e.doc, envs.get(id), id, e.op)
    for (const [id, e] of draft.flows) if (e.dirty) e.doc = fix(e.doc, original.flows.get(id), id, e.op)
    for (const [file, d] of draft.docs) {
      if (d.text?.includes(REDACTED)) result.errors.push({ op: d.op, message: t('{file}: o texto tem {REDACTED}; escreva a documentação sem valores de credencial', { file, REDACTED }) })
    }
  },

  after(draft: Draft, original: DraftSnapshot, result: ProjectApplyResult): void {
    const secrets = secretNames([...draft.environments.values()].map((e) => e.doc), original.environments)
    for (const [id, e] of draft.flows) {
      if (!e.dirty) continue
      const before = original.flows.get(id)
      const had = before ? new Set(walkRefs(outsideAuth(before), secrets, t('fluxo {id}', { id }))) : new Set<string>()
      for (const ref of walkRefs(outsideAuth(e.doc), secrets, t('fluxo {id}', { id }))) {
        if (!had.has(ref)) {
          result.errors.push({ op: e.op, message: t('{x1}; num fluxo, a credencial vem da auth do conector do nó', { x1: ref.replace('\n', t(' referencia o segredo ')) }) })
        }
      }
      const code = e.doc.nodes.filter((n) => n.type === 'python' || n.type === 'plugin').map((n) => n.name)
      if (code.length) {
        result.warnings.push({
          op: e.op,
          message: t('o fluxo "{id}" tem nós com código ({x2}): o usuário deve revisar antes de rodar no app', { id, x2: code.join(', ') })
        })
      }
      // Código escrito ou mudado pela IA só roda pelo MCP depois que o usuário revisar (review.ts).
      const fp = codeFingerprint(e.doc)
      if (fp && fp !== (before ? codeFingerprint(before) : '')) result.review.push(flowReviewKey(id))
    }
  }
}

/** Arrays de objetos com id são casados pelo id (a IA pode reordenar endpoints e cenários). */
function restoreRedacted(value: unknown, before: unknown, path: string, missing: string[]): unknown {
  if (typeof value === 'string') {
    if (!value.includes(REDACTED)) return value
    if (typeof before === 'string') return before
    missing.push(path)
    return value
  }
  if (Array.isArray(value)) {
    const old = Array.isArray(before) ? before : []
    const byId = new Map(old.filter((x) => x && typeof x === 'object' && typeof x.id === 'string').map((x) => [x.id as string, x]))
    return value.map((item, i) => {
      const id = item && typeof item === 'object' && typeof item.id === 'string' ? (item.id as string) : undefined
      const match = id !== undefined ? byId.get(id) : old[i]
      return restoreRedacted(item, match, `${path}${id !== undefined ? `[${id}]` : `[${i}]`}`, missing)
    })
  }
  if (value && typeof value === 'object') {
    const old = before && typeof before === 'object' && !Array.isArray(before) ? (before as Record<string, unknown>) : {}
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, restoreRedacted(v, old[k], `${path}.${k}`, missing)]))
  }
  return value
}

/** Valor literal numa variável cujo nome é de credencial (uma {{REF}} sozinha não conta). */
function isCredentialValue(name: string, value: unknown): boolean {
  return isSensitiveName(name) && typeof value === 'string' && value.trim() !== '' && !/^\s*\{\{[^{}]+\}\}\s*$/.test(value)
}

function secretNames(...envLists: Environment[][]): Set<string> {
  const names = new Set<string>()
  for (const envs of envLists) {
    for (const env of envs) {
      for (const [name, v] of Object.entries(env.variables)) {
        if (v.isSecret || v.value === REQUIRED_SECRET || isSensitiveName(name)) names.add(name)
      }
    }
  }
  return names
}

const TEMPLATE_REF = /\{\{\s*([^{}]+?)\s*\}\}/g
const isSensitiveHeader = (name: string) => SENSITIVE_HEADERS.has(name.toLowerCase()) || isSensitiveName(name)

/** "caminho\nSEGREDO" de cada {{SEGREDO}} no valor. */
function walkRefs(value: unknown, secrets: ReadonlySet<string>, path: string): string[] {
  const out: string[] = []
  const visit = (v: unknown, p: string): void => {
    if (typeof v === 'string') {
      for (const m of v.matchAll(TEMPLATE_REF)) {
        const name = m[1]!.replace(/^\$totp:/, '').trim()
        if (secrets.has(name)) out.push(`${p}\n{{${name}}}`)
      }
    } else if (Array.isArray(v)) {
      v.forEach((item, i) => visit(item, `${p}[${i}]`))
    } else if (v && typeof v === 'object') {
      for (const [k, item] of Object.entries(v)) {
        visit(k, p)
        visit(item, `${p}.${k}`)
      }
    }
  }
  visit(value, path)
  return out
}

/**
 * O que decide para onde vão as credenciais de cada conector: auth, mTLS, headers
 * de credencial (do conector, dos endpoints e dos cenários) e a origem da baseUrl
 * e das URLs de token/login em cada ambiente (variáveis comuns substituídas).
 * null: o conector não leva credencial nenhuma.
 */
export function connectorFingerprints(
  connectors: ReadonlyMap<string, Connector>,
  environments: readonly Environment[]
): Map<string, string | null> {
  const out = new Map<string, string | null>()
  const secrets = secretNames([...environments])
  const scopes = [new Map<string, string>()].concat(
    environments.map(
      (env) =>
        new Map(
          Object.entries(env.variables)
            .filter(([name, v]) => !v.isSecret && v.value !== REQUIRED_SECRET && !isSensitiveName(name))
            .map(([name, v]) => [name, String(v.value)])
        )
    )
  )
  for (const id of connectors.keys()) {
    let r
    try {
      r = resolveConnector(id, connectors)
    } catch {
      out.set(id, null)
      continue
    }
    const sensitive: Record<string, string> = {}
    for (const [name, value] of Object.entries(r.headers)) if (isSensitiveHeader(name)) sensitive[name.toLowerCase()] = value
    for (const e of r.endpoints) {
      for (const [name, value] of Object.entries(e.headers ?? {})) {
        if (isSensitiveHeader(name)) sensitive[`${e.id}:${name.toLowerCase()}`] = value
      }
      for (const s of e.scenarios ?? []) {
        for (const [name, value] of Object.entries(s.overrides?.headers ?? {})) {
          if (isSensitiveHeader(name) && value !== null) sensitive[`${e.id}/${s.id}:${name.toLowerCase()}`] = value
        }
      }
    }
    // Toda referência a segredo do conector (e dos pais) conta: um {{SEGREDO}} novo num corpo ou query também.
    const refs = walkRefs(
      { chain: r.chain.map((c) => connectors.get(c)?.config), endpoints: r.endpoints },
      secrets,
      'conector'
    ).sort()
    // Endpoints que não verificam o certificado do servidor: ligar isso também pede revisão.
    const insecure = r.endpoints.filter((e) => e.insecureTls === true).map((e) => e.id).sort()
    if (!r.auth && !r.tls && !Object.keys(sensitive).length && !refs.length && !insecure.length) {
      out.set(id, null)
      continue
    }
    const auth = r.auth?.config
    const authUrl = auth?.type === 'oauth2' ? auth.tokenUrl : auth?.type === 'login' ? auth.request.url : undefined
    const targets = scopes.map((values) => {
      const fill = (text: string) => text.replace(TEMPLATE_REF, (whole, name: string) => values.get(name.trim()) ?? whole)
      const base = r.baseUrl === undefined ? undefined : fill(r.baseUrl)
      return [origin(base), authUrl === undefined ? null : origin(fill(authUrl), base)]
    })
    out.set(id, JSON.stringify({ auth: auth ?? null, tls: r.tls?.config ?? null, sensitive, refs, targets, ...(insecure.length && { insecureTls: insecure }) }))
  }
  return out
}

/** {{VAR}} no começo de uma URL: a origem sai inteira da variável. */
const LEADING_VAR = /^\s*\{\{\s*([A-Za-z_][A-Za-z0-9_.-]*)\s*\}\}/
const ABSOLUTE = /^\s*([a-z][a-z0-9+.-]*:|\/\/)/i

/**
 * Conectores cujo destino e credenciais vêm só de ambientes que a pessoa configurou (`trusted`: os que
 * este lote e os anteriores da IA não escreveram). Mudar a auth ou o destino de um deles não pede revisão:
 * a baseUrl (e a URL de token ou de login, se absoluta) começa por {{VAR}} de valor comum, definida só em
 * ambientes confiáveis; todo segredo citado é declarado num deles e todo header de credencial é só
 * referência; sem mTLS, sem insecureTls e sem endpoint com URL absoluta. A IA escolhe o par
 * (destino, credencial) entre os que a pessoa já deu, mas não inventa host nem lê o valor.
 */
export function envSourcedConnectors(
  connectors: ReadonlyMap<string, Connector>,
  environments: readonly Environment[],
  trusted: ReadonlySet<string>
): Set<string> {
  const out = new Set<string>()
  const plain = new Map<string, boolean>()
  const declaredSecret = new Map<string, boolean>()
  for (const env of environments) {
    const ok = trusted.has(env.id)
    for (const [name, v] of Object.entries(env.variables)) {
      const secret = !!v.isSecret || v.value === REQUIRED_SECRET || isSensitiveName(name)
      const map = secret ? declaredSecret : plain
      // Uma variável definida também num ambiente que a IA escreveu não serve: o valor pode ser dela.
      map.set(name, (map.get(name) ?? true) && ok)
    }
  }
  const fromEnv = (url: string | undefined, relativeOk: boolean): boolean => {
    if (url === undefined) return true
    const m = LEADING_VAR.exec(url)
    if (m) return plain.get(m[1]!) === true
    return relativeOk && !ABSOLUTE.test(url) && !url.includes('{{')
  }
  const secrets = secretNames([...environments])
  for (const id of connectors.keys()) {
    let r
    try {
      r = resolveConnector(id, connectors)
    } catch {
      continue
    }
    if (r.tls || r.endpoints.some((e) => e.insecureTls === true || ABSOLUTE.test(e.path) || e.path.trim().startsWith('{{'))) continue
    // Sem baseUrl (a base de auth de um fluxo), só o login sai, e a URL dele passa pela mesma regra.
    if (!fromEnv(r.baseUrl, true)) continue
    const auth = r.auth?.config
    const authUrl = auth?.type === 'oauth2' ? auth.tokenUrl : auth?.type === 'login' ? auth.request.url : undefined
    if (!fromEnv(authUrl, true)) continue
    const refs = walkRefs({ chain: r.chain.map((c) => connectors.get(c)?.config), endpoints: r.endpoints }, secrets, '')
    if (!refs.every((ref) => declaredSecret.get(ref.slice(ref.indexOf('\n') + 3, -2)) === true)) continue
    const headers = [Object.entries(r.headers), ...r.endpoints.flatMap((e) => [Object.entries(e.headers ?? {}), ...(e.scenarios ?? []).map((s) => Object.entries(s.overrides?.headers ?? {}))])].flat()
    const literal = headers.some(([name, value]) => isSensitiveHeader(name) && typeof value === 'string' && !/^\s*(Bearer|Basic|Token)?\s*$/i.test(value.replace(TEMPLATE_REF, '')))
    if (literal || (auth && hasLiteralCredential(auth as unknown as Record<string, unknown>))) continue
    out.add(id)
  }
  return out
}

/** Um campo de credencial da auth com valor escrito (e não só {{REF}}). */
function hasLiteralCredential(auth: Record<string, unknown>): boolean {
  const fields: Record<string, string[]> = { apiKey: ['value'], bearer: ['token'], basic: ['password'], digest: ['password'], oauth2: ['clientSecret', 'password'] }
  const literal = (v: unknown) => typeof v === 'string' && v.replace(TEMPLATE_REF, '').trim() !== ''
  if ((fields[String(auth['type'])] ?? []).some((f) => literal(auth[f]))) return true
  // O login manda as credenciais no corpo ou nos headers do pedido: campo de nome de credencial só com {{REF}}.
  let found = false
  const visit = (v: unknown, key: string): void => {
    if (typeof v === 'string') found ||= (isSensitiveName(key) || isSensitiveHeader(key)) && literal(v)
    else if (Array.isArray(v)) v.forEach((x) => visit(x, key))
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) visit(x, k)
  }
  if (auth['type'] === 'login') visit((auth['request'] as Record<string, unknown>) ?? {}, '')
  return found
}

function origin(url: string | undefined, base?: string): string | null {
  if (url === undefined) return null
  try {
    return new URL(url, base).origin
  } catch {
    return url
  }
}

/**
 * O que num fluxo não é auth: os defaults e os nós de login (com cache) e OAuth2 de um fluxo-base são a
 * auth do conector que ele vira (docs/flows.md, Herança entre fluxos), então podem citar
 * segredos como o config.auth de um conector; o resto do fluxo, não.
 */
function outsideAuth(flow: Flow): Flow {
  const { defaults: _defaults, ...rest } = flow
  return { ...rest, nodes: flow.nodes.filter((n) => !(n.type === 'request' && n.cache) && n.type !== 'oauth2') }
}
