import type { Connector } from '@shared/ipc'
import type { usePromptDialog, useToast } from '../../design-system'
import { WORKSPACE_CHANGED } from '../../panels/useWorkspace'
import { t } from '../../i18n'

/** Slug do nome para o id do conector e o prefixo das variáveis: "Banco da Loja" → loja. */
export function databaseSlug(name: string): string {
  const words = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !['banco', 'de', 'da', 'do', 'dados', 'db', 'database'].includes(w))
  return words.join('-') || 'app'
}

/**
 * O conector de um banco novo: a baseUrl com o host numa variável e o usuário e a senha em variáveis
 * do ambiente (a senha vai para o cofre pelo Secrets), com o prefixo do banco para não colidir.
 */
export function databaseConnector(name: string, url: string, taken: readonly string[]): Connector {
  const slug = databaseSlug(name)
  let id = `db.${slug}`
  for (let n = 2; taken.includes(id); n++) id = `db.${slug}${n}`
  const prefix = id.slice(3).toUpperCase().replace(/[^A-Z0-9]+/g, '_')
  return {
    id,
    name,
    version: '1.0.0',
    config: {
      baseUrl: url,
      auth: { type: 'basic', username: `{{${prefix}_DB_USER}}`, password: `{{${prefix}_DB_PASSWORD}}` }
    }
  }
}

/** O banco e as consultas dele numa pasta só: databases/<id>/<id>.connector.vvpost.json, ao lado dos .sql. */
export const databaseFile = (id: string): string => `databases/${id}/${id}.connector.vvpost.json`

const SCHEME = /^(postgres|postgresql):\/\/[^\s]+$/i

/** Pede o nome e a URL, grava o conector do banco e devolve o id (null se cancelou). */
export async function createDatabase(
  dialog: ReturnType<typeof usePromptDialog>,
  taken: readonly string[],
  notify: ReturnType<typeof useToast>
): Promise<string | null> {
  const name = await dialog.prompt({ title: t('Nova conexão de banco'), label: t('Nome'), initial: t('Banco da aplicação'), confirmLabel: t('Continuar') })
  if (!name) return null
  const slug = databaseSlug(name).toUpperCase().replace(/[^A-Z0-9]+/g, '_')
  const url = await dialog.prompt({
    title: t('Nova conexão de banco'),
    message: t('Postgres: postgres://host:porta/banco, com ?sslmode=require para exigir TLS. Use {{VAR}} para o que muda por ambiente; o usuário e a senha ficam em variáveis do ambiente, a senha no cofre.'),
    label: t('URL'),
    initial: `postgres://{{${slug}_DB_HOST}}:5432/${databaseSlug(name).replace(/-/g, '_')}?sslmode=prefer`,
    confirmLabel: t('Criar'),
    validate: (v) => (SCHEME.test(v) ? undefined : t('A URL começa com postgres:// (o driver do Postgres é o primeiro).'))
  })
  if (!url) return null
  const connector = databaseConnector(name, url, taken)
  const r = await window.vvpost.editProject([{ op: 'upsertConnector', connector, file: databaseFile(connector.id) }])
  if (!r.ok) {
    notify(r.message, 'danger')
    return null
  }
  const auth = connector.config?.auth as { username: string; password: string }
  notify(
    t('Banco {name} criado. Defina {vars} no ambiente (Secrets).', {
      name,
      vars: [auth.username, auth.password, ...(url.match(/\{\{\s*[^{}]+?\s*\}\}/g) ?? [])].map((v) => v.replace(/[{}\s]/g, '')).join(', ')
    }),
    'success'
  )
  window.dispatchEvent(new Event(WORKSPACE_CHANGED))
  return connector.id
}
