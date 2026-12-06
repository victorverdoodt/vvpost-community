/**
 * Os arquivos do projeto em `.obk` (vvpost-enterprise/docs/core/planos/projeto-obk.md, etapa 2): cada arquivo JSON de
 * hoje tem um par `.obk` no mesmo lugar, com o mesmo nome e o mesmo conteúdo, em Open Backend v1 (document.ts):
 *
 *   connectors/loja.connector.vvpost.json  →  connectors/loja.connector.obk
 *   flows/checkout.flow.vvpost.json        →  flows/checkout.flow.obk
 *   environments/dev.env.json              →  environments/dev.env.obk
 *   schemas/Pedido.schema.json             →  schemas/Pedido.schema.obk
 *
 * O arquivo tem um objeto de topo só, do tipo do arquivo (`connector`, `flow`, `environment`, `schema`). O loader lê os
 * dois formatos; quando os dois existem para o mesmo nome, vale o `.obk` e o JSON vira aviso.
 */
import { t } from '../i18n'
import { canonical, emitObDocument, parseObDocument } from '@vvpost/open-backend/document'
import { ObSyntaxError } from '@vvpost/open-backend/notation'

export interface ProjectFileKind {
  kind: string
  json: string
  obk: string
}

export const PROJECT_FILE_KINDS: readonly ProjectFileKind[] = [
  { kind: 'connector', json: '.connector.vvpost.json', obk: '.connector.obk' },
  { kind: 'flow', json: '.flow.vvpost.json', obk: '.flow.obk' },
  { kind: 'environment', json: '.env.json', obk: '.env.obk' },
  { kind: 'schema', json: '.schema.json', obk: '.schema.obk' }
]

export const isObkFile = (path: string): boolean => path.endsWith('.obk')

/** O tipo de um arquivo do projeto pelo sufixo, nos dois formatos. */
export function projectFileKind(path: string): ProjectFileKind | undefined {
  return PROJECT_FILE_KINDS.find((k) => path.endsWith(k.json) || path.endsWith(k.obk))
}

/** O par do arquivo no outro formato: `.json` ↔ `.obk`. */
export function twinFile(path: string): string | undefined {
  const k = projectFileKind(path)
  if (!k) return undefined
  return path.endsWith(k.obk) ? path.slice(0, -k.obk.length) + k.json : path.slice(0, -k.json.length) + k.obk
}

/** O nome do arquivo sem pasta e sem o sufixo do tipo (o nome do documento no `.obk`). */
function baseName(path: string, k: ProjectFileKind): string {
  const name = path.split(/[\\/]/).pop()!
  const stem = name.endsWith(k.obk) ? name.slice(0, -k.obk.length) : name.slice(0, -k.json.length)
  return /^[^\s"=]+$/.test(stem) ? stem : 'documento'
}

/**
 * Lê o texto de um arquivo do projeto, JSON ou `.obk`, e devolve o valor como no JSON. O erro de um `.obk` traz a linha
 * (`ObSyntaxError.line`).
 */
export function parseProjectFile(path: string, text: string): unknown {
  if (!isObkFile(path)) return JSON.parse(text)
  const k = projectFileKind(path)
  const doc = parseObDocument(text)
  if (doc.roots.length !== 1) throw new ObSyntaxError(t('o arquivo tem um objeto de topo só (achei {n})', { n: doc.roots.length }), 1)
  const root = doc.roots[0]!
  if (k && root.kind !== k.kind) throw new ObSyntaxError(t('esperava "{kind}" no topo, achei "{found}"', { kind: k.kind, found: root.kind }), 2)
  return root.value
}

/** O texto de um arquivo do projeto no formato do caminho: JSON com 2 espaços, ou `.obk`. */
export function projectFileText(path: string, value: unknown): string {
  if (!isObkFile(path)) return `${JSON.stringify(value, null, 2)}\n`
  const k = projectFileKind(path)
  if (!k) throw new Error(t('{path} não é um arquivo do projeto em .obk', { path }))
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(t('{path}: o topo precisa ser um objeto', { path }))
  return emitObDocument({ name: baseName(path, k), roots: [{ kind: k.kind, value: value as Record<string, unknown> }] })
}

/** O valor volta igual do `.obk` (a ordem das chaves pode mudar): o `migrate` só apaga o JSON quando isto é verdade. */
export function obkRoundTrips(path: string, value: unknown): boolean {
  const obk = twinFile(path) && isObkFile(path) ? path : twinFile(path)
  if (!obk) return false
  try {
    return JSON.stringify(canonical(parseProjectFile(obk, projectFileText(obk, value)))) === JSON.stringify(canonical(value))
  } catch {
    return false
  }
}
