import { createHash } from 'node:crypto'
import { readdir, readFile, stat } from 'node:fs/promises'
import { basename, dirname, join, relative, sep } from 'node:path'
import { parse, stringify } from 'yaml'
import { t } from '../i18n'

/**
 * Kits de uma imagem de plugin (vvpost.containers com kits no manifesto): ferramental opcional que a pessoa monta por
 * cima de uma imagem da lista, como plugins da imagem. O desenho é o do worker do VVBuilder (worker/vvbuilder_worker/
 * kits.py no vvbuilder-community): uma pasta com kits/<id>/kit.json e kits/<id>/Dockerfile, que parte de FROM base e
 * guarda o manifesto onde o programa da imagem o lê. O contexto de build é a pasta que contém kits/.
 *
 * Quem escolhe a pasta é a pessoa, num diálogo do VVPost; a página só escolhe ids. A construção roda na máquina, depois da
 * confirmação, uma camada por kit em ordem de id (cada um depois dos de depende no kit.json): base → kit1 → kit2, cada uma com --build-context base=docker-image://
 * da anterior e --build-arg KIT=sim. A etiqueta leva o hash da base e dos arquivos de cada kit: com a mesma escolha e os
 * mesmos arquivos, a imagem já montada serve e nada é construído de novo.
 */

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/
const TOOL = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$/
const CONTEXT_NAME = /^[a-z][a-z0-9-]{0,39}$/
const TARGET = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
export const MAX_KITS = 20
/** Os arquivos de um kit entram no hash da etiqueta; pasta maior que isto fica de fora (um kit é receita, não binário). */
const MAX_KIT_BYTES = 20 * 1024 * 1024
const MAX_KIT_FILES = 500

/** Um contexto extra de build que o kit constrói antes (ex.: o ferramental compilado do kit de PS1). */
export interface KitContext {
  name: string
  /** O Dockerfile, relativo à pasta do kit e dentro dela. */
  dockerfile: string
  target?: string
}

export interface Kit {
  /** A primeira montagem exige seleção explícita, mesmo para kits de plugins. */
  manual?: boolean
  id: string
  name: string
  version: string
  description: string
  tools: string[]
  contexts: KitContext[]
  /** As CLIs de agente que o kit instala (chaves de clis no kit.json), com o id do login da máquina de cada uma. */
  clis?: string[]
  /** depende no kit.json: os kits cujas camadas vêm antes desta (o kit de uma ferramenta, para o kit que a estende). */
  depends?: string[]
}

export interface KitScan {
  /** A pasta que contém kits/ (o contexto de build); null quando a pasta escolhida não tem kit nenhum. */
  root: string | null
  kits: Kit[]
  /** Pastas de kit recusadas, com o motivo. */
  problems: string[]
}

export interface KitFs {
  readdir(path: string): Promise<string[]>
  readFile(path: string): Promise<Buffer>
  isDir(path: string): Promise<boolean>
}

export const nodeFs: KitFs = {
  readdir: (path) => readdir(path),
  readFile: (path) => readFile(path),
  isDir: (path) => stat(path).then((s) => s.isDirectory(), () => false)
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/** O manifesto de um kit, com as mesmas regras do worker; null com o motivo quando ele não serve. */
export function parseKit(folder: string, raw: string): Kit | string {
  let doc: unknown
  try {
    doc = JSON.parse(raw)
  } catch {
    return t('{id}: o kit.json não é um JSON válido', { id: folder })
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return t('{id}: o kit.json não é um objeto', { id: folder })
  const o = doc as Record<string, unknown>
  const id = String(o['id'] ?? '')
  if (!ID.test(id)) return t('{id}: id inválido no kit.json', { id: folder })
  if (id !== folder) return t('{id}: o id do kit.json ({other}) não é o nome da pasta', { id: folder, other: id })
  const tools = o['ferramentas'] && typeof o['ferramentas'] === 'object' && !Array.isArray(o['ferramentas']) ? Object.keys(o['ferramentas'] as object).filter((n) => TOOL.test(n)) : []
  const contexts: KitContext[] = []
  const build = o['build'] && typeof o['build'] === 'object' && !Array.isArray(o['build']) ? (o['build'] as Record<string, unknown>) : {}
  const ctx = build['contextos'] && typeof build['contextos'] === 'object' && !Array.isArray(build['contextos']) ? (build['contextos'] as Record<string, unknown>) : {}
  for (const [name, value] of Object.entries(ctx)) {
    const c = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
    const dockerfile = text(c['dockerfile'], 200)
    const target = text(c['target'], 64)
    if (!CONTEXT_NAME.test(name) || name === 'base') return t('{id}: contexto de build inválido ({name})', { id, name })
    if (!dockerfile || dockerfile.includes('..') || /^[\\/]|^[A-Za-z]:/.test(dockerfile)) return t('{id}: o Dockerfile do contexto {name} precisa ficar dentro da pasta do kit', { id, name })
    if (target && !TARGET.test(target)) return t('{id}: target inválido no contexto {name}', { id, name })
    contexts.push({ name, dockerfile: dockerfile.replace(/\\/g, '/'), ...(target && { target }) })
  }
  const clis = o['clis'] && typeof o['clis'] === 'object' && !Array.isArray(o['clis']) ? Object.keys(o['clis'] as object).filter((n) => ID.test(n)) : []
  const rawDepends = o['depende'] ?? []
  if (!Array.isArray(rawDepends) || rawDepends.some((d) => typeof d !== 'string' || !ID.test(d) || d === id)) return t('{id}: depende é a lista dos ids de outros kits', { id })
  const depends = [...new Set(rawDepends as string[])]
  return {
    id,
    ...(o['manual'] === true && { manual: true }),
    name: text(o['nome'], 80) || id,
    version: text(o['versao'], 40),
    description: text(o['descricao'], 400),
    tools,
    contexts,
    ...(clis.length && { clis }),
    ...(depends.length && { depends })
  }
}

/**
 * A ordem das camadas: cada kit depois dos de que depende (depende), e o resto por id. Um kit que depende de outro que
 * não está entre os escolhidos, ou um ciclo, é erro: a camada da ferramenta precisa vir antes da do kit que a estende.
 */
export function kitOrder<T extends { kit: Pick<Kit, 'id' | 'depends'> }>(kits: readonly T[]): T[] {
  const byId = new Map(kits.map((k) => [k.kit.id, k]))
  for (const k of kits) {
    const missing = (k.kit.depends ?? []).filter((d) => !byId.has(d))
    if (missing.length) throw new Error(t('O kit {id} depende de {list}, que não está escolhido.', { id: k.kit.id, list: missing.join(', ') }))
  }
  const out: T[] = []
  const state = new Map<string, 'visiting' | 'done'>()
  const visit = (k: T, path: string[]): void => {
    const s = state.get(k.kit.id)
    if (s === 'done') return
    if (s === 'visiting') throw new Error(t('Os kits dependem uns dos outros em ciclo: {path}.', { path: [...path, k.kit.id].join(' → ') }))
    state.set(k.kit.id, 'visiting')
    for (const d of [...(k.kit.depends ?? [])].sort()) visit(byId.get(d)!, [...path, k.kit.id])
    state.set(k.kit.id, 'done')
    out.push(k)
  }
  for (const k of [...kits].sort((a, b) => a.kit.id.localeCompare(b.kit.id))) visit(k, [])
  return out
}

/**
 * Os kits de uma pasta: a própria pasta com kits/ dentro (a raiz de um repositório de kits) ou a pasta kits/. Cada kit
 * precisa de kit.json e Dockerfile; o que não serve fica em problems e não impede os outros.
 */
export async function scanKits(folder: string, fs: KitFs = nodeFs): Promise<KitScan> {
  let root: string
  let dir: string
  if (await fs.isDir(join(folder, 'kits'))) {
    root = folder
    dir = join(folder, 'kits')
  } else if (basename(folder) === 'kits' && (await fs.isDir(folder))) {
    root = dirname(folder)
    dir = folder
  } else return { root: null, kits: [], problems: [t('A pasta {folder} não tem kits/<id>/kit.json.', { folder })] }
  const kits: Kit[] = []
  const problems: string[] = []
  const names = (await fs.readdir(dir).catch(() => [] as string[])).sort()
  for (const name of names) {
    if (!(await fs.isDir(join(dir, name)))) continue
    const manifest = await fs.readFile(join(dir, name, 'kit.json')).catch(() => null)
    if (!manifest) continue
    if (!(await fs.readFile(join(dir, name, 'Dockerfile')).catch(() => null))) {
      problems.push(t('{id}: falta o Dockerfile', { id: name }))
      continue
    }
    const kit = parseKit(name, manifest.toString('utf8'))
    if (typeof kit === 'string') problems.push(kit)
    else if (kits.length < MAX_KITS) kits.push(kit)
  }
  if (!kits.length && !problems.length) problems.push(t('A pasta {folder} não tem kits/<id>/kit.json.', { folder }))
  return { root: kits.length ? root : null, kits, problems }
}

/** O hash dos arquivos da pasta de um kit (caminho relativo e conteúdo, em ordem), para a etiqueta da imagem. */
export async function hashKit(root: string, id: string, fs: KitFs = nodeFs): Promise<string> {
  const base = join(root, 'kits', id)
  const files: string[] = []
  const walk = async (dir: string) => {
    for (const name of (await fs.readdir(dir)).sort()) {
      const path = join(dir, name)
      if (await fs.isDir(path)) await walk(path)
      else files.push(path)
      if (files.length > MAX_KIT_FILES) throw new Error(t('O kit {id} tem mais de {n} arquivos.', { id, n: MAX_KIT_FILES }))
    }
  }
  await walk(base)
  const h = createHash('sha256')
  let bytes = 0
  for (const path of files) {
    const data = await fs.readFile(path)
    bytes += data.length
    if (bytes > MAX_KIT_BYTES) throw new Error(t('O kit {id} passa de {mb} MB: um kit é receita, o que pesa vem no build.', { id, mb: MAX_KIT_BYTES / 1024 / 1024 }))
    h.update(relative(base, path).split(sep).join('/')).update('\0').update(data).update('\0')
  }
  return h.digest('hex')
}

/** O hash do Dockerfile de um contexto extra: o que decide se ele precisa ser construído de novo. */
export async function hashContext(root: string, id: string, context: KitContext, fs: KitFs = nodeFs): Promise<string> {
  return createHash('sha256').update(await fs.readFile(join(root, 'kits', id, ...context.dockerfile.split('/')))).digest('hex')
}

/** Um docker build da montagem: a etiqueta e os argumentos depois de "docker". */
export interface KitBuildStep {
  kit: string
  /** O contexto extra que este passo constrói, ou null para a camada do kit. */
  context: string | null
  tag: string
  args: string[]
}

export interface KitPlan {
  /** A imagem final (base com todos os kits). */
  image: string
  steps: KitBuildStep[]
}

const short = (hex: string) => hex.slice(0, 16)

/** O nome local das imagens montadas: vvpost-kits/<projeto>. */
export const kitRepo = (project: string) => `vvpost-kits/${project.toLowerCase().replace(/[^a-z0-9._-]/g, '-')}`

/**
 * Os builds, em ordem, para montar os kits escolhidos por cima da base. Cada etiqueta encadeia o hash da anterior: a
 * mesma base e os mesmos arquivos dão a mesma imagem.
 */
export function planKits(project: string, base: string, kits: Array<{ kit: Kit; root: string; hash: string; contextHashes?: Record<string, string> }>): KitPlan {
  const repo = kitRepo(project)
  const steps: KitBuildStep[] = []
  let below = base
  let chain = createHash('sha256').update(base).digest('hex')
  // Cada kit tem a pasta dele (a escolhida ou a de um plugin instalado), que é o contexto de build da camada.
  for (const { kit, root, hash, contextHashes } of kitOrder(kits)) {
    const contexts: string[] = []
    for (const c of kit.contexts) {
      // O contexto (o ferramental compilado, que pode levar horas) só muda com o próprio Dockerfile, não com o resto do kit.
      const tag = `${repo}-${kit.id}-${c.name}:${short(createHash('sha256').update(contextHashes?.[c.name] ?? hash).update(c.target ?? '').digest('hex'))}`
      steps.push({ kit: kit.id, context: c.name, tag, args: ['build', '-t', tag, '-f', join(root, 'kits', kit.id, ...c.dockerfile.split('/')), ...(c.target ? ['--target', c.target] : []), join(root, 'kits', kit.id)] })
      contexts.push('--build-context', `${c.name}=docker-image://${tag}`)
    }
    const week = kit.id === 'security' ? String(Math.floor(Date.now() / 604800000)) : ''
    if (week) contexts.push('--build-arg', 'VVPOST_DB_WEEK=' + week)
    chain = createHash('sha256').update(chain).update(kit.id).update(hash).update(week).digest('hex')
    const tag = `${repo}:${short(chain)}`
    steps.push({ kit: kit.id, context: null, tag, args: ['build', '-t', tag, '-f', join(root, 'kits', kit.id, 'Dockerfile'), '--build-arg', 'KIT=sim', '--build-context', `base=docker-image://${below}`, ...contexts, root] })
    below = tag
  }
  return { image: below, steps }
}

/**
 * A cópia do Compose com a imagem montada no lugar da base: no image dos serviços que a usam e nas variáveis de ambiente
 * desses serviços com o mesmo valor (a imagem dos sandboxes, que é a do próprio serviço). O resto fica como veio.
 */
export function swapImage(compose: string, base: string, image: string): string {
  const doc = parse(compose, { maxAliasCount: 50 }) as Record<string, unknown>
  const services = (doc['services'] ?? {}) as Record<string, Record<string, unknown>>
  for (const s of Object.values(services)) {
    if (!s || s['image'] !== base) continue
    s['image'] = image
    const env = s['environment']
    if (Array.isArray(env)) s['environment'] = env.map((e) => (typeof e === 'string' && e.endsWith(`=${base}`) ? `${e.slice(0, -base.length)}${image}` : e))
    else if (env && typeof env === 'object') for (const [k, v] of Object.entries(env)) if (v === base) (env as Record<string, unknown>)[k] = image
  }
  return stringify(doc, { aliasDuplicateObjects: false })
}

/**
 * As configurações dos plugins de kit (contributes.settings) nos serviços que usam a imagem montada: cada arquivo ou
 * pasta só leitura e as variáveis VVPOST_CONFIG_*. O resto do Compose fica como veio.
 */
export function withKitConfig(compose: string, image: string, configs: readonly { mounts: { host: string; container: string }[]; env: Record<string, string> }[]): string {
  if (!configs.length) return compose
  const doc = parse(compose, { maxAliasCount: 50 }) as Record<string, unknown>
  const services = (doc['services'] ?? {}) as Record<string, Record<string, unknown>>
  for (const s of Object.values(services)) {
    if (!s || s['image'] !== image) continue
    const volumes = Array.isArray(s['volumes']) ? (s['volumes'] as unknown[]) : []
    for (const c of configs) for (const m of c.mounts) volumes.push({ type: 'bind', source: m.host.replaceAll('$', '$$$$'), target: m.container, read_only: true })
    if (volumes.length) s['volumes'] = volumes
    // $ é interpolação no Compose: o valor vai como veio.
    const vars = Object.fromEntries(Object.entries(Object.assign({}, ...configs.map((c) => c.env)) as Record<string, string>).map(([k, v]) => [k, v.replaceAll('$', '$$$$')]))
    const env = s['environment']
    if (Array.isArray(env)) s['environment'] = [...env.filter((e) => typeof e !== 'string' || !(e.split('=')[0]! in vars)), ...Object.entries(vars).map(([k, v]) => `${k}=${v}`)]
    else s['environment'] = { ...((env as Record<string, unknown>) ?? {}), ...vars }
  }
  return stringify(doc, { aliasDuplicateObjects: false })
}

/** A escolha da pessoa, gravada ao lado do .env: a pasta dos kits e os ids. */
export interface KitChoice {
  source: string | null
  ids: string[]
}

export function parseChoice(raw: string | null): KitChoice {
  if (!raw) return { source: null, ids: [] }
  try {
    const o = JSON.parse(raw) as Record<string, unknown>
    const ids = Array.isArray(o['ids']) ? [...new Set(o['ids'].map(String).filter((id) => ID.test(id)))].slice(0, MAX_KITS) : []
    return { source: typeof o['source'] === 'string' && o['source'] ? o['source'] : null, ids }
  } catch {
    return { source: null, ids: [] }
  }
}

/**
 * As linhas que dizem por que a montagem de um kit falhou, tiradas do log do build: o fim do log é a pilha do Node e o
 * resumo do Docker ("did not complete successfully"), e a causa (npm error, error:, fatal:) fica dezenas de linhas acima.
 * Sem o prefixo do BuildKit (#7 71.12), sem repetição, até 3; o resumo do Docker só quando não há outra.
 */
export function buildCause(lines: readonly string[]): string[] {
  const clean = lines.map((l) => l.replace(/^#\d+\s+(?:\d+(?:\.\d+)?\s+)?/, '').trim()).filter(Boolean)
  const generic = (l: string) => /did not complete successfully|^ERROR: failed to (build|solve)|A complete log of this run/i.test(l)
  const errors = clean.filter((l) => /^(npm (error|ERR!)|error[:\s]|fatal:|E: |ERROR:)/i.test(l) || /\b(error|ERR!)\b.*(code|reason|failed|not found)/i.test(l))
  const specific = [...new Set(errors.filter((l) => !generic(l)))]
  return (specific.length ? specific : [...new Set(errors)]).slice(0, 3).map((l) => l.slice(0, 300))
}
