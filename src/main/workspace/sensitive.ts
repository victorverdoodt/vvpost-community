import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { SchemaId, validatePrivacyConfig, type PrivacyConfig } from '@vvpost/schemas'
import type { LoadedWorkspace } from '@vvpost/core/connectors/workspace'
import { PRIVACY_FILE, sensitiveType } from '@vvpost/core/pii'
import { isSecretMark, SECRET_MARK, visitMarks, workspaceSchemas } from '@vvpost/core/schema-marks'
import { normalizeName } from '@vvpost/core/secrets'
import type { PrivacyChange, SensitiveInventory, SensitiveSource } from '@shared/ipc'
import { t } from '../i18n'

/**
 * Campos sensíveis nas respostas, no módulo Secrets: as marcas `x-sensitive` dos schemas do projeto
 * (credencial ou dado pessoal) e o `.vvpost/privacy.json`. Nenhum valor de resposta passa por aqui,
 * só os nomes dos campos e onde estão marcados.
 */

const DETECTABLE = ['cpf', 'cnpj', 'email', 'phone', 'card']

type Read = { config: PrivacyConfig | null; problem?: string }

async function readPrivacy(dir: string): Promise<Read> {
  let raw: string
  try {
    raw = await readFile(join(dir, PRIVACY_FILE), 'utf8')
  } catch {
    return { config: null }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    return { config: null, problem: t('{file} não é JSON válido: {message}', { file: PRIVACY_FILE, message: (err as Error).message }) }
  }
  const valid = validatePrivacyConfig(parsed)
  if (!valid.ok) return { config: null, problem: t('{file} inválido: {issues}', { file: PRIVACY_FILE, issues: valid.issues.map((i) => `${i.path || '/'} ${i.message}`).join('; ') }) }
  return { config: valid.value }
}

const detectList = (detect: boolean | readonly string[] | undefined): string[] => (detect === true ? DETECTABLE : detect ? [...detect] : [])

/** Os campos marcados no workspace, pelo nome normalizado; a primeira marca achada vale, como no mascaramento. */
export function sensitiveFieldsOf(ws: LoadedWorkspace): SensitiveInventory['fields'] {
  const fields = new Map<string, SensitiveInventory['fields'][number]>()
  const sourceKey = (s: SensitiveSource) => JSON.stringify(s)
  for (const { schema, place } of workspaceSchemas(ws)) {
    visitMarks(schema, (name, value) => {
      const mark = isSecretMark(value) ? SECRET_MARK : sensitiveType(value)
      if (!mark) return
      const key = normalizeName(name)
      const field = fields.get(key) ?? { name, mark, sources: [] }
      fields.set(key, field)
      if (!field.sources.some((s) => sourceKey(s) === sourceKey(place))) field.sources.push(place)
    })
  }
  return [...fields.values()].sort((a, b) => Number(b.mark === SECRET_MARK) - Number(a.mark === SECRET_MARK) || a.name.localeCompare(b.name))
}

export async function sensitiveInventory(ws: LoadedWorkspace, policy: SensitiveInventory['policy']): Promise<SensitiveInventory> {
  const here = await readPrivacy(ws.dir)
  const root = ws.root && ws.root !== ws.dir ? await readPrivacy(ws.root) : { config: null }
  const both = [here.config, root.config]
  const union = (pick: (c: PrivacyConfig) => boolean | readonly string[] | undefined) => [...new Set(both.flatMap((c) => (c ? detectList(pick(c)) : [])))]
  const problem = here.problem ?? root.problem
  return {
    fields: sensitiveFieldsOf(ws),
    privacy: {
      file: PRIVACY_FILE,
      agentDetect: union((c) => c.agent?.detect),
      peopleMask: both.some((c) => c?.people?.mask === true),
      peopleDetect: union((c) => (c.people?.mask ? c.people.detect : undefined)),
      fromRoot: { agentDetect: detectList(root.config?.agent?.detect).length > 0, peopleMask: root.config?.people?.mask === true },
      ...(problem && { problem })
    },
    policy
  }
}

/**
 * Grava a mudança no `.vvpost/privacy.json` de `dir`, mantendo o resto do arquivo. Um arquivo
 * inválido não é sobrescrito: quem corrige é quem o escreveu.
 */
export async function writePrivacy(dir: string, change: PrivacyChange): Promise<void> {
  const current = await readPrivacy(dir)
  if (current.problem) throw new Error(current.problem)
  const config: PrivacyConfig = structuredClone(current.config ?? {})
  config.$schema ??= SchemaId.Privacy
  if (change.agentDetect !== undefined) {
    if (change.agentDetect) config.agent = { ...config.agent, detect: true }
    else if (config.agent) {
      delete config.agent.detect
      if (!Object.keys(config.agent).length) delete config.agent
    }
  }
  if (change.peopleMask !== undefined) {
    if (change.peopleMask) config.people = { ...config.people, mask: true }
    else if (config.people) {
      delete config.people.mask
      delete config.people.detect
      if (!Object.keys(config.people).length) delete config.people
    }
  }
  const valid = validatePrivacyConfig(config)
  if (!valid.ok) throw new Error(t('{file} inválido: {issues}', { file: PRIVACY_FILE, issues: valid.issues.map((i) => `${i.path || '/'} ${i.message}`).join('; ') }))
  const file = join(dir, PRIVACY_FILE)
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, `${JSON.stringify(config, null, 2)}\n`, 'utf8')
}

/** O que a interface manda, conferido: só os dois interruptores, como boolean. */
export function parsePrivacyChange(input: unknown): PrivacyChange {
  const o = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {}
  const change: PrivacyChange = {}
  if (typeof o['agentDetect'] === 'boolean') change.agentDetect = o['agentDetect']
  if (typeof o['peopleMask'] === 'boolean') change.peopleMask = o['peopleMask']
  if (change.agentDetect === undefined && change.peopleMask === undefined) throw new Error(t('Nada a mudar no {file}.', { file: PRIVACY_FILE }))
  return change
}
