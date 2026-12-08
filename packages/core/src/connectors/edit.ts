import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, normalize, sep } from 'node:path'
import { SchemaId, validateConnector, type Connector } from '@vvpost/schemas'
import type { ConnectorSource } from '../types'
import { recordWrite } from '../write-ledger'
import { literalSecrets } from './literal-secrets'
import { loadWorkspace } from './workspace'
import { t } from '../i18n'
import { isObkFile, isRetiredJson, newProjectFile, parseProjectFile, projectFileText } from '../open-backend/files'

export { literalSecrets }

const CONNECTOR_SUFFIX = '.connector.vvpost.json'
const CONNECTORS_DIR = 'connectors'

/** O conector como está no arquivo (sem a herança aplicada), para o editor. */
export async function readConnectorSource(dir: string, id: string): Promise<ConnectorSource> {
  const ws = await loadWorkspace(dir)
  const file = ws.connectorFiles.get(id)
  if (!file) throw new Error(t('conector "{id}" não encontrado no workspace', { id }))
  const shared = ws.shared?.get(id)
  if (shared) throw new Error(t('"{id}" é um conector compartilhado de {shared} e não se edita aqui; crie outro com "extends": "{id3}"', { id, shared, id3: id }))
  // Um fluxo-base se edita como conector: o compilado, com os endpoints dos fluxos de requisição
  // e as citações de schemas compartilhados como estão nos arquivos.
  const doc = ws.flowSources?.has(id) ? (ws.unresolved?.get(id) ?? ws.connectors.get(id)) : parseProjectFile(file, await readFile(join(dir, file), 'utf8'))
  const result = validateConnector(doc)
  if (!result.ok) throw new Error(t('{file} é inválido; corrija o arquivo antes de editar', { file }))
  return { file, connector: result.value }
}

/**
 * Valida e grava um conector editado no app. Sem `file`, cria
 * connectors/<id>.connector.vvpost.json; com `file`, regrava esse arquivo. Um id já
 * usado por outro arquivo é recusado, e credenciais literais também: o arquivo vai
 * para o Git, então segredos entram como {{VAR}} de um ambiente.
 */
export async function saveConnector(dir: string, connector: Connector, file?: string): Promise<{ file: string }> {
  const result = validateConnector(connector)
  if (!result.ok) {
    throw new Error(t('conector inválido: {x1}', { x1: result.issues.slice(0, 5).map((i) => `${i.path || '/'}: ${i.message}`).join('; ') }))
  }
  const literals = literalSecrets(result.value)
  if (literals.length) {
    throw new Error(
      t('credencial escrita direto no conector ({list}). Use uma variável {{NOME}} de um ambiente, marcada como segredo.', { list: literals.join(', ') })
    )
  }
  const target = file ?? newProjectFile(`${CONNECTORS_DIR}/${result.value.id}${CONNECTOR_SUFFIX}`)
  if (isRetiredJson(target)) throw new Error(t('{target} é JSON, que o VVPost não abre mais: converta o projeto para .obk (vvpost migrate --obk)', { target }))
  const clean = normalize(target)
  if (isAbsolute(target) || clean.startsWith('..') || !(clean.endsWith(CONNECTOR_SUFFIX) || clean.endsWith('.connector.obk'))) {
    throw new Error(t('caminho de conector inválido: {target}', { target }))
  }
  const rel = clean.split(sep).join('/')
  const ws = await loadWorkspace(dir)
  const owner = ws.connectorFiles.get(result.value.id)
  const shared = ws.shared?.get(result.value.id)
  if (shared) throw new Error(t('o id "{id}" é de um conector compartilhado de {shared}; use outro id com "extends": "{id3}"', { id: result.value.id, shared, id3: result.value.id }))
  if (owner && owner !== rel) throw new Error(t('o id "{id}" já é do conector em {owner}', { id: result.value.id, owner }))
  // Trocar o id de um conector com filhos quebraria a herança deles.
  const previous = [...ws.connectorFiles].find(([, f]) => f === rel)?.[0]
  if (previous && previous !== result.value.id) {
    const children = [...ws.connectors.values()].filter((c) => c.extends === previous).map((c) => c.id)
    if (children.length) {
      throw new Error(t('não dá para trocar o id de "{previous}": {x2} herda(m) dele', { previous, x2: children.join(', ') }))
    }
  }
  const path = join(dir, clean)
  if (!file && (await readFile(path).then(() => true, () => false))) throw new Error(t('{rel} já existe', { rel }))
  // "$schema" primeiro, como nos outros arquivos do workspace (autocomplete nos editores).
  const { $schema: _, ...rest } = result.value
  await mkdir(dirname(path), { recursive: true })
  const text = isObkFile(clean) ? projectFileText(clean, rest) : `${JSON.stringify({ $schema: SchemaId.Connector, ...rest }, null, 2)}\n`
  recordWrite(path, text)
  await writeFile(path, text)
  return { file: rel }
}
