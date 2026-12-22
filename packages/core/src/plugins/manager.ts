import { freshSecurity } from './security-status'
import { localPluginState } from './local-state'
import { createHash, randomUUID } from 'node:crypto'
import { cp, mkdir, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { validatePluginManifest, type PluginManifest } from '@vvpost/schemas'
import type {
  DiagramCatalog,
  DiagramIcon,
  DiagramIconPack,
  PluginBuildInfo,
  PluginCatalog,
  PluginCatalogItem,
  PluginCatalogListing,
  PluginCatalogReadme,
  PluginCatalogSource,
  PluginCatalogStep,
  PluginContribution,
  PluginInfo,
  PluginInstallPreview,
  PluginOrigin,
  PluginPageEntry,
  PluginPermissionsInfo,
  PluginRegistryListing,
  PluginSignatureInfo,
  TrustedPluginKey
} from '../types'
import { extractArchive } from './archive'
import { satisfiesVersion } from './requirements'
import { applySettings, effectiveSettings, missingSettings as missingSettingIds, readAllSettings, settingEnvName, settingMountPath, writeAllSettings, type SettingValue, type SettingValues } from './settings'
import { checkRegistryUrl, compareVersions as compareSemver, defaultFetcher, fetchRegistryIndex, latestVersion, RegistryError, sha256Hex, type ConditionalFetcher, type Fetcher } from './registry'
import { fingerprintOf, INSTALL_RECORD, SIGNATURE_FILE, verifyPluginDir } from './signature'
import { PQ_PUBLIC_KEY_BYTES, pqFingerprintOf } from './pq'
import { absoluteReadmeLinks, catalogSources, compatibilityOf, checkSourceUrl, COMMUNITY_INDEX_KEY, COMMUNITY_INDEX_KEY_PQ, COMMUNITY_INDEX_URL, isTeamPlugin, IndexNotCachedError, loadIndex, MAX_README_BYTES, pickVersion, pinnedPqFor, rawReadmeUrls, revocation, type IndexMode, type LoadedIndex } from './catalog'
import { buildPlugin, canonicalPackage, fetchPluginSource } from './source-build'
import { describeNetworkRules, needsNetwork, staticNetworkRules } from '../sandbox/network-rules'
import { netnsAvailable } from '../sandbox/os'
import { assertFeature, featureDenial, pluginContributionDenial } from '../policy/features'
import { notifyPlugin, pluginPolicy, pluginPolicyDenial, sourcePolicyDenial, type PluginPolicySubject } from '../policy/plugins'
import { PluginWorker, type Invocation, type InvokeOutcome, type PluginWorkerOptions } from './host'
import type { ContributionKind, PluginHttpRequest, PluginHttpResult } from './protocol'
import { PluginToolRunner, type PluginToolDecl, type PluginToolRequest, type PluginToolResult } from './tools'
import { COMMAND_TIMEOUT_MS, commandToolName, RESERVED_NAMESPACES, type PluginCommandEntry } from './commands'
import { t } from '../i18n'

export const MANIFEST_FILE = 'vvpost-plugin.json'
/** Teto de um pacote de ícones dos diagramas (Iconify JSON). */
const MAX_ICON_PACK_BYTES = 4 * 1024 * 1024
const MAX_ICONS_PER_PACK = 10_000
const MAX_ICON_BODY = 64 * 1024
/** Exportadores por plugin e o tempo de uma exportação (um site grande leva segundos). */
const MAX_EXPORTERS = 16
const MAX_PAGES = 10
const MAX_PAGE_BYTES = 2 * 1024 * 1024
const MAX_COMPOSE_BYTES = 256 * 1024
export const PAGE_TIMEOUT_MS = 60_000
/** Teto de uma figura de renderer (a primeira vez pode montar a imagem da ferramenta e renderizar o modelo). */
export const RENDERER_TIMEOUT_MS = 600_000
export const EXPORT_TIMEOUT_MS = 180_000
/** Tempo de cada chamada de um publicador: a sessão é rápida; publicar um espaço grande, não. */
export const PUBLISHER_TIMEOUT_MS = { session: 30_000, plan: 180_000, publish: 600_000 } as const
/** Os exportadores e publicadores que vêm com o VVPost: um plugin não os troca. */
const BUILTIN_EXPORTERS = new Set(['html', 'confluence-cloud'])
/** Teto do que "Instalar de pasta" copia: um plugin não deveria trazer um disco inteiro. */
const MAX_INSTALL_FILES = 5_000
const MAX_INSTALL_BYTES = 100 * 1024 * 1024

export interface PluginManagerOptions extends PluginWorkerOptions {
  /** Plugins oficiais, que vêm com o app: só podem ser desligados. */
  officialDir: string
  /** Plugins instalados pelo usuário (userData/plugins). */
  userDir: string
  /** Quais plugins o usuário desligou, as chaves confiáveis e os registros (userData/plugins.json). */
  stateFile: string
  /** Onde os pacotes baixados e extraídos esperam a confirmação (padrão: <userDir>.staging). */
  stagingDir?: string
  /** Downloads dos registros (testes trocam). */
  fetcher?: Fetcher
  /** Download condicional do index.json das fontes (ETag); sem ele, o fetcher acima (sem ETag) ou o da rede. */
  conditionalFetcher?: ConditionalFetcher
  /** Versão do VVPost, para conferir engines.vvpost do manifesto na instalação. */
  appVersion?: string
  /** Aceita fontes e repositórios locais (file://, pastas): só os testes e o CI do índice. */
  allowLocalSources?: boolean
  /** Quem roda as ferramentas dos plugins (contributes.tools) no Docker; testes trocam. */
  toolRunner?: PluginToolRunner
}

/** userData/plugins.json. */
interface PluginState {
  disabled: string[]
  trustedKeys: TrustedPluginKey[]
  registries: string[]
  /** Fontes do catálogo que a pessoa acrescentou (a Comunidade vem com o app). */
  sources: { name: string; url: string }[]
  /** URLs de fontes desligadas (inclusive a Comunidade). */
  disabledSources: string[]
}

/** O que a instalação grava em <plugin>/.vvpost-install.json. */
interface InstallRecord {
  origin: PluginOrigin
  signature: { status: 'unsigned' } | { status: 'valid'; publicKey: string; fingerprint: string; publicKeyPq?: string; fingerprintPq?: string }
  installedAt: string
}

/** Uma prévia que o usuário pode confirmar. */
interface PendingInstall {
  id: string
  sourceDir: string
  pluginId: string
  version: string
  origin: PluginOrigin
  record: InstallRecord['signature']
  /** O que a política confere de novo na instalação (pode ter mudado desde a prévia). */
  subject: PluginPolicySubject
  replaces?: string
  artifactSha256?: string
}

interface Scanned {
  manifest?: PluginManifest
  dir: string
  source: PluginInfo['source']
  entry?: string
  error?: string
}

/** Contribuição que um nó do fluxo pode usar: de um plugin ligado, carregado e sem conflito. */
export interface ResolvedContribution {
  pluginId: string
  pluginName: string
  contribution: PluginContribution
  /** permissions.network do manifesto (connector e config: viram hosts em cada chamada). */
  network: string[]
  /** permissions.connectorCredentials: o adapter recebe a conexão resolvida do conector. */
  connectorCredentials: boolean
}

/** Como a credencial da pessoa entra nas requisições do publicador (o auth do manifesto). */
export type PluginPublisherAuth = NonNullable<PluginManifest['contributes']['publishers']>[number]['auth']

/** Um publicador de plugin ligado: quem chama monta o DocsPublisher (docs/publish/plugin.ts) com invoke. */
export interface PluginPublisherEntry {
  pluginId: string
  pluginName: string
  id: string
  title: string
  description?: string
  hosts: string[]
  auth: PluginPublisherAuth
  /**
   * Roda publishers[id][op](ctx) no processo do plugin, com as requisições de ctx.http indo a
   * onHttp; lança com a mensagem do plugin.
   */
  invoke(
    op: 'session' | 'plan' | 'publish',
    input: { target: unknown; bundle?: unknown; plan?: unknown; approval?: unknown },
    onHttp: (request: PluginHttpRequest, signal: AbortSignal) => Promise<PluginHttpResult>,
    signal?: AbortSignal
  ): Promise<unknown>
}

export type { PluginPageEntry, PluginCommandEntry }

/** Um exportador de plugin ligado: quem chama monta o exportador (docs/export/plugin.ts) com invoke. */
export interface PluginExporterEntry {
  pluginId: string
  pluginName: string
  id: string
  title: string
  description?: string
  /** Roda exporters[id].export(ctx) no processo do plugin; lança com a mensagem do plugin. */
  invoke(input: { bundle: unknown; changelog: unknown; previous: unknown }, signal?: AbortSignal): Promise<unknown>
}

/** Um extrator de fatos de plugin ligado (contributes.extractors): os padrões rodam no VVPost; sem eles, invoke. */
export interface PluginExtractorEntry {
  pluginId: string
  pluginName: string
  version: string
  extractor: NonNullable<PluginManifest['contributes']['extractors']>[number]
  /**
   * Roda extractors[id].extract(ctx) no processo do plugin com ctx.files e, em ctx.config, o que a leitura pede (os
   * tipos sob demanda, os marcadores de acesso do projeto); só nos extratores sem patterns.
   */
  invoke?(files: { path: string; text: string }[], signal?: AbortSignal, config?: Record<string, unknown>): Promise<unknown>
}

/** O que o Context Engine usa para rodar nós de plugin (flows/plugin-node.ts). */
export interface FlowPluginRunner {
  /** A contribuição, ou o motivo de ela não estar disponível (denied: a organização desligou o recurso). */
  find(kind: ContributionKind, name: string): ResolvedContribution | string | { denied: string }
  invoke(pluginId: string, invocation: Invocation): Promise<InvokeOutcome>
}

const toContributions = (manifest: PluginManifest): PluginContribution[] => [
  ...(manifest.contributes.nodes ?? []).map((n): PluginContribution => ({
    kind: 'node',
    name: n.type,
    title: n.title,
    ...(n.description && { description: n.description }),
    fields: n.fields ?? []
  })),
  ...(manifest.contributes.adapters ?? []).map((a): PluginContribution => ({
    kind: 'adapter',
    name: a.protocol,
    title: a.title,
    ...(a.description && { description: a.description }),
    fields: a.fields ?? [],
    ...(a.database && { database: a.database })
  }))
]

/** O que o plugin pode fazer, como o Extensions Hub e a prévia mostram. */
function toPermissions(manifest: PluginManifest): PluginPermissionsInfo {
  const network = manifest.permissions?.network ?? []
  const labels = new Map<string, string>()
  for (const c of [...(manifest.contributes.nodes ?? []), ...(manifest.contributes.adapters ?? [])]) {
    for (const f of c.fields ?? []) labels.set(f.key, f.label)
  }
  const summary = describeNetworkRules(network, (key) => labels.get(key) ?? key)
  if (manifest.permissions?.connectorCredentials) summary.push(t('recebe as credenciais do conector do nó'))
  for (const p of manifest.contributes.publishers ?? []) summary.push(t('publica em {x1} com a sua conta (pelo VVPost)', { x1: p.hosts.join(', ') }))
  for (const p of manifest.contributes.pages ?? []) summary.push(p.connector ? t('abre a página {title}, que fala com o conector {connector} do workspace (pelo VVPost)', { title: p.title, connector: p.connector }) : t('abre a página {title}, sem acesso à rede', { title: p.title }))
  for (const p of manifest.contributes.pages ?? []) {
    if (p.editor) summary.push(t('a página {title} abre e grava os arquivos {extensions} do projeto, um por aba', { title: p.title, extensions: p.editor.extensions.join(', ') }))
    if (p.explorer) summary.push(t('a página {title} mostra uma seção no Explorador, lida pelo processo do plugin', { title: p.title }))
    if (p.chat) summary.push(t('a página {title} mostra um chat no balão do canto, lido e escrito pelo processo do plugin', { title: p.title }))
    if (p.docs) summary.push(t('a página {title} mostra páginas só leitura em Documentos', { title: p.title }))
    if (p.status) summary.push(t('a página {title} mostra um item na barra de status', { title: p.title }))
    if (p.menu) summary.push(t('a página {title} põe "{label}" no menu de contexto do Explorador', { title: p.title, label: p.menu.label }))
    if (p.history) summary.push(t('a página {title} grava execuções no Histórico com a origem {label} e mostra a história de cada endpoint', { title: p.title, label: p.history.label }))
    if (p.findings?.length) summary.push(t('a página {title} lê os achados do workspace: {kinds}', { title: p.title, kinds: p.findings.map((k) => ({ history: t('testes vermelhos e instáveis do Histórico, com o relatório'), contract: t('o lint do contrato'), docs: t('o lint da documentação') })[k]).join(', ') }))
    if (p.secrets?.seal) summary.push(t('a página {title} pede segredos do cofre local cifrados para as chaves públicas que ela indica (só com a sua confirmação a cada envio; ela nunca vê o valor)', { title: p.title }))
    if (p.containers) summary.push(t('a página {title} sobe contêineres no Docker desta máquina (projeto {project}, com acesso ao Docker): {images}', { title: p.title, project: p.containers.project, images: p.containers.images.join(', ') }))
    if (p.containers?.kits) summary.push(t('a página {title} pode montar kits por cima de {image}: constrói na máquina os Dockerfiles da pasta que você escolher, depois de confirmar', { title: p.title, image: p.containers.kits.base }))
    if (p.repo && p.connector) summary.push(t('a página {title} lê o Git do workspace aberto, manda o histórico commitado ao conector {connector} e cria branches {branches}* com o que volta', { title: p.title, connector: p.connector, branches: p.repo.branches }))
  }
  const kits = manifest.contributes.kits
  if (kits) summary.push(t('traz kits para a imagem do plugin {plugin}: com ele instalado, a próxima subida constrói nesta máquina os Dockerfiles de {folder} (com rede, como qualquer build)', { plugin: kits.plugin, folder: kits.folder ?? 'kits' }))
  const commands = manifest.contributes.commands
  if (commands) {
    const tools = commands.items.filter((c) => c.access !== 'person')
    const names = commands.items.map((c) => c.name).join(', ')
    summary.push(
      commands.connector
        ? t('acrescenta comandos à CLI (vvpost {namespace}: {names}) que falam com o conector {connector} do workspace (pelo VVPost)', { namespace: commands.namespace, names, connector: commands.connector })
        : t('acrescenta comandos à CLI (vvpost {namespace}: {names}), sem acesso à rede pelo VVPost', { namespace: commands.namespace, names })
    )
    if (tools.length) summary.push(t('acrescenta ferramentas ao MCP do VVPost ({prefix}_*), que um agente conectado pode chamar', { prefix: commandToolName(commands.namespace, '').slice(0, -1) }))
    const destructive = tools.filter((c) => c.access === 'destructive').map((c) => c.name)
    if (destructive.length) summary.push(t('pelo MCP, {names} pedem confirmação no cliente do agente (destrutivas)', { names: destructive.join(', ') }))
    const person = commands.items.filter((c) => c.access === 'person').map((c) => c.name)
    if (person.length) summary.push(t('só pela pessoa, na CLI: {names}', { names: person.join(', ') }))
  }
  for (const x of manifest.contributes.tools ?? []) summary.push(t('roda a ferramenta {tool} no Docker desta máquina (imagem montada aqui do {file}), sem rede, lendo o workspace aberto só para leitura', { tool: x.id, file: x.dockerfile }))
  for (const x of manifest.contributes.extractors ?? []) if (!x.patterns?.length) summary.push(t('lê o código do repositório ({files}) para achar {kinds}', { files: [x.files].flat().join(', '), kinds: x.kinds.join(', ') }))
  return { network, connectorCredentials: manifest.permissions?.connectorCredentials === true, summary }
}

function pageInfo(manifest: PluginManifest): NonNullable<PluginInfo['pages']> {
  return (manifest.contributes.pages ?? []).map((p) => ({ id: p.id, title: p.title, ...(p.description && { description: p.description }), ...(p.connector && { connector: p.connector }), ...(p.repo && { repo: { branches: p.repo.branches } }), ...(p.findings?.length && { findings: [...p.findings] }), ...(p.containers && { containers: true }), ...(p.secrets?.seal && { secrets: true }), ...(p.editor && { editor: [...p.editor.extensions] }), ...(p.explorer && { explorer: true }), ...(p.chat && { chat: true }), ...(p.docs && { docs: true }), ...(p.menu && { menu: true }), ...(p.history && { history: true }) }))
}

/** O que as configurações de um plugin de kits levam ao contêiner da imagem dos kits. */
export interface PluginKitConfig {
  /** Arquivos e pastas desta máquina, só leitura no contêiner. */
  mounts: { host: string; container: string }[]
  env: Record<string, string>
}

/** requires, extensionPoints e extends do manifesto, como o PluginInfo mostra. */
function graphInfo(manifest: PluginManifest): Pick<PluginInfo, 'requires' | 'extensionPoints' | 'extends' | 'settings'> {
  const points = manifest.contributes.extensionPoints ?? []
  const settings = manifest.contributes.settings ?? []
  const extended = Object.keys(manifest.contributes.extends ?? {})
  return {
    ...(manifest.requires && Object.keys(manifest.requires).length && { requires: { ...manifest.requires } }),
    ...(points.length && { extensionPoints: points.map((p) => ({ id: p.id, description: p.description })) }),
    ...(extended.length && { extends: extended }),
    ...(settings.length && { settings: settings.map((f) => structuredClone(f)) })
  }
}

/**
 * Os de requires que não estão ligados na faixa, para cada plugin ligado do catálogo ("id faixa"). Um plugin desligado
 * ou com erro não conta como presente.
 */
export function missingRequires(plugins: readonly PluginInfo[]): Map<string, string[]> {
  const on = new Map(plugins.filter((p) => p.enabled && !p.error).map((p) => [p.id, p.version]))
  const out = new Map<string, string[]>()
  for (const p of plugins) {
    if (!p.enabled || !p.requires) continue
    const missing = Object.entries(p.requires).filter(([id, range]) => !on.has(id) || !satisfiesVersion(on.get(id)!, range)).map(([id, range]) => `${id} ${range}`)
    if (missing.length) out.set(p.id, missing)
  }
  return out
}

function publisherInfo(manifest: PluginManifest): NonNullable<PluginInfo['publishers']> {
  return (manifest.contributes.publishers ?? []).map((p) => ({ id: p.id, title: p.title, ...(p.description && { description: p.description }), hosts: p.hosts }))
}

export async function readManifest(dir: string, options: { requireMain?: boolean } = {}): Promise<{ manifest: PluginManifest; entry: string } | { error: string }> {
  let raw: string
  try {
    raw = await readFile(join(dir, MANIFEST_FILE), 'utf8')
  } catch (err) {
    return { error: (err as NodeJS.ErrnoException).code === 'ENOENT' ? t('sem {file}', { file: MANIFEST_FILE }) : (err as Error).message }
  }
  let doc: unknown
  try {
    doc = JSON.parse(raw)
  } catch (err) {
    return { error: t('{MANIFEST_FILE}: JSON inválido ({message})', { MANIFEST_FILE, message: (err as Error).message }) }
  }
  const result = validatePluginManifest(doc)
  if (!result.ok) {
    return { error: `${MANIFEST_FILE}: ${result.issues.slice(0, 3).map((i) => `${i.path || '/'}: ${i.message}`).join('; ')}` }
  }
  const perms = result.value.permissions
  if (perms?.connectorCredentials && (perms.network ?? []).some((r) => r !== 'connector' && !r.startsWith('config:'))) {
    return { error: t('{MANIFEST_FILE}: connectorCredentials só vale com permissions.network restrito a connector e config:<campo>', { MANIFEST_FILE }) }
  }
  const namespace = result.value.contributes.commands?.namespace
  if (namespace && RESERVED_NAMESPACES.has(namespace)) {
    return { error: t('{MANIFEST_FILE}: o namespace de comandos "{namespace}" é um comando do VVPost', { MANIFEST_FILE, namespace }) }
  }
  const semConector = (result.value.contributes.pages ?? []).find((p) => p.repo && !p.connector)
  if (semConector) return { error: t('{MANIFEST_FILE}: a página {pageId} declara repo sem connector (o Git só vai e volta pelo conector da página)', { MANIFEST_FILE, pageId: semConector.id }) }
  const entry = resolve(dir, result.value.main)
  if (!entry.startsWith(resolve(dir) + sep)) return { error: t('main fora da pasta do plugin') }
  if (options.requireMain === false) return { manifest: result.value, entry }
  const info = await stat(entry).catch(() => null)
  if (!info?.isFile()) return { error: t('o arquivo de main ({main}) não existe', { main: result.value.main }) }
  return { manifest: result.value, entry }
}

async function scanDir(dir: string, source: PluginInfo['source']): Promise<Scanned[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  const out: Scanned[] = []
  for (const e of entries.filter((e) => e.isDirectory() && !e.name.startsWith('.')).sort((a, b) => a.name.localeCompare(b.name))) {
    const pluginDir = join(dir, e.name)
    const read = await readManifest(pluginDir)
    out.push('error' in read ? { dir: pluginDir, source, error: read.error } : { dir: pluginDir, source, ...read })
  }
  return out
}

/** Arquivos e bytes de uma pasta (sem .git e node_modules/.cache), parando no teto. */
async function measure(dir: string): Promise<{ files: number; bytes: number; tooLarge: boolean }> {
  let files = 0
  let bytes = 0
  const walk = async (path: string): Promise<boolean> => {
    for (const e of await readdir(path, { withFileTypes: true })) {
      if (e.name === '.git') continue
      const full = join(path, e.name)
      if (e.isDirectory()) {
        if (!(await walk(full))) return false
      } else if (e.isFile()) {
        files++
        bytes += (await stat(full)).size
        if (files > MAX_INSTALL_FILES || bytes > MAX_INSTALL_BYTES) return false
      }
    }
    return true
  }
  const complete = await walk(dir)
  return { files, bytes, tooLarge: !complete }
}

/** A chave que o índice fixa, com a pública ML-DSA-65 que precisa acompanhá-la (a da curadoria, ou a declarada). */
function pinWithPq(publicKey: string, signer: string, declaredPq?: string): { publicKey: string; signer: string; publicKeyPq?: string } {
  const publicKeyPq = pinnedPqFor(publicKey, declaredPq)
  return { publicKey, signer, ...(publicKeyPq && { publicKeyPq }) }
}

/**
 * A assinatura conferida, contra as chaves confiáveis e a chave fixada pelo registro. Uma chave que
 * tem a pública ML-DSA-65 conhecida (fixada ou guardada ao confiar) só vale com a assinatura pós-quântica dela.
 */
function describeSignature(
  check: Awaited<ReturnType<typeof verifyPluginDir>>,
  trusted: TrustedPluginKey[],
  pinned?: { publicKey: string; signer: string; publicKeyPq?: string }
): PluginSignatureInfo {
  if (check.status === 'unsigned') return { status: 'unsigned' }
  if (check.status === 'invalid') return { status: 'invalid', reason: check.reason }
  const base = { publicKey: check.publicKey, fingerprint: check.fingerprint, ...(check.fingerprintPq && { fingerprintPq: check.fingerprintPq }) }
  const pqMatches = (expected?: string): boolean => !expected || check.publicKeyPq === expected
  if (pinned?.publicKey === check.publicKey && pqMatches(pinned.publicKeyPq)) return { status: 'trusted', ...base, signer: pinned.signer }
  const key = trusted.find((k) => k.publicKey === check.publicKey && pqMatches(k.publicKeyPq))
  return key ? { status: 'trusted', ...base, signer: key.name } : { status: 'untrusted', ...base }
}

/** Um plugin instalado que a política da organização proíbe agora (o motivo), ou null. */
function installedPolicyDenial(manifest: PluginManifest, record: InstallRecord | null): string | null {
  const origin = record?.origin
  return pluginPolicyDenial({
    id: manifest.id,
    ...(record?.signature.status === 'valid' && { publicKey: record.signature.publicKey }),
    ...(origin?.registry && { origin: { ...(origin.source && { name: origin.source }), url: origin.registry } }),
    network: manifest.permissions?.network ?? [],
    connectorCredentials: manifest.permissions?.connectorCredentials === true
  })
}

async function readRecord(dir: string): Promise<InstallRecord | null> {
  try {
    const record = JSON.parse(await readFile(join(dir, INSTALL_RECORD), 'utf8')) as InstallRecord
    if (record?.signature?.status === 'valid' && typeof record.signature.publicKey === 'string') {
      return { ...record, signature: { ...record.signature, fingerprint: fingerprintOf(record.signature.publicKey) } }
    }
    return record?.origin ? { ...record, signature: { status: 'unsigned' } } : null
  } catch {
    return null
  }
}

/**
 * Plugins do VVPost (Plugin SDK). Duas origens: os oficiais, que vêm com o
 * app, e os instalados pelo usuário em userData/plugins (copiados de uma pasta pelo
 * Extensions Hub, depois de ele ver o que o plugin contribui). Nada é carregado de
 * dentro de um workspace: clonar um repositório nunca roda código de plugin.
 *
 * As pastas são relidas a cada listagem e a cada execução de fluxo (são poucos
 * arquivos pequenos); o código de cada plugin só sobe, num processo com sandbox, quando um
 * nó dele roda.
 */
export class PluginManager {
  private readonly workers = new Map<string, PluginWorker>()
  /** Plugins ligados e sem conflito com contributes.diagrams, da última varredura. */
  private diagramSources: { id: string; name: string; dir: string; diagrams: NonNullable<PluginManifest['contributes']['diagrams']> }[] = []
  private exporterSources: { pluginId: string; pluginName: string; id: string; title: string; description?: string }[] = []
  private extractorSources: Omit<PluginExtractorEntry, 'invoke'>[] = []
  private publisherSources: Omit<PluginPublisherEntry, 'invoke'>[] = []
  private pageSources: (PluginPageEntry & { dir: string; file: string })[] = []
  /** Os kits que os plugins ligados trazem para a imagem de outro plugin (contributes.kits). */
  private kitSources: { pluginId: string; pluginName: string; target: string; dir: string; folder: string }[] = []
  private docFileSources: { pluginId: string; dir: string; folder: string }[] = []
  /** Os tipos de documento dos plugins ligados (contributes.docTypes), com os caminhos já como plugin:<id>/... */
  private docTypeSources: import('../docs/doc-types').PluginDocType[] = []
  private rendererSources: { pluginId: string; version: string; id: string; title: string; timeoutMs?: number }[] = []
  /** O que os plugins ligados contribuem nos pontos de outros (contributes.extends). */
  private extendSources: { pluginId: string; target: string; point: string; value: unknown }[] = []
  private commandSources: PluginCommandEntry[] = []
  /** As ferramentas de cada plugin ligado (contributes.tools), com a pasta dele. */
  private toolSources = new Map<string, { dir: string; tools: PluginToolDecl[] }>()
  private toolRunnerInstance: PluginToolRunner | undefined
  private pendingInstall: PendingInstall | null = null
  /** Contribuições (kind:name) de plugins que a política da organização desligou, com o motivo, da última varredura. */
  private readonly denied = new Map<string, string>()

  constructor(private readonly options: PluginManagerOptions) {}

  private get stagingDir(): string {
    return this.options.stagingDir ?? `${resolve(this.options.userDir)}.staging`
  }

  async catalog(): Promise<PluginCatalog> {
    return (await this.scan()).catalog
  }

  async setEnabled(id: string, enabled: boolean): Promise<PluginCatalog> {
    const state = await this.readState()
    const disabled = new Set(state.disabled)
    if (enabled) disabled.delete(id)
    else disabled.add(id)
    await this.writeState({ ...state, disabled: [...disabled] })
    if (!enabled) await this.stopWorker(id, t('o plugin {id} foi desligado', { id }))
    return this.catalog()
  }

  /** As fontes do catálogo, a Comunidade primeiro. */
  async catalogSources(): Promise<PluginCatalogSource[]> {
    return catalogSources(await this.readState())
  }

  /** Acrescenta uma fonte do catálogo, depois de ler o índice dela. */
  async addSource(url: string, name?: string): Promise<PluginCatalog> {
    const normalized = checkSourceUrl(url, this.allowLocal)
    const refused = sourcePolicyDenial({ url: normalized, builtin: false })
    if (refused) throw new Error(refused)
    const state = await this.readState()
    const existing = catalogSources(state)
    if (existing.some((s) => s.url === normalized)) throw new Error(t('A fonte {url} já está na lista.', { url: normalized }))
    const loaded = await this.openIndex({ name: name?.trim() || normalized, url: normalized, builtin: false }, 'network')
    const label = name?.trim() || loaded.index.name || normalized
    await loaded.dispose()
    if (existing.some((s) => s.name.toLowerCase() === label.toLowerCase())) throw new Error(t('Já existe uma fonte chamada {name}. Dê outro nome.', { name: label }))
    await this.writeState({ ...state, sources: [...state.sources, { name: label, url: normalized }] })
    return this.catalog()
  }

  /** Tira uma fonte da lista. A Comunidade não sai, só desliga. */
  async removeSource(url: string): Promise<PluginCatalog> {
    const state = await this.readState()
    const locked = catalogSources(state).find((s) => s.url === url)?.locked
    if (locked) throw new Error(locked)
    await this.writeState({ ...state, sources: state.sources.filter((s) => s.url !== url), disabledSources: state.disabledSources.filter((u) => u !== url) })
    await rm(this.indexCacheDir(url), { recursive: true, force: true })
    return this.catalog()
  }

  async setSourceEnabled(url: string, enabled: boolean): Promise<PluginCatalog> {
    const state = await this.readState()
    const locked = catalogSources(state).find((s) => s.url === url)?.locked
    if (locked) throw new Error(locked)
    const disabled = new Set(state.disabledSources)
    if (enabled) disabled.delete(url)
    else disabled.add(url)
    await this.writeState({ ...state, disabledSources: [...disabled] })
    return this.catalog()
  }

  /** O que cada fonte ligada oferece, com o que já está instalado e de onde veio. */
  async browseCatalog(options: { cached?: boolean } = {}): Promise<PluginCatalogListing[]> {
    const [{ plugins }, state] = await Promise.all([this.catalog(), this.readState()])
    const records = new Map<string, InstallRecord | null>()
    await Promise.all(plugins.filter((p) => p.source === 'user').map(async (p) => records.set(p.id, await readRecord(p.dir))))
    const sources = catalogSources(state).filter((s) => s.enabled)
    return Promise.all(
      sources.map(async (source): Promise<PluginCatalogListing> => {
        let loaded: LoadedIndex
        try {
          loaded = await this.openIndex(source, options.cached ? 'cache' : 'prefer-network')
        } catch (err) {
          if (err instanceof IndexNotCachedError) return { source, indexSignature: 'unsigned', notCached: true, plugins: [] }
          return { source, indexSignature: 'unsigned', error: (err as Error).message, plugins: [] }
        }
        await loaded.dispose()
        const items = loaded.index.plugins.map((entry): PluginCatalogItem => {
          const picked = pickVersion(entry, this.options.appVersion)
          const shown = picked.version ?? [...entry.versions].sort((a, b) => compareSemver(b.version, a.version))[0]!
          const installed = plugins.find((p) => p.id === entry.id)
          const record = records.get(entry.id)
          const fromHere = !!record && record.origin.kind === 'catalog' && record.origin.registry === source.url
          const revoked = installed && fromHere ? revocation(loaded.index, entry.id, installed.version) : null
          const blocked = pluginPolicyDenial({
            id: entry.id,
            ...(entry.publicKey && { publicKey: entry.publicKey }),
            origin: { name: source.name, url: source.url },
            network: shown.permissions?.network ?? [],
            connectorCredentials: !!shown.permissions?.connectorCredentials
          })
          return {
            source: { name: source.name, url: source.url, builtin: source.builtin },
            id: entry.id,
            name: entry.name,
            summary: entry.summary,
            author: { name: entry.author.name, ...(entry.author.github && { github: entry.author.github }) },
            repository: entry.repository,
            ...(entry.homepage && { homepage: entry.homepage }),
            license: entry.license,
            categories: entry.categories ?? [],
            ...(picked.version ? { latest: picked.version.version } : { incompatible: picked.reason ?? '' }),
            versions: entry.versions.map((v) => v.version).sort((a, b) => compareSemver(b, a)),
            network: shown.permissions?.network ?? [],
            connectorCredentials: !!shown.permissions?.connectorCredentials,
            contributes: (shown.contributes ?? {}) as Record<string, string[]>,
            signed: !!entry.publicKey,
            ...(entry.unmaintained && { unmaintained: true }),
            ...(isTeamPlugin(entry, loaded.indexSignature) && { team: true }),
            ...(installed && { installed: installed.version, installedFromHere: fromHere }),
            ...(installed?.source === 'official' && { official: true }),
            ...(revoked && { revoked }),
            ...(blocked && { blocked }),
            ...compatibilityOf(loaded.compatibility, entry.id, shown.version)
          }
        })
        return { source, indexSignature: loaded.indexSignature, ...(loaded.cachedAt && { cachedAt: loaded.cachedAt }), ...(loaded.offline && { offline: loaded.offline }), plugins: items }
      })
    )
  }

  /**
   * As versões instaladas do catálogo que a fonte de origem revogou (id → motivo), lidas só da cópia dos índices em
   * disco: o vvpost validate e o run não vão à rede por isso. Fonte sem cópia não acusa nada.
   */
  async revokedInstalled(): Promise<Map<string, string>> {
    const [{ plugins }, state] = await Promise.all([this.catalog(), this.readState()])
    const sources = catalogSources(state)
    const out = new Map<string, string>()
    for (const p of plugins) {
      const o = p.origin
      if (p.source !== 'user' || o?.kind !== 'catalog' || !o.registry) continue
      const source = sources.find((s) => s.url === o.registry) ?? { name: o.source ?? o.registry, url: o.registry, builtin: false }
      const loaded = await this.openIndex(source, 'cache').catch(() => null)
      if (!loaded) continue
      const reason = revocation(loaded.index, p.id, p.version)
      if (reason) out.set(p.id, reason)
    }
    return out
  }

  /**
   * Instalação pelo catálogo: busca o commit que o índice fixa no repositório do autor, monta na pasta
   * temporária (receita do manifesto), confere o hash do pacote canônico com o do índice e põe a
   * assinatura do autor guardada no índice; o resto é a prévia de sempre.
   */
  async previewFromCatalog(sourceUrl: string, pluginId: string, version?: string, onStep?: (step: PluginCatalogStep) => void): Promise<PluginInstallPreview> {
    assertFeature('plugins')
    await this.clearStaging()
    const state = await this.readState()
    const source = catalogSources(state).find((s) => s.url === sourceUrl)
    let origin: PluginOrigin = { kind: 'catalog', location: sourceUrl, registry: sourceUrl, ...(source && { source: source.name }) }
    let loaded: LoadedIndex | null = null
    try {
      if (!source) throw new Error(t('A fonte {url} não está na lista.', { url: sourceUrl }))
      if (!source.enabled) throw new Error(t('A fonte {name} está desligada.', { name: source.name }))
      onStep?.('index')
      // Instalar lê o índice de agora: uma revogação nova não pode passar por causa da cópia em disco.
      loaded = await this.openIndex(source, 'network')
      const entry = loaded.index.plugins.find((p) => p.id === pluginId)
      if (!entry) throw new Error(t('a fonte {name} não tem o plugin {pluginId}', { name: source.name, pluginId }))
      const picked = pickVersion(entry, this.options.appVersion, version)
      if (!picked.version) throw new Error(`${pluginId}: ${picked.reason ?? ''}`)
      const chosen = picked.version
      origin = { kind: 'catalog', location: `${entry.repository}@${chosen.commit}`, registry: source.url, source: source.name, repository: entry.repository, commit: chosen.commit }
      const work = join(this.stagingDir, randomUUID())
      onStep?.('fetch')
      const srcDir = await fetchPluginSource({ repository: entry.repository, commit: chosen.commit, ...(chosen.path && { path: chosen.path }) }, join(work, 'src'), { allowLocal: this.allowLocal })
      onStep?.('build')
      const built = await buildPlugin(srcDir, join(work, 'pkg'), { ...(this.options.fetcher && { fetcher: this.options.fetcher }) })
      onStep?.('verify')
      const pkg = await canonicalPackage(built.dir)
      if (pkg.sha256 !== chosen.artifactSha256) {
        throw new Error(t('o plugin montado não confere com o hash do índice (montado {got}, índice {want}): a fonte mudou ou o build não reproduz nesta máquina', { got: pkg.sha256.slice(0, 12), want: chosen.artifactSha256.slice(0, 12) }))
      }
      await rm(srcDir, { recursive: true, force: true })
      const sig = await loaded.signatureOf(entry.id, chosen.version)
      if (sig) await writeFile(join(built.dir, SIGNATURE_FILE), sig)
      const revoked = revocation(loaded.index, entry.id, chosen.version)
      origin = { ...origin, artifactSha256: pkg.sha256 }
      const build: PluginBuildInfo = { recipe: built.recipe, commit: chosen.commit, artifactSha256: pkg.sha256, installScripts: built.installScripts, ...(revoked && { revoked }) }
      const preview = await this.preview(built.dir, origin, {
        expect: { id: entry.id, version: chosen.version },
        ...(entry.publicKey && { pinnedKey: pinWithPq(entry.publicKey, t('fonte {name}', { name: source.name }), entry.publicKeyPq) }),
        ...(revoked && { problems: [t('a fonte {name} revogou esta versão: {reason}', { name: source.name, reason: revoked })] })
      })
      if (this.pendingInstall?.id === preview.id) this.pendingInstall.artifactSha256 = pkg.sha256
      return { ...preview, build }
    } catch (err) {
      return this.failedPreview(origin.location, origin, (err as Error).message)
    } finally {
      await loaded?.dispose()
    }
  }

  /**
   * O README de um plugin do catálogo no commit fixado da versão (a recomendada, sem `version`). Vem do que o
   * índice publica (readmes/<id>/<versão>.md) ou, no GitHub, do arquivo no commit; o commit não muda, então
   * fica guardado em disco e abre sem rede da segunda vez em diante.
   */
  async catalogReadme(sourceUrl: string, pluginId: string, version?: string): Promise<PluginCatalogReadme> {
    const source = catalogSources(await this.readState()).find((s) => s.url === sourceUrl)
    if (!source) throw new Error(t('A fonte {url} não está na lista.', { url: sourceUrl }))
    const loaded = await this.openIndex(source, 'prefer-network')
    try {
      const entry = loaded.index.plugins.find((p) => p.id === pluginId)
      if (!entry) throw new Error(t('a fonte {name} não tem o plugin {pluginId}', { name: source.name, pluginId }))
      const chosen = version ? entry.versions.find((v) => v.version === version) : (pickVersion(entry, this.options.appVersion).version ?? [...entry.versions].sort((a, b) => compareSemver(b.version, a.version))[0])
      if (!chosen) throw new Error(t('a fonte não tem {id}@{version}', { id: pluginId, version: version ?? '?' }))
      const base = { id: entry.id, version: chosen.version, commit: chosen.commit, repository: entry.repository }
      const cacheFile = join(dirname(this.options.stateFile), 'plugins.readmes', createHash('sha256').update(`${source.url}\n${entry.repository}`).digest('hex').slice(0, 16), `${entry.id}@${chosen.commit}.md`)
      const cached = await readFile(cacheFile, 'utf8').catch(() => null)
      if (cached !== null) return { ...base, markdown: cached, from: 'cache' }
      let bytes = await loaded.readmeOf(entry.id, chosen.version)
      let from: PluginCatalogReadme['from'] = 'index'
      if (!bytes) {
        from = 'repository'
        const fetcher = this.options.fetcher ?? defaultFetcher
        for (const url of rawReadmeUrls(entry.repository, chosen.commit, chosen.path)) {
          bytes = await fetcher(url, { maxBytes: MAX_README_BYTES }).catch(() => null)
          if (bytes) break
        }
      }
      if (!bytes) return { ...base, markdown: null }
      const markdown = absoluteReadmeLinks(bytes.toString('utf8'), entry.repository, chosen.commit, chosen.path)
      await mkdir(dirname(cacheFile), { recursive: true })
      await writeFile(cacheFile, markdown).catch(() => undefined)
      return { ...base, markdown, from }
    } finally {
      await loaded.dispose()
    }
  }

  /** Lê o índice de uma fonte; a Comunidade padrão exige a chave da curadoria, quando fixada. */
  private openIndex(source: { name: string; url: string; builtin: boolean }, mode: IndexMode): Promise<LoadedIndex> {
    const pinnedKey = source.builtin && source.url === COMMUNITY_INDEX_URL ? COMMUNITY_INDEX_KEY : undefined
    const pinnedKeyPq = pinnedKey ? COMMUNITY_INDEX_KEY_PQ : undefined
    return loadIndex(source.url, {
      ...(this.options.fetcher && { fetcher: this.options.fetcher }),
      ...(this.options.conditionalFetcher && { conditionalFetcher: this.options.conditionalFetcher }),
      cacheDir: this.indexCacheDir(source.url),
      mode,
      name: source.name,
      allowLocal: this.allowLocal,
      ...(pinnedKey && { pinnedKey }),
      ...(pinnedKeyPq && { pinnedKeyPq })
    })
  }

  /** A cópia em disco do índice de uma fonte (userData/plugins.indexes/<hash da URL>). */
  private indexCacheDir(url: string): string {
    return join(dirname(this.options.stateFile), 'plugins.indexes', createHash('sha256').update(url).digest('hex').slice(0, 16))
  }

  private get allowLocal(): boolean {
    return this.options.allowLocalSources ?? process.env['VVPOST_PLUGIN_SOURCE_LOCAL'] === '1'
  }

  /** Lê a pasta escolhida e mostra o que seria instalado; nada é copiado ainda. */
  async previewInstall(sourceDir: string): Promise<PluginInstallPreview> {
    assertFeature('plugins')
    await this.clearStaging()
    const dir = resolve(sourceDir)
    return this.preview(dir, { kind: 'folder', location: dir })
  }

  /** Extrai um .zip/.tgz numa pasta temporária e mostra o que seria instalado. */
  async previewArchive(file: string, from?: PluginOrigin): Promise<PluginInstallPreview> {
    assertFeature('plugins')
    const path = resolve(file)
    // Um pacote baixado (o driver de banco sob demanda) guarda a URL de onde veio, não o arquivo temporário.
    const origin: PluginOrigin = from ?? { kind: 'archive', location: path }
    let root: string
    try {
      root = await this.extract(path)
    } catch (err) {
      return this.failedPreview(path, origin, (err as Error).message)
    }
    return this.preview(root, origin)
  }

  /**
   * Baixa a versão (padrão: a mais nova) de um plugin do registro, confere o SHA-256 do pacote
   * e mostra a prévia. Uma chave fixada pelo registro precisa ter assinado o plugin.
   */
  async previewRegistry(registryUrl: string, pluginId: string, version?: string): Promise<PluginInstallPreview> {
    assertFeature('plugins')
    const fetcher = this.options.fetcher ?? defaultFetcher
    let origin: PluginOrigin = { kind: 'registry', location: registryUrl, registry: registryUrl }
    try {
      const index = await fetchRegistryIndex(registryUrl, fetcher)
      const entry = index.plugins.find((p) => p.id === pluginId)
      if (!entry) throw new RegistryError(t('o registro {name} não tem o plugin {pluginId}', { name: index.name, pluginId }))
      const chosen = version ? entry.versions.find((v) => v.version === version) : latestVersion(entry)
      if (!chosen) throw new RegistryError(t('o registro não tem {pluginId}@{version}', { pluginId, version }))
      origin = { kind: 'registry', location: chosen.url, registry: registryUrl }
      const data = await fetcher(chosen.url, { maxBytes: MAX_INSTALL_BYTES })
      if (sha256Hex(data) !== chosen.sha256) throw new RegistryError(t('o pacote baixado não confere com o SHA-256 do registro ({url})', { url: chosen.url }))
      await this.clearStaging()
      await mkdir(this.stagingDir, { recursive: true })
      const file = join(this.stagingDir, `${randomUUID()}.pkg`)
      await writeFile(file, data)
      const root = await this.extract(file, false)
      return await this.preview(root, origin, {
        expect: { id: entry.id, version: chosen.version },
        ...(chosen.publicKey && { pinnedKey: pinWithPq(chosen.publicKey, `registro ${index.name}`) })
      })
    } catch (err) {
      return this.failedPreview(origin.location, origin, (err as Error).message)
    }
  }

  /** Copia a prévia para userData/plugins/<id> (substituindo uma versão anterior) e liga o plugin. */
  async install(previewId: string, options: { trustKey?: boolean } = {}): Promise<PluginCatalog> {
    assertFeature('plugins')
    const pending = this.pendingInstall
    if (!pending || pending.id !== previewId) throw new Error(t('Esta instalação não está mais disponível. Escolha o plugin de novo.'))
    this.pendingInstall = null
    // A pasta pode ter mudado desde a prévia: id, versão e assinatura precisam ser os que o usuário viu.
    const read = await readManifest(pending.sourceDir)
    if ('error' in read) throw new Error(read.error)
    if (read.manifest.id !== pending.pluginId || read.manifest.version !== pending.version) throw new Error(t('O manifesto mudou depois da prévia. Escolha o plugin de novo.'))
    const check = await verifyPluginDir(pending.sourceDir, read.manifest)
    const same = check.status === pending.record.status && (check.status !== 'valid' || (pending.record.status === 'valid' && check.publicKey === pending.record.publicKey))
    if (!same) throw new Error(t('Os arquivos do plugin mudaram depois da prévia. Escolha o plugin de novo.'))
    const refused = pluginPolicyDenial(pending.subject)
    if (refused) throw new Error(refused)
    const target = join(this.options.userDir, pending.pluginId)
    await this.stopWorker(pending.pluginId, t('o plugin {pluginId} foi reinstalado', { pluginId: pending.pluginId }))
    await mkdir(this.options.userDir, { recursive: true })
    await rm(target, { recursive: true, force: true })
    await cp(pending.sourceDir, target, {
      recursive: true,
      filter: (src) => {
        const rel = relative(pending.sourceDir, src)
        return !rel.split(sep).includes('.git') && rel !== INSTALL_RECORD
      }
    })
    const record: InstallRecord = { origin: pending.origin, signature: pending.record, installedAt: new Date().toISOString() }
    await writeFile(join(target, INSTALL_RECORD), `${JSON.stringify(record, null, 2)}\n`)
    const state = await this.readState()
    const disabled = state.disabled.filter((d) => d !== pending.pluginId)
    let trustedKeys = state.trustedKeys
    if (options.trustKey && pending.record.status === 'valid' && !trustedKeys.some((k) => k.publicKey === (pending.record as { publicKey: string }).publicKey)) {
      const pq = pending.record.publicKeyPq ? { publicKeyPq: pending.record.publicKeyPq } : {}
      trustedKeys = [...trustedKeys, { publicKey: pending.record.publicKey, fingerprint: pending.record.fingerprint, ...pq, name: read.manifest.author ?? read.manifest.name, addedAt: record.installedAt }]
    }
    await this.writeState({ ...state, disabled, trustedKeys })
    await this.clearStaging()
    notifyPlugin({
      action: pending.replaces ? 'update' : 'install', // i18n-ignore
      id: pending.pluginId,
      version: pending.version,
      originKind: pending.origin.kind,
      ...(pending.origin.source && { source: pending.origin.source }),
      ...(pending.origin.repository && { repository: pending.origin.repository }),
      ...(pending.origin.commit && { commit: pending.origin.commit }),
      ...(pending.artifactSha256 && { artifactSha256: pending.artifactSha256 }),
      ...(pending.replaces && { previousVersion: pending.replaces }),
      ...(pending.record.status === 'valid' && { signer: pending.record.fingerprint })
    })
    return this.catalog()
  }

  /** Apaga um plugin instalado pelo usuário. Os oficiais só podem ser desligados. */
  async remove(id: string): Promise<PluginCatalog> {
    const { plugins } = await this.catalog()
    const plugin = plugins.find((p) => p.id === id && p.source === 'user')
    if (!plugin) throw new Error(t('Nenhum plugin instalado com o id {id}.', { id }))
    await this.stopWorker(id, t('o plugin {id} foi removido', { id }))
    const record = await readRecord(plugin.dir)
    await rm(plugin.dir, { recursive: true, force: true })
    notifyPlugin({ action: 'remove', id, version: plugin.version, originKind: record?.origin.kind ?? 'folder', ...(record?.origin.source && { source: record.origin.source }) })
    return this.catalog()
  }

  /** Passa a confiar numa chave de assinatura (ou troca o nome dela). */
  async trustKey(publicKey: string, name: string): Promise<PluginCatalog> {
    const fingerprint = fingerprintOf(publicKey)
    if (Buffer.from(publicKey, 'base64').length !== 32) throw new Error(t('A chave precisa ser uma chave pública Ed25519 de 32 bytes em base64.'))
    const state = await this.readState()
    const others = state.trustedKeys.filter((k) => k.publicKey !== publicKey)
    await this.writeState({ ...state, trustedKeys: [...others, { publicKey, fingerprint, name: name.trim() || fingerprint, addedAt: new Date().toISOString() }] })
    return this.catalog()
  }

  async untrustKey(publicKey: string): Promise<PluginCatalog> {
    const state = await this.readState()
    await this.writeState({ ...state, trustedKeys: state.trustedKeys.filter((k) => k.publicKey !== publicKey) })
    return this.catalog()
  }

  /** Acrescenta um registro, depois de conferir que o índice dele é válido. */
  async addRegistry(url: string): Promise<PluginCatalog> {
    const normalized = checkRegistryUrl(url.trim()).toString()
    await fetchRegistryIndex(normalized, this.options.fetcher ?? defaultFetcher)
    const state = await this.readState()
    if (!state.registries.includes(normalized)) await this.writeState({ ...state, registries: [...state.registries, normalized] })
    return this.catalog()
  }

  async removeRegistry(url: string): Promise<PluginCatalog> {
    const state = await this.readState()
    await this.writeState({ ...state, registries: state.registries.filter((r) => r !== url) })
    return this.catalog()
  }

  /** O que cada registro configurado oferece, com as versões instaladas. */
  async browseRegistries(): Promise<PluginRegistryListing[]> {
    const [{ plugins }, state] = await Promise.all([this.catalog(), this.readState()])
    const fetcher = this.options.fetcher ?? defaultFetcher
    return Promise.all(
      state.registries.map(async (url): Promise<PluginRegistryListing> => {
        try {
          const index = await fetchRegistryIndex(url, fetcher)
          return {
            url,
            name: index.name,
            plugins: index.plugins.map((p) => {
              const latest = latestVersion(p)!
              const installed = plugins.find((i) => i.id === p.id)
              return {
                id: p.id,
                name: p.name,
                ...(p.description && { description: p.description }),
                ...(p.author && { author: p.author }),
                ...(p.homepage && { homepage: p.homepage }),
                latest: latest.version,
                versions: p.versions.map((v) => v.version),
                signed: !!latest.publicKey,
                ...(installed && { installed: installed.version }),
                ...(installed?.source === 'official' && { official: true })
              }
            })
          }
        } catch (err) {
          return { url, name: url, error: (err as Error).message, plugins: [] }
        }
      })
    )
  }

  private async extract(file: string, clear = true): Promise<string> {
    if (clear) await this.clearStaging()
    const dest = join(this.stagingDir, randomUUID())
    await mkdir(dest, { recursive: true })
    return extractArchive(file, dest, { maxFiles: MAX_INSTALL_FILES, maxBytes: MAX_INSTALL_BYTES })
  }

  private async clearStaging(): Promise<void> {
    this.pendingInstall = null
    await rm(this.stagingDir, { recursive: true, force: true })
  }

  private failedPreview(sourceDir: string, origin: PluginOrigin, problem: string): PluginInstallPreview {
    this.pendingInstall = null
    return { id: '', sourceDir, origin, signature: { status: 'unsigned' }, problems: [problem], canInstall: false, files: 0, sizeBytes: 0 }
  }

  private async preview(
    dir: string,
    origin: PluginOrigin,
    registry: { expect?: { id: string; version: string }; pinnedKey?: { publicKey: string; signer: string; publicKeyPq?: string }; problems?: string[] } = {}
  ): Promise<PluginInstallPreview> {
    const problems: string[] = [...(registry.problems ?? [])]
    const read = await readManifest(dir)
    if ('error' in read) return this.failedPreview(dir, origin, read.error)
    const { manifest } = read
    if (registry.expect && (registry.expect.id !== manifest.id || registry.expect.version !== manifest.version)) {
      problems.push(t('o pacote é {id}@{version}, mas o registro anuncia {id3}@{version4}', { id: manifest.id, version: manifest.version, id3: registry.expect.id, version4: registry.expect.version }))
    }
    const [{ plugins }, state] = await Promise.all([this.catalog(), this.readState()])
    const engines = manifest.engines?.vvpost
    if (engines && this.options.appVersion && !satisfiesVersion(this.options.appVersion.replace(/-.*$/, ''), engines)) {
      problems.push(t('o plugin pede o VVPost {range}, e este é o {version}', { range: engines, version: this.options.appVersion }))
    }
    const official = plugins.find((p) => p.id === manifest.id && p.source === 'official')
    if (official) problems.push(t('o id {id} é de um plugin oficial', { id: manifest.id }))
    const userRoot = resolve(this.options.userDir)
    if (dir === userRoot || dir.startsWith(userRoot + sep)) problems.push(t('a pasta já está dentro da pasta de plugins instalados'))
    const size = await measure(dir)
    if (size.tooLarge) problems.push(t('o plugin passa de {MAX_INSTALL_FILES} arquivos ou {x2} MB', { MAX_INSTALL_FILES, x2: MAX_INSTALL_BYTES / 1024 / 1024 }))

    let check: Awaited<ReturnType<typeof verifyPluginDir>>
    try {
      check = await verifyPluginDir(dir, manifest)
    } catch (err) {
      check = { status: 'invalid', reason: (err as Error).message }
    }
    const signature = describeSignature(check, state.trustedKeys, registry.pinnedKey)
    const subject: PluginPolicySubject = {
      id: manifest.id,
      ...(check.status === 'valid' && { publicKey: check.publicKey }),
      ...(origin.registry && { origin: { ...(origin.source && { name: origin.source }), url: origin.registry } }),
      network: manifest.permissions?.network ?? [],
      connectorCredentials: manifest.permissions?.connectorCredentials === true
    }
    const policyDenial = pluginPolicyDenial(subject)
    if (policyDenial) problems.push(policyDenial)
    if (check.status === 'invalid') problems.push(t('assinatura inválida: {reason}', { reason: check.reason }))
    if (registry.pinnedKey && signature.status !== 'trusted' && check.status !== 'invalid') {
      const pin = registry.pinnedKey
      problems.push(
        check.status === 'unsigned'
          ? t('o {signer} exige a assinatura do plugin, e o pacote não está assinado', { signer: pin.signer })
          : check.publicKey !== pin.publicKey
            ? t('o pacote foi assinado por {fingerprint}, não pela chave que o {signer} fixa ({x3})', { fingerprint: signature.fingerprint, signer: pin.signer, x3: fingerprintOf(pin.publicKey) })
            : t('o {signer} exige a assinatura pós-quântica (ML-DSA-65) da chave {x2}, e o pacote não a traz', { signer: pin.signer, x2: pqFingerprintOf(pin.publicKeyPq!) })
      )
    }
    // Atualização: quem assinou a versão instalada precisa assinar a nova.
    const installed = plugins.find((p) => p.id === manifest.id && p.source === 'user')
    const previous = installed ? await readRecord(installed.dir) : null
    // E só a mesma fonte atualiza: um índice público não troca um plugin privado de mesmo id.
    const previousSource = previous?.origin.kind === 'catalog' || previous?.origin.kind === 'registry' ? previous.origin.registry : undefined
    if (previousSource && origin.registry && previousSource !== origin.registry) {
      problems.push(t('a versão instalada ({version}) veio de {previous}, não desta fonte. Remova o plugin antes, se a troca for esperada', { version: installed!.version, previous: previous?.origin.source ?? previousSource }))
    }
    if (previous?.signature.status === 'valid' && check.status === 'valid' && check.publicKey === previous.signature.publicKey && previous.signature.publicKeyPq && check.publicKeyPq !== previous.signature.publicKeyPq) {
      // A versão instalada trazia a assinatura pós-quântica: a nova não pode vir sem ela (nem com outra chave).
      problems.push(t('a versão instalada ({version}) trazia a assinatura pós-quântica {previous}; esta não a traz. Remova o plugin antes, se a troca for esperada', { version: installed!.version, previous: previous.signature.fingerprintPq ?? pqFingerprintOf(previous.signature.publicKeyPq) }))
    }
    if (previous?.signature.status === 'valid' && (check.status !== 'valid' || check.publicKey !== previous.signature.publicKey)) {
      problems.push(
        check.status === 'valid'
          ? t('a versão instalada ({version}) foi assinada por {previous}; esta é de outra chave ({fingerprint}). Remova o plugin antes, se a troca for esperada', { version: installed!.version, previous: previous.signature.fingerprint, fingerprint: check.fingerprint })
          : t('a versão instalada ({version}) foi assinada por {previous}; esta não tem essa assinatura. Remova o plugin antes, se a troca for esperada', { version: installed!.version, previous: previous.signature.fingerprint })
      )
    }

    // Contribuições que já vêm de outro plugin ligado: o plugin instala, mas fica com erro de conflito.
    const taken = new Map<string, string>()
    for (const p of plugins) {
      if (p.id === manifest.id || !p.enabled || p.error) continue
      for (const c of p.contributions) taken.set(`${c.kind}:${c.name}`, p.name)
    }
    const conflicts = toContributions(manifest)
      .filter((c) => taken.has(`${c.kind}:${c.name}`))
      .map((c) => t('{x1} {name} já vem de {x3}', { x1: c.kind === 'node' ? t('o nó') : t('o adapter'), name: c.name, x3: taken.get(`${c.kind}:${c.name}`) }))
    const id = randomUUID()
    const canInstall = problems.length === 0
    this.pendingInstall = canInstall
      ? {
          id,
          sourceDir: dir,
          pluginId: manifest.id,
          version: manifest.version,
          origin,
          record:
            check.status === 'valid'
              ? { status: 'valid', publicKey: check.publicKey, fingerprint: check.fingerprint, ...(check.publicKeyPq && { publicKeyPq: check.publicKeyPq, fingerprintPq: check.fingerprintPq! }) }
              : { status: 'unsigned' },
          subject,
          ...(installed && { replaces: installed.version })
        }
      : null
    return {
      id,
      sourceDir: dir,
      origin,
      signature,
      plugin: {
        id: manifest.id,
        name: manifest.name,
        version: manifest.version,
        ...(manifest.description && { description: manifest.description }),
        ...(manifest.author && { author: manifest.author }),
        ...(manifest.homepage && { homepage: manifest.homepage }),
        contributions: toContributions(manifest),
        ...(manifest.contributes.exporters?.length && {
          exporters: manifest.contributes.exporters.map((e) => ({ id: e.id, title: e.title, ...(e.description && { description: e.description }) }))
        }),
        ...(manifest.contributes.kits && { kitTarget: manifest.contributes.kits.plugin }),
        ...(manifest.contributes.publishers?.length && { publishers: publisherInfo(manifest) }),
        ...graphInfo(manifest),
        permissions: toPermissions(manifest)
      },
      ...(installed && { replaces: installed.version }),
      conflicts,
      problems,
      canInstall,
      files: size.files,
      sizeBytes: size.bytes
    }
  }

  /** Lê as pastas uma vez e devolve o que o Context Engine precisa para rodar nós de plugin. */
  async runner(): Promise<FlowPluginRunner> {
    const { catalog, available } = await this.scan()
    return {
      find: (kind, name) => {
        const found = available.get(`${kind}:${name}`)
        if (found) return found
        const denied = this.denied.get(`${kind}:${name}`)
        if (denied) return { denied }
        const owner = catalog.plugins.find((p) => p.contributions.some((c) => c.kind === kind && c.name === name))
        const what = kind === 'node' ? t('o tipo de nó {name}', { name }) : `o adapter ${name}`
        if (!owner) return t('{what} não vem de nenhum plugin instalado (Extensões e Plugins)', { what })
        if (!owner.enabled) return t('{what} é do plugin {name}, que está desligado em Extensões e Plugins', { what, name: owner.name })
        return t('{what} é do plugin {name}, que está com erro: {error}', { what, name: owner.name, error: owner.error ?? t('conflito com outro plugin') })
      },
      invoke: (pluginId, invocation) => {
        const worker = this.workers.get(pluginId)
        if (!worker) {
          return Promise.resolve({ ok: false, code: 'PLUGIN_UNAVAILABLE' as const, message: t('o plugin {pluginId} não está disponível', { pluginId }), logs: '', durationMs: 0 })
        }
        return worker.invoke(invocation)
      }
    }
  }

  /**
   * Extratores de fatos do backend dos plugins ligados (contributes.extractors). Os padrões rodam no VVPost; o extrator
   * com código roda no processo do plugin, sem rede pelo host: recebe os arquivos (o host lê) e devolve os objetos.
   */
  async extractors(): Promise<PluginExtractorEntry[]> {
    await this.scan()
    return this.extractorSources.map((e) =>
      e.extractor.patterns?.length
        ? e
        : {
            ...e,
            invoke: async (files, signal, config) => {
              const worker = this.workers.get(e.pluginId)
              if (!worker) throw new Error(t('o plugin {pluginName} não está disponível', { pluginName: e.pluginName }))
              const outcome = await worker.invoke({
                kind: 'extractor',
                name: e.extractor.id,
                context: { config: config ?? {}, nodes: {}, node: { id: e.extractor.id, name: e.extractor.title ?? e.extractor.id }, timeoutMs: EXPORT_TIMEOUT_MS, files },
                ...(signal && { signal }),
                onHttp: async () => ({ ok: false, error: { code: 'POLICY_DENIED', message: t('um extrator não faz requisições pelo host') } })
              })
              if (!outcome.ok) throw new Error(`o extrator ${e.extractor.id} (${e.pluginName}) falhou: ${outcome.message}`)
              return outcome.value
            }
          }
    )
  }

  /**
   * Exportadores da documentação dos plugins ligados (contributes.exporters). O exportador roda
   * no processo do plugin, com as mesmas permissões dos nós: recebe o pacote sem segredos e
   * devolve os arquivos; quem grava é o host (docs/export/folder.ts). Sem ctx.http.
   */
  async exporters(): Promise<PluginExporterEntry[]> {
    await this.scan()
    return this.exporterSources.map((e) => ({
      ...e,
      invoke: async (input, signal) => {
        const worker = this.workers.get(e.pluginId)
        if (!worker) throw new Error(t('o plugin {pluginName} não está disponível', { pluginName: e.pluginName }))
        const outcome = await worker.invoke({
          kind: 'exporter',
          name: e.id,
          context: { config: {}, nodes: {}, node: { id: e.id, name: e.title }, timeoutMs: EXPORT_TIMEOUT_MS, ...input },
          ...(signal && { signal }),
          onHttp: async () => ({ ok: false, error: { code: 'POLICY_DENIED', message: t('um exportador não faz requisições pelo host') } })
        })
        if (!outcome.ok) throw new Error(`o exportador ${e.id} (${e.pluginName}) falhou: ${outcome.message}`)
        return outcome.value
      }
    }))
  }

  /**
   * Publicadores remotos dos plugins ligados (contributes.publishers). Rodam no processo do plugin
   * como os exportadores; as requisições de ctx.http vão ao onHttp de quem chama, que confere o host
   * e põe a credencial (docs/publish/plugin.ts).
   */
  async publishers(): Promise<PluginPublisherEntry[]> {
    await this.scan()
    return this.publisherSources.map((p) => ({
      ...p,
      invoke: async (op, input, onHttp, signal) => {
        const worker = this.workers.get(p.pluginId)
        if (!worker) throw new Error(t('o plugin {pluginName} não está disponível', { pluginName: p.pluginName }))
        const outcome = await worker.invoke({
          kind: 'publisher',
          name: p.id,
          context: { config: {}, nodes: {}, node: { id: p.id, name: p.title }, timeoutMs: PUBLISHER_TIMEOUT_MS[op], op, ...input },
          ...(signal && { signal }),
          onHttp
        })
        if (!outcome.ok) throw new Error(`o publicador ${p.id} (${p.pluginName}) falhou: ${outcome.message}`)
        return outcome.value
      }
    }))
  }

  /** As páginas dos plugins ligados (contributes.pages), na ordem dos plugins. */
  async pages(): Promise<PluginPageEntry[]> {
    await this.scan()
    return this.pageSources.map(({ dir: _dir, file: _file, ...page }) => page)
  }

  /**
   * O HTML de uma página, lido de dentro da pasta do plugin (o caminho real não sai dela) e com teto de tamanho. Quem
   * mostra põe a CSP e a ponte (window.vvpost) por cima; o texto do plugin não muda aqui.
   */
  async pageDocument(pluginId: string, pageId: string): Promise<{ page: PluginPageEntry; html: string }> {
    await this.scan()
    const source = this.pageSources.find((p) => p.pluginId === pluginId && p.id === pageId)
    if (!source) throw new Error(t('a página {pageId} do plugin {pluginId} não está disponível (Extensões e Plugins)', { pageId, pluginId }))
    const root = await realpath(source.dir)
    const file = await realpath(resolve(source.dir, source.file)).catch(() => null)
    if (!file || (file !== root && !file.startsWith(root + sep))) throw new Error(t('o arquivo da página {pageId} não está na pasta do plugin', { pageId }))
    const info = await stat(file)
    if (info.size > MAX_PAGE_BYTES) throw new Error(t('o HTML da página {pageId} passa de 2 MB', { pageId }))
    const { dir: _dir, file: _file, ...page } = source
    return { page, html: await readFile(file, 'utf8') }
  }

  /**
   * O Compose de uma página que declara containers, lido de dentro da pasta do plugin (o caminho real não sai dela) e
   * com teto de 256 KB. Quem sobe confere o arquivo contra o manifesto (src/main/containers/compose.ts).
   */
  async pageCompose(pluginId: string, pageId: string): Promise<{ page: PluginPageEntry; compose: string }> {
    await this.scan()
    const source = this.pageSources.find((p) => p.pluginId === pluginId && p.id === pageId)
    if (!source) throw new Error(t('a página {pageId} do plugin {pluginId} não está disponível (Extensões e Plugins)', { pageId, pluginId }))
    if (!source.containers) throw new Error(t('a página {pageId} não declara containers no manifesto', { pageId }))
    const root = await realpath(source.dir)
    const file = await realpath(resolve(source.dir, source.containers.compose)).catch(() => null)
    if (!file || !file.startsWith(root + sep)) throw new Error(t('o Compose da página {pageId} não está na pasta do plugin', { pageId }))
    if ((await stat(file)).size > MAX_COMPOSE_BYTES) throw new Error(t('o Compose da página {pageId} passa de 256 KB', { pageId }))
    const { dir: _dir, file: _file, ...page } = source
    return { page, compose: await readFile(file, 'utf8') }
  }

  /**
   * O que os plugins ligados contribuem nos pontos de extensão de target, por ponto. Só os pontos que target declara
   * (contributes.extensionPoints); o que outro plugin manda para um ponto que não existe fica de fora.
   */
  async extensionsFor(target: string): Promise<Record<string, { pluginId: string; value: unknown }[]>> {
    const catalog = await this.catalog()
    const points = new Set((catalog.plugins.find((p) => p.id === target && p.enabled && !p.error)?.extensionPoints ?? []).map((p) => p.id))
    const out: Record<string, { pluginId: string; value: unknown }[]> = {}
    for (const e of this.extendSources) {
      if (e.target !== target || !points.has(e.point)) continue
      ;(out[e.point] ??= []).push({ pluginId: e.pluginId, value: structuredClone(e.value) })
    }
    return out
  }

  /**
   * As pastas de kits que os plugins ligados trazem para a imagem do plugin target (contributes.kits), com o caminho real
   * dentro da pasta de cada plugin; a que sai dela fica de fora.
   */
  async kitsFor(target: string): Promise<{ pluginId: string; pluginName: string; root: string; config?: PluginKitConfig }[]> {
    const catalog = await this.catalog()
    const saved = await readAllSettings(this.settingsFile)
    const out: { pluginId: string; pluginName: string; root: string; config?: PluginKitConfig }[] = []
    for (const k of this.kitSources.filter((s) => s.target === target)) {
      const root = await realpath(k.dir)
      const folder = await realpath(resolve(k.dir, k.folder)).catch(() => null)
      if (!folder || (folder !== root && !folder.startsWith(root + sep))) continue
      // As configurações do plugin vão ao contêiner da imagem dos kits: file e folder só leitura, e a variável de cada uma.
      const fields = catalog.plugins.find((p) => p.id === k.pluginId)?.settings ?? []
      const values = effectiveSettings(fields, saved[k.pluginId])
      const config: PluginKitConfig = { mounts: [], env: {} }
      for (const f of fields) {
        const v = values[f.id]
        if (v === undefined) continue
        if (f.type === 'file' || f.type === 'folder') {
          config.mounts.push({ host: String(v), container: settingMountPath(k.pluginId, f.id) })
          config.env[settingEnvName(k.pluginId, f.id)] = settingMountPath(k.pluginId, f.id)
        } else config.env[settingEnvName(k.pluginId, f.id)] = String(v)
      }
      out.push({ pluginId: k.pluginId, pluginName: k.pluginName, root: folder, ...((config.mounts.length || Object.keys(config.env).length) && { config }) })
    }
    return out
  }

  private async securityRoot(dir: string) {
    const { projectLayout, projectGitFolder } = await import('../projects')
    const { current, root } = projectLayout(dir)
    return current ? projectGitFolder(root, current) ?? join(root, current.folder) : dir
  }

  async securitySnapshot(dir: string): Promise<unknown> {
    await this.scan()
    if (!this.pageSources.some(p => p.pluginId === 'vvpost-security' && p.id === 'security')) return null
    const code = await this.securityRoot(dir)
    const state = localPluginState(this.options.userDir, 'vvpost-security', code).read().data as { snapshot?: unknown } | null
    return state?.snapshot ? freshSecurity(state.snapshot as Parameters<typeof freshSecurity>[0]) : null
  }

  async securityPortfolio(dir:string) {
    const { projectLayout } = await import('../projects')
    const {root,projects}=projectLayout(dir)
    const fs=await import('node:fs')
    const path=await import('node:path')
    const entries=projects.length?projects.filter(p=>!p.reference).map(p=>({name:p.name,dir:join(root,p.folder)})):[{name:path.basename(dir),dir}]
    const out=[]
    for(const p of entries){
      const code=await this.securityRoot(p.dir)
      if(!fs.existsSync(code))continue
      const rel=path.relative(fs.realpathSync(root),fs.realpathSync(code))
      if(rel.startsWith('..')||path.isAbsolute(rel))continue
      const state=localPluginState(this.options.userDir,'vvpost-security',code).read().data as {snapshot?:Parameters<typeof freshSecurity>[0]}|null
      const r=state?.snapshot?freshSecurity(state.snapshot):null
      out.push({name:p.name,status:r?.gate?.status??'missing',high:r?.findings?.filter(x=>x.review!=='dismissed'&&['high','critical','unknown'].includes(x.severity)).length,coverage:r?.coverage?.tested,total:r?.coverage?.total})
    }
    return out
  }

  /**
   * As pastas de design de documentação dos plugins ligados (contributes.docFiles), por id do plugin, com o caminho
   * real dentro da pasta de cada plugin; a que sai dela ou não existe fica de fora. O design cita plugin:<id>/<caminho>.
   */
  async docFolders(): Promise<Record<string, string>> {
    await this.catalog()
    const out: Record<string, string> = {}
    for (const d of this.docFileSources) {
      const root = await realpath(d.dir).catch(() => null)
      const folder = root && (await realpath(resolve(d.dir, d.folder)).catch(() => null))
      if (!root || !folder || (folder !== root && !folder.startsWith(root + sep))) continue
      out[d.pluginId] = folder
    }
    return out
  }

  /**
   * Os tipos de documento dos plugins ligados (contributes.docTypes): `type: <id>` numa página herda a base do tipo.
   * Só os de plugin com a pasta de documentação válida (docFolders).
   */
  async docTypes(): Promise<import('../docs/doc-types').PluginDocType[]> {
    const folders = await this.docFolders()
    return this.docTypeSources.filter((d) => folders[d.pluginId]).map((d) => structuredClone(d))
  }

  /** Os renderers de figura dos plugins ligados (contributes.renderers), como `<id do plugin>/<id>`, com a versão do plugin. */
  async renderers(): Promise<{ name: string; pluginId: string; id: string; title: string; version: string }[]> {
    await this.scan()
    return this.rendererSources.map((r) => ({ name: `${r.pluginId}/${r.id}`, pluginId: r.pluginId, id: r.id, title: r.title, version: r.version }))
  }

  /**
   * Roda renderers[id].render(ctx) no processo do plugin, com ctx.params (os atributos da figura e os campos do
   * documento) e ctx.tools.run com a pasta do workspace só leitura. Sem rede: ctx.http é recusado.
   */
  async invokeRenderer(name: string, params: { attrs: Record<string, string>; fields: Record<string, string> }, workspaceDir: string, signal?: AbortSignal): Promise<unknown> {
    await this.scan()
    const entry = this.rendererSources.find((r) => `${r.pluginId}/${r.id}` === name)
    const worker = entry && this.workers.get(entry.pluginId)
    if (!entry || !worker) throw Object.assign(new Error(t('o renderer {name} não está disponível (Extensões e Plugins)', { name })), { code: 'PLUGIN_UNAVAILABLE' })
    const outcome = await worker.invoke({
      kind: 'renderer',
      name: entry.id,
      context: { config: {}, nodes: {}, node: { id: name, name: entry.title }, timeoutMs: entry.timeoutMs ?? RENDERER_TIMEOUT_MS, params },
      ...(signal && { signal }),
      onHttp: async () => ({ ok: false as const, error: { code: 'POLICY_DENIED', message: t('um renderer não fala com a rede') } }),
      ...this.toolHandler(entry.pluginId, workspaceDir)
    })
    if (!outcome.ok) throw Object.assign(new Error(outcome.message), { code: outcome.code })
    return outcome.value
  }

  /** As configurações de um plugin (contributes.settings): os campos, o que está valendo e as obrigatórias sem valor. */
  async settingsOf(id: string): Promise<{ fields: NonNullable<PluginInfo['settings']>; values: SettingValues; missing: string[] }> {
    const plugin = (await this.catalog()).plugins.find((p) => p.id === id)
    if (!plugin) throw new Error(t('o plugin {id} não está instalado', { id }))
    const fields = plugin.settings ?? []
    const values = effectiveSettings(fields, (await readAllSettings(this.settingsFile))[id])
    return { fields, values, missing: missingSettingIds(fields, values) }
  }

  /** Muda as configurações de um plugin; null tira o valor (volta ao default). */
  async setSettings(id: string, change: Record<string, SettingValue | null>): Promise<{ fields: NonNullable<PluginInfo['settings']>; values: SettingValues; missing: string[] }> {
    const plugin = (await this.catalog()).plugins.find((p) => p.id === id)
    if (!plugin) throw new Error(t('o plugin {id} não está instalado', { id }))
    const all = await readAllSettings(this.settingsFile)
    all[id] = await applySettings(plugin.settings ?? [], all[id], change)
    await writeAllSettings(this.settingsFile, all)
    return this.settingsOf(id)
  }

  private get settingsFile(): string {
    return join(dirname(this.options.stateFile), 'plugins.settings.json')
  }

  /**
   * vvpost.call de uma página: roda pages[id].call(ctx) no processo do plugin com ctx.method e ctx.params. As
   * requisições de ctx.http vão a onHttp, que quem chama prende ao conector da página.
   */
  async invokePage(
    pluginId: string,
    pageId: string,
    input: { method: string; params?: unknown },
    onHttp: (request: PluginHttpRequest, signal: AbortSignal) => Promise<PluginHttpResult>,
    signal?: AbortSignal,
    workspaceDir?: string
  ): Promise<unknown> {
    await this.scan()
    const page = this.pageSources.find((p) => p.pluginId === pluginId && p.id === pageId)
    const worker = this.workers.get(pluginId)
    if (!page || !worker) throw new Error(t('a página {pageId} do plugin {pluginId} não está disponível (Extensões e Plugins)', { pageId, pluginId }))
    if (input.method === 'local.read' || input.method === 'local.save') {
      if (!workspaceDir) throw new Error('NO_WORKSPACE')
      const state = localPluginState(this.options.userDir, pluginId, workspaceDir)
      if (input.method === 'local.read') return state.read()
      const params = input.params as { revision?: string; data?: unknown } | null
      if (!params?.revision || params.data === undefined) throw new Error('INVALID_STATE')
      return state.save(params.revision, params.data)
    }
    const outcome = await worker.invoke({
      kind: 'page',
      name: pageId,
      context: {
        config: {},
        nodes: {},
        node: { id: pageId, name: page.title },
        timeoutMs: pluginId === 'vvpost-security' && pageId === 'security' &&
          (input.method === 'refresh' || (input.method === 'change' && (input.params as { op?: { type?: string } })?.op?.type === 'scan'))
          ? 360_000 : PAGE_TIMEOUT_MS,
        method: input.method,
        ...(input.params !== undefined && { params: input.params }),
        ...(page.connector && { connector: page.connector })
      },
      ...(signal && { signal }),
      onHttp,
      ...this.toolHandler(pluginId, workspaceDir)
    })
    if (!outcome.ok) throw Object.assign(new Error(outcome.message), { code: outcome.code })
    return outcome.value
  }

  /** Os comandos dos plugins ligados (contributes.commands), na ordem dos plugins. Só lê os manifestos: nenhum processo sobe. */
  async commands(): Promise<PluginCommandEntry[]> {
    await this.scan()
    return this.commandSources.map((c) => ({ ...c, command: structuredClone(c.command) }))
  }

  /**
   * Roda commands[name].run(ctx) no processo do plugin, com ctx.args já conferidos por quem chama (a CLI ou o MCP). As
   * requisições de ctx.http vão a onHttp, que quem chama prende ao conector do manifesto.
   */
  async invokeCommand(
    pluginId: string,
    name: string,
    args: Record<string, unknown>,
    onHttp: (request: PluginHttpRequest, signal: AbortSignal) => Promise<PluginHttpResult>,
    signal?: AbortSignal,
    origin?: 'central',
    workspaceDir?: string
  ): Promise<unknown> {
    await this.scan()
    if (workspaceDir && pluginId === 'vvpost-security') workspaceDir = await this.securityRoot(workspaceDir)
    const entry = this.commandSources.find((c) => c.pluginId === pluginId && c.command.name === name)
    const worker = this.workers.get(pluginId)
    if (!entry || !worker) throw Object.assign(new Error(t('o comando {name} do plugin {pluginId} não está disponível (Extensões e Plugins)', { name, pluginId })), { code: 'PLUGIN_UNAVAILABLE' })
    const outcome = await worker.invoke({
      kind: 'command',
      name,
      context: {
        config: {},
        nodes: {},
        node: { id: `${entry.namespace} ${name}`, name: entry.command.title ?? name },
        timeoutMs: pluginId === 'vvpost-security' && ['osv', 'gitleaks', 'trivy'].includes(name) ? 360_000 : COMMAND_TIMEOUT_MS,
        ...(workspaceDir && { localState: localPluginState(this.options.userDir, pluginId, workspaceDir).read().data }),
        args,
        ...(entry.connector && { connector: entry.connector }),
        ...(origin && { origin })
      },
      ...(signal && { signal }),
      onHttp,
      ...this.toolHandler(pluginId, workspaceDir)
    })
    if (!outcome.ok) throw Object.assign(new Error(outcome.message), { code: outcome.code })
    return outcome.value
  }

  /**
   * O onTool de uma chamada: roda a ferramenta declarada pelo plugin, com a pasta do workspace só leitura. Plugin sem
   * contributes.tools não ganha onTool (o host recusa com POLICY_DENIED).
   */
  private toolHandler(pluginId: string, workspaceDir?: string): { onTool?: (request: PluginToolRequest, signal: AbortSignal) => Promise<PluginToolResult> } {
    const source = this.toolSources.get(pluginId)
    if (!source) return {}
    return {
      onTool: async (request, signal) => {
        const tool = source.tools.find((x) => x.id === request.tool)
        if (!tool) return { ok: false, error: { code: 'TOOL_UNAVAILABLE', message: t('o plugin não declara a ferramenta {tool} (contributes.tools)', { tool: request.tool }) } }
        this.toolRunnerInstance ??= this.options.toolRunner ?? new PluginToolRunner()
        return this.toolRunnerInstance.run({ pluginId, pluginDir: source.dir, tool, request, ...(workspaceDir && { workspaceDir }), signal })
      }
    }
  }

  async shutdown(): Promise<void> {
    await Promise.allSettled([...this.workers.values()].map((w) => w.terminate(t('o app está fechando'))))
    this.workers.clear()
  }

  private async stopWorker(id: string, reason: string): Promise<void> {
    const worker = this.workers.get(id)
    this.workers.delete(id)
    await worker?.terminate(reason)
  }

  private async readState(): Promise<PluginState> {
    let raw: Record<string, unknown>
    try {
      raw = JSON.parse(await readFile(this.options.stateFile, 'utf8')) as Record<string, unknown>
    } catch {
      return { disabled: [], trustedKeys: [], registries: [], sources: [], disabledSources: [] }
    }
    const strings = (v: unknown) => (Array.isArray(v) ? v.filter((d): d is string => typeof d === 'string') : [])
    const keys = Array.isArray(raw['trustedKeys'])
      ? (raw['trustedKeys'] as Partial<TrustedPluginKey>[]).filter(
          (k): k is TrustedPluginKey => !!k && typeof k.publicKey === 'string' && Buffer.from(k.publicKey, 'base64').length === 32
        )
      : []
    return {
      disabled: strings(raw['disabled']),
      trustedKeys: keys.map((k) => ({
        publicKey: k.publicKey,
        fingerprint: fingerprintOf(k.publicKey),
        ...(typeof k.publicKeyPq === 'string' && Buffer.from(k.publicKeyPq, 'base64').length === PQ_PUBLIC_KEY_BYTES && { publicKeyPq: k.publicKeyPq }),
        name: typeof k.name === 'string' ? k.name : '',
        addedAt: typeof k.addedAt === 'string' ? k.addedAt : ''
      })),
      registries: strings(raw['registries']),
      sources: Array.isArray(raw['sources'])
        ? (raw['sources'] as Partial<{ name: string; url: string }>[]).filter((x): x is { name: string; url: string } => !!x && typeof x.name === 'string' && typeof x.url === 'string').map((x) => ({ name: x.name, url: x.url }))
        : [],
      disabledSources: strings(raw['disabledSources'])
    }
  }

  private async writeState(state: PluginState): Promise<void> {
    const out: Record<string, unknown> = { disabled: [...new Set(state.disabled)].sort() }
    if (state.trustedKeys.length) out['trustedKeys'] = state.trustedKeys
    if (state.registries.length) out['registries'] = state.registries
    if (state.sources.length) out['sources'] = state.sources
    if (state.disabledSources.length) out['disabledSources'] = [...new Set(state.disabledSources)].sort()
    await mkdir(resolve(this.options.stateFile, '..'), { recursive: true })
    await writeFile(this.options.stateFile, `${JSON.stringify(out, null, 2)}\n`)
  }

  /**
   * Oficiais primeiro, depois os do usuário em ordem alfabética. Um id repetido fica
   * com o primeiro; entre plugins ligados, um tipo de nó ou protocolo que já tem dono
   * deixa o plugin seguinte com erro de conflito (ele não roda até o conflito sumir).
   */
  private async scan(): Promise<{ catalog: PluginCatalog; available: Map<string, ResolvedContribution> }> {
    const [official, user, state] = await Promise.all([
      scanDir(this.options.officialDir, 'official'),
      scanDir(this.options.userDir, 'user'),
      this.readState()
    ])
    const disabled = new Set(state.disabled)
    const catalog: PluginCatalog = {
      plugins: [],
      issues: [],
      userDir: this.options.userDir,
      sandbox: { kernelNetwork: await netnsAvailable() },
      trustedKeys: state.trustedKeys,
      registries: state.registries,
      sources: catalogSources(state)
    }
    const available = new Map<string, ResolvedContribution>()
    this.denied.clear()
    const ids = new Map<string, string>()
    const iconPrefixes = new Map<string, string>()
    const diagramSources: typeof this.diagramSources = []
    const exporterSources: typeof this.exporterSources = []
    const exporterIds = new Map<string, string>()
    const publisherSources: typeof this.publisherSources = []
    const pageSources: typeof this.pageSources = []
    const kitSources: typeof this.kitSources = []
    const docFileSources: typeof this.docFileSources = []
    const docTypeSources: typeof this.docTypeSources = []
    const rendererSources: typeof this.rendererSources = []
    const extendSources: typeof this.extendSources = []
    const extractorSources: typeof this.extractorSources = []
    const commandSources: PluginCommandEntry[] = []
    const toolSources = new Map<string, { dir: string; tools: PluginToolDecl[] }>()
    const namespaces = new Map<string, string>()
    for (const s of [...official, ...user]) {
      if (!s.manifest) {
        catalog.issues.push({ dir: s.dir, message: s.error ?? t('manifesto inválido') })
        continue
      }
      const { manifest } = s
      const first = ids.get(manifest.id)
      if (first) {
        catalog.issues.push({ dir: s.dir, message: t('id {id} já usado por {first}; ignorado', { id: manifest.id, first }) })
        continue
      }
      ids.set(manifest.id, s.dir)
      const contributions = toContributions(manifest)
      const enabled = !disabled.has(manifest.id)
      let error: string | undefined
      // A organização desligou o recurso (plugins, protocolos ou scripts): o plugin não roda, mesmo ligado aqui.
      const record = s.source === 'user' ? await readRecord(s.dir) : null
      const denied =
        (s.source === 'user' ? featureDenial('plugins') : null) ??
        contributions.map((c) => pluginContributionDenial(c.kind, c.name, s.source, !!c.database)).find((d) => d !== null) ??
        (s.source === 'user' && pluginPolicy() ? installedPolicyDenial(manifest, record) : null)
      if (enabled && denied) {
        error = denied
        for (const c of contributions) this.denied.set(`${c.kind}:${c.name}`, denied)
      } else if (enabled) {
        const clash = contributions.find((c) => available.has(`${c.kind}:${c.name}`))
        if (clash) {
          error = t('conflito: {x1} {name} já vem de {pluginName}', { x1: clash.kind === 'node' ? t('o nó') : t('o adapter'), name: clash.name, pluginName: available.get(`${clash.kind}:${clash.name}`)!.pluginName })
        }
        const iconClash = (manifest.contributes.diagrams?.iconPacks ?? []).find((p) => iconPrefixes.has(p.prefix))
        if (!error && iconClash) error = t('conflito: os ícones {prefix}: já vêm de {x2}', { prefix: iconClash.prefix, x2: iconPrefixes.get(iconClash.prefix) })
        // Exportadores e publicadores dividem os ids: os dois são o provider de um destino.
        const exporters = [...(manifest.contributes.exporters ?? []), ...(manifest.contributes.publishers ?? [])]
        const own = new Set<string>()
        const exporterClash = exporters.find((e) => {
          const repeated = own.has(e.id)
          own.add(e.id)
          return repeated || exporterIds.has(e.id) || BUILTIN_EXPORTERS.has(e.id)
        })
        if (!error && exporters.length > MAX_EXPORTERS) error = t('o plugin declara mais de {MAX_EXPORTERS} exportadores e publicadores', { MAX_EXPORTERS })
        const pageIds = (manifest.contributes.pages ?? []).map((p) => p.id)
        if (!error && pageIds.length > MAX_PAGES) error = t('o plugin declara mais de {MAX_PAGES} páginas', { MAX_PAGES })
        const namespace = manifest.contributes.commands?.namespace
        if (!error && namespace && namespaces.has(namespace)) error = t('conflito: os comandos vvpost {namespace} já vêm de {x2}', { namespace, x2: namespaces.get(namespace) })
        if (!error && exporterClash) error = t('conflito: o exportador ou publicador {id} já vem de {x2}', { id: exporterClash.id, x2: exporterIds.get(exporterClash.id) ?? (BUILTIN_EXPORTERS.has(exporterClash.id) ? 'VVPost' : manifest.name) })
      }
      const network = manifest.permissions?.network ?? []
      let worker = this.workers.get(manifest.id)
      // Reinstalado em outra pasta, com outro main ou outras permissões: o processo antigo não serve mais.
      if (worker && denied) {
        void worker.terminate(denied)
        this.workers.delete(manifest.id)
        worker = undefined
      }
      if (worker && (worker.entry !== s.entry || worker.sandbox.network.join('\n') !== staticNetworkRules(network).join('\n') || worker.sandbox.usesNetwork !== needsNetwork(network))) {
        void worker.terminate(t('o plugin {id} mudou', { id: manifest.id }))
        worker = undefined
      }
      if (enabled && !error) {
        if (!worker) {
          worker = new PluginWorker(manifest.id, s.entry!, this.options, {
            dir: s.dir,
            network: staticNetworkRules(network),
            usesNetwork: needsNetwork(network)
          })
          this.workers.set(manifest.id, worker)
        }
        const diagrams = manifest.contributes.diagrams
        if (diagrams && (diagrams.iconPacks?.length || diagrams.blocks?.length)) {
          for (const p of diagrams.iconPacks ?? []) iconPrefixes.set(p.prefix, manifest.name)
          diagramSources.push({ id: manifest.id, name: manifest.name, dir: s.dir, diagrams })
        }
        for (const e of manifest.contributes.exporters ?? []) {
          exporterIds.set(e.id, manifest.name)
          exporterSources.push({ pluginId: manifest.id, pluginName: manifest.name, id: e.id, title: e.title, ...(e.description && { description: e.description }) })
        }
        for (const [target, points] of Object.entries(manifest.contributes.extends ?? {})) {
          for (const [point, value] of Object.entries(points as Record<string, unknown>)) extendSources.push({ pluginId: manifest.id, target, point, value: structuredClone(value) })
        }
        const kits = manifest.contributes.kits
        const docFiles = manifest.contributes.docFiles
        if (docFiles) docFileSources.push({ pluginId: manifest.id, dir: s.dir, folder: docFiles.folder })
        if (docFiles)
          for (const d of manifest.contributes.docTypes ?? [])
            docTypeSources.push({
              pluginId: manifest.id,
              id: d.id,
              title: d.title,
              ...(d.description && { description: d.description }),
              base: `plugin:${manifest.id}/${d.base}`,
              ...(d.guide && { guide: `plugin:${manifest.id}/${d.guide}` }),
              ...(d.rules && { rules: `plugin:${manifest.id}/${d.rules}` }),
              ...(d.output && { output: `plugin:${manifest.id}/${d.output}` }),
              ...(d.figures?.min && { figures: { min: { ...d.figures.min } } })
            })
        for (const r of manifest.contributes.renderers ?? []) rendererSources.push({ pluginId: manifest.id, version: manifest.version, id: r.id, title: r.title, ...(r.timeoutMs && { timeoutMs: r.timeoutMs }) })
        if (kits) kitSources.push({ pluginId: manifest.id, pluginName: manifest.name, target: kits.plugin, dir: s.dir, folder: kits.folder ?? 'kits' })
        for (const p of manifest.contributes.pages ?? []) {
          pageSources.push({ pluginId: manifest.id, pluginName: manifest.name, pluginVersion: manifest.version, id: p.id, title: p.title, ...(p.description && { description: p.description }), ...(p.connector && { connector: p.connector }), ...(p.repo && { repo: { branches: p.repo.branches } }), ...(p.findings?.length && { findings: [...p.findings] }), ...(p.containers && { containers: structuredClone(p.containers) }), ...(p.secrets?.seal && { secrets: { seal: true as const } }), ...(p.editor && { editor: structuredClone(p.editor) }), ...(p.icon && { icon: p.icon }), ...(p.explorer && { explorer: { ...(p.explorer.title && { title: p.explorer.title }), ...(p.explorer.refreshSeconds && { refreshSeconds: p.explorer.refreshSeconds }) } }), ...(p.chat && { chat: { ...(p.chat.title && { title: p.chat.title }), ...(p.chat.refreshSeconds && { refreshSeconds: p.chat.refreshSeconds }) } }), ...(p.docs && { docs: { ...(p.docs.title && { title: p.docs.title }) } }), ...(p.menu && { menu: { label: p.menu.label, ...(p.menu.targets?.length && { targets: [...p.menu.targets] }) } }), ...(p.status && { status: { ...(p.status.refreshSeconds && { refreshSeconds: p.status.refreshSeconds }) } }), ...(p.history && { history: { label: p.history.label, ...(p.history.refreshSeconds && { refreshSeconds: p.history.refreshSeconds }) } }), dir: s.dir, file: p.file })
        }
        if (manifest.contributes.tools?.length) toolSources.set(manifest.id, { dir: s.dir, tools: structuredClone(manifest.contributes.tools) })
        const commands = manifest.contributes.commands
        if (commands) {
          namespaces.set(commands.namespace, manifest.name)
          for (const command of commands.items) {
            commandSources.push({ pluginId: manifest.id, pluginName: manifest.name, version: manifest.version, namespace: commands.namespace, ...(commands.connector && { connector: commands.connector }), command: structuredClone(command) })
          }
        }
        for (const x of manifest.contributes.extractors ?? []) extractorSources.push({ pluginId: manifest.id, pluginName: manifest.name, version: manifest.version, extractor: x })
        for (const p of manifest.contributes.publishers ?? []) {
          exporterIds.set(p.id, manifest.name)
          publisherSources.push({
            pluginId: manifest.id,
            pluginName: manifest.name,
            id: p.id,
            title: p.title,
            ...(p.description && { description: p.description }),
            hosts: p.hosts.map((h) => h.toLowerCase()),
            auth: p.auth
          })
        }
        for (const c of contributions) available.set(`${c.kind}:${c.name}`, { pluginId: manifest.id, pluginName: manifest.name, contribution: c, network, connectorCredentials: manifest.permissions?.connectorCredentials === true })
      }
      catalog.plugins.push({
        id: manifest.id,
        name: manifest.name,
        version: manifest.version,
        ...(manifest.description && { description: manifest.description }),
        ...(manifest.author && { author: manifest.author }),
        ...(manifest.homepage && { homepage: manifest.homepage }),
        source: s.source,
        dir: s.dir,
        enabled,
        state: worker?.state ?? 'stopped',
        ...(error && { error }),
        ...(worker?.lastError && { lastError: worker.lastError }),
        contributions,
        ...(manifest.contributes.diagrams && {
          diagrams: {
            iconPacks: (manifest.contributes.diagrams.iconPacks ?? []).map((p) => ({ prefix: p.prefix, title: p.title })),
            blocks: manifest.contributes.diagrams.blocks?.length ?? 0
          }
        }),
        ...(manifest.contributes.exporters?.length && {
          exporters: manifest.contributes.exporters.map((e) => ({ id: e.id, title: e.title, ...(e.description && { description: e.description }) }))
        }),
        ...(manifest.contributes.kits && { kitTarget: manifest.contributes.kits.plugin }),
        ...(manifest.contributes.publishers?.length && { publishers: publisherInfo(manifest) }),
        ...(manifest.contributes.pages?.length && { pages: pageInfo(manifest) }),
        ...(manifest.contributes.commands && {
          commands: {
            namespace: manifest.contributes.commands.namespace,
            ...(manifest.contributes.commands.connector && { connector: manifest.contributes.commands.connector }),
            items: manifest.contributes.commands.items.map((c) => ({ name: c.name, description: c.description, access: c.access }))
          }
        }),
        ...(manifest.contributes.tools?.length && { tools: manifest.contributes.tools.map((x) => ({ id: x.id, ...(x.description && { description: x.description }) })) }),
        ...graphInfo(manifest),
        permissions: toPermissions(manifest),
        ...(s.source === 'user' && {
          signature: describeSignature(record?.signature ?? { status: 'unsigned' }, state.trustedKeys),
          ...(record && { origin: record.origin })
        })
      })
    }
    this.diagramSources = diagramSources
    this.exporterSources = exporterSources
    this.publisherSources = publisherSources
    this.pageSources = pageSources
    for (const [id, missing] of missingRequires(catalog.plugins)) {
      const p = catalog.plugins.find((x) => x.id === id)
      if (p) p.missingRequires = missing
    }
    const saved = await readAllSettings(this.settingsFile)
    for (const p of catalog.plugins) {
      if (!p.settings) continue
      const missing = missingSettingIds(p.settings, effectiveSettings(p.settings, saved[p.id]))
      if (missing.length) p.missingSettings = missing
    }
    this.extendSources = extendSources
    this.kitSources = kitSources
    this.docFileSources = docFileSources
    this.docTypeSources = docTypeSources
    this.rendererSources = rendererSources
    this.commandSources = commandSources
    this.toolSources = toolSources
    this.extractorSources = extractorSources
    return { catalog, available }
  }

  /**
   * Ícones e blocos que os plugins ligados trazem para o editor de diagramas. Só dados: nenhum
   * processo de plugin sobe para isso. O JSON de cada pacote é lido de dentro da pasta do plugin,
   * com teto de tamanho, e só os campos do formato do Iconify passam adiante (o renderer ainda
   * passa cada SVG pelo DOMPurify).
   */
  async diagramCatalog(): Promise<DiagramCatalog> {
    await this.scan()
    const out: DiagramCatalog = { iconPacks: [], blocks: [], issues: [] }
    for (const source of this.diagramSources) {
      for (const block of source.diagrams.blocks ?? []) out.blocks.push({ ...block, pluginId: source.id, pluginName: source.name })
      for (const pack of source.diagrams.iconPacks ?? []) {
        try {
          out.iconPacks.push({ prefix: pack.prefix, title: pack.title, pluginId: source.id, pluginName: source.name, icons: await readIconPack(source.dir, pack.file, pack.prefix) })
        } catch (err) {
          out.issues.push({ pluginId: source.id, message: t('ícones {prefix} ({file}): {message}', { prefix: pack.prefix, file: pack.file, message: (err as Error).message }) })
        }
      }
    }
    return out
  }
}

/** Lê um pacote Iconify da pasta do plugin, só com os campos do formato. */
async function readIconPack(dir: string, file: string, prefix: string): Promise<DiagramIconPack['icons']> {
  const root = await realpath(dir)
  const path = await realpath(resolve(root, file)).catch(() => null)
  if (!path || !path.startsWith(root + sep)) throw new Error(t('arquivo ausente ou fora da pasta do plugin'))
  const info = await stat(path)
  if (!info.isFile()) throw new Error(t('não é um arquivo'))
  if (info.size > MAX_ICON_PACK_BYTES) throw new Error(t('passa de 4 MB'))
  let doc: unknown
  try {
    doc = JSON.parse(await readFile(path, 'utf8'))
  } catch (err) {
    throw new Error(t('JSON inválido ({message})', { message: (err as Error).message }))
  }
  const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 10_000 ? v : undefined)
  if (!isRecord(doc) || !isRecord(doc['icons'])) throw new Error(t('não está no formato do Iconify (falta icons)'))
  const names = Object.keys(doc['icons'])
  if (names.length > MAX_ICONS_PER_PACK) throw new Error(t('mais de {MAX_ICONS_PER_PACK} ícones', { MAX_ICONS_PER_PACK }))
  const icons: Record<string, DiagramIcon> = {}
  for (const name of names) {
    const icon = doc['icons'][name]
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) || !isRecord(icon) || typeof icon['body'] !== 'string' || icon['body'].length > MAX_ICON_BODY) continue
    const size = { width: num(icon['width']), height: num(icon['height']), left: num(icon['left']), top: num(icon['top']) }
    icons[name] = { body: icon['body'], ...Object.fromEntries(Object.entries(size).filter(([, v]) => v !== undefined)) }
  }
  if (!Object.keys(icons).length) throw new Error(t('nenhum ícone válido'))
  const aliases: Record<string, { parent: string }> = {}
  if (isRecord(doc['aliases'])) {
    for (const [name, alias] of Object.entries(doc['aliases'])) {
      if (/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) && isRecord(alias) && typeof alias['parent'] === 'string' && alias['parent'] in icons) aliases[name] = { parent: alias['parent'] }
    }
  }
  const width = num(doc['width'])
  const height = num(doc['height'])
  return { prefix, icons, ...(Object.keys(aliases).length && { aliases }), ...(width && { width }), ...(height && { height }) }
}
