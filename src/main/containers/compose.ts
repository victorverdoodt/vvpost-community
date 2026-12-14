import { randomBytes } from 'node:crypto'
import { parse } from 'yaml'
import type { PluginPageContainers } from '@vvpost/schemas'
import { t } from '../i18n'

/**
 * O que o VVPost aceita num Compose de plugin antes de subir (vvpost.containers): só as imagens do manifesto, sem
 * build, sem privileged, sem a rede, o PID ou o IPC do host, sem capacidades nem dispositivos, sem arquivos de fora
 * (env_file, extends, include, configs e secrets de arquivo) e o único caminho da máquina montado é o socket do Docker.
 * O manifesto mostra as imagens no Extensions Hub; o arquivo não pode ir além delas.
 */

export const MAX_IMAGES = 10
export const MAX_SECRETS = 20
/** O único caminho da máquina que um serviço monta: o worker cria contêineres pelo socket do runtime. */
export const DOCKER_SOCKET = '/var/run/docker.sock'

export interface ComposeCheck {
  errors: string[]
  services: string[]
  /** As imagens que o arquivo usa (todas do manifesto). */
  images: string[]
}

const isHostPath = (source: string) => /^(\/|\.|~|[A-Za-z]:[\\/]|\\\\)/.test(source) || source.includes('${')

export function checkCompose(text: string, spec: PluginPageContainers): ComposeCheck {
  const errors: string[] = []
  let doc: unknown
  try {
    doc = parse(text, { maxAliasCount: 50 })
  } catch (err) {
    return { errors: [t('o Compose não é um YAML válido: {message}', { message: (err as Error).message.split('\n')[0] ?? '' })], services: [], images: [] }
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { errors: [t('o Compose não é um objeto')], services: [], images: [] }
  const top = doc as Record<string, unknown>
  if (spec.images.length > MAX_IMAGES) errors.push(t('o manifesto declara mais de {n} imagens', { n: MAX_IMAGES }))
  if ((spec.secrets?.length ?? 0) > MAX_SECRETS) errors.push(t('o manifesto declara mais de {n} segredos', { n: MAX_SECRETS }))
  if (top['name'] !== undefined && top['name'] !== spec.project) errors.push(t('o name do Compose ({name}) não é o projeto do manifesto ({project})', { name: String(top['name']), project: spec.project }))
  for (const key of ['include', 'configs', 'secrets']) if (top[key] !== undefined) errors.push(t('o Compose não pode ter {key}', { key }))
  const services = top['services']
  if (!services || typeof services !== 'object' || Array.isArray(services) || !Object.keys(services).length) {
    errors.push(t('o Compose não tem services'))
    return { errors, services: [], images: [] }
  }
  const allowed = new Set(spec.images)
  const images = new Set<string>()
  for (const [name, raw] of Object.entries(services as Record<string, unknown>)) {
    const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
    const where = (what: string) => `${name}: ${what}`
    if (typeof s['image'] !== 'string') errors.push(where(t('sem image')))
    else if (!allowed.has(s['image'])) errors.push(where(t('a imagem {image} não está no manifesto', { image: s['image'] })))
    else images.add(s['image'])
    for (const key of ['build', 'env_file', 'extends', 'cap_add', 'devices', 'security_opt', 'volumes_from', 'configs', 'secrets']) {
      if (s[key] !== undefined) errors.push(where(t('{key} não é aceito', { key })))
    }
    if (s['privileged'] === true || s['privileged'] === 'true') errors.push(where(t('privileged não é aceito')))
    for (const key of ['network_mode', 'pid', 'ipc', 'userns_mode', 'uts', 'cgroup']) {
      const v = s[key]
      if (typeof v === 'string' && (v === 'host' || v.startsWith('container:') || v.startsWith('service:'))) errors.push(where(t('{key}: {value} não é aceito', { key, value: v })))
    }
    for (const v of Array.isArray(s['volumes']) ? s['volumes'] : s['volumes'] === undefined ? [] : [s['volumes']]) {
      let type = 'volume'
      let source = ''
      if (typeof v === 'string') {
        source = v.split(':')[0] ?? ''
        if (/^[A-Za-z]:[\\/]/.test(v)) source = v.slice(0, 2) + (v.slice(2).split(':')[0] ?? '')
        if (isHostPath(source)) type = 'bind'
        if (!v.includes(':')) source = ''
      } else if (v && typeof v === 'object') {
        const o = v as Record<string, unknown>
        type = String(o['type'] ?? 'volume')
        source = String(o['source'] ?? '')
      } else {
        errors.push(where(t('volume inválido')))
        continue
      }
      if (type === 'bind' ? source !== DOCKER_SOCKET : type !== 'volume' && type !== 'tmpfs') {
        errors.push(where(t('o volume {source} monta um caminho da máquina: só o socket do Docker é aceito', { source: source || type })))
      }
    }
  }
  if (spec.kits && !allowed.has(spec.kits.base)) errors.push(t('a imagem base dos kits ({image}) não está no manifesto', { image: spec.kits.base }))
  if (spec.kits && !images.has(spec.kits.base)) errors.push(t('nenhum serviço do Compose usa a imagem base dos kits ({image})', { image: spec.kits.base }))
  if (spec.socketGroup && !allowed.has(spec.socketGroup.image)) errors.push(t('a imagem do socketGroup ({image}) não está no manifesto', { image: spec.socketGroup.image }))
  if (spec.port && !text.includes(`\${${spec.port.variable}`)) errors.push(t('o Compose não usa a porta {variable} do manifesto', { variable: spec.port.variable }))
  return { errors, services: Object.keys(services as object), images: [...images] }
}

/** As linhas KEY=VALUE de um .env (sem export, sem aspas: o formato que o setup grava). */
export function parseEnv(text: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line)
    if (m) out.set(m[1]!, m[2]!)
  }
  return out
}

/**
 * O .env do projeto: o que já existe fica (o segredo nunca é trocado), o segredo que falta é gerado e a porta e o grupo
 * do socket entram quando vierem. Devolve o texto e os nomes gerados agora.
 */
export function buildEnv(
  existing: string,
  spec: PluginPageContainers,
  values: { port?: number; socketGroup?: string },
  random: (bytes: number) => string = (n) => randomBytes(n).toString('hex')
): { text: string; generated: string[] } {
  const env = parseEnv(existing)
  const generated: string[] = []
  for (const name of spec.secrets ?? []) {
    if (env.get(name)) continue
    env.set(name, random(32))
    generated.push(name)
  }
  if (spec.port && values.port !== undefined) env.set(spec.port.variable, String(values.port))
  if (spec.socketGroup && values.socketGroup !== undefined) env.set(spec.socketGroup.variable, values.socketGroup)
  return { text: emitEnv(env), generated }
}

/** O texto do .env, com o cabeçalho do setup. */
export function emitEnv(env: Map<string, string>): string {
  const lines = ['# Gerado pelo VVPost (vvpost.containers). Os segredos ficam aqui e não mudam; o resto pode ser editado.'] // i18n-ignore: comentário do arquivo
  for (const [k, v] of env) lines.push(`${k}=${v}`)
  return lines.join('\n') + '\n'
}
