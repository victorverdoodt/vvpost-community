import { readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { findFiles } from '@vvpost/core/connectors/workspace'
import { obkRoundTrips, parseProjectFile, PROJECT_FILE_KINDS, projectFileText, twinFile } from '@vvpost/core/open-backend/files'
import { t } from '../i18n'

export interface ObkMigration {
  /** Os arquivos convertidos: o JSON de antes e o .obk novo, relativos ao projeto. */
  converted: { from: string; to: string }[]
  /** Os que ficam em JSON, e por quê (JSON inválido, ida e volta diferente, .obk já existe). */
  skipped: { file: string; reason: string }[]
}

/**
 * `vvpost migrate --obk`: troca cada arquivo do projeto em JSON (conectores, fluxos, ambientes e schemas) pelo par em
 * `.obk` no mesmo lugar (open-backend/files.ts). Só apaga o JSON depois de conferir que o `.obk` volta ao mesmo valor;
 * o que não volta igual fica em JSON e aparece em `skipped`. Os projetos de subpastas migram cada um na sua pasta.
 */
export async function migrateToObk(dir: string, { dryRun = false } = {}): Promise<ObkMigration> {
  const out: ObkMigration = { converted: [], skipped: [] }
  const rel = (p: string) => relative(dir, p).split(sep).join('/')
  const byKind = (k: string) => PROJECT_FILE_KINDS.find((x) => x.kind === k)!
  for (const path of await jsonProjectFiles(dir)) {
    const target = twinFile(path)!
    if (await readFile(target).then(() => true, () => false)) {
      out.skipped.push({ file: rel(path), reason: t('{obk} já existe', { obk: rel(target) }) })
      continue
    }
    let value: unknown
    try {
      value = parseProjectFile(path, await readFile(path, 'utf8'))
    } catch (err) {
      out.skipped.push({ file: rel(path), reason: t('JSON inválido ({message})', { message: (err as Error).message }) })
      continue
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      out.skipped.push({ file: rel(path), reason: t('o topo não é um objeto') })
      continue
    }
    // O $schema do JSON é para o editor; no .obk, o tipo do arquivo já diz o que ele é. Um schema compartilhado é um
    // JSON Schema e guarda o $schema que tiver.
    const isSchema = path.endsWith(byKind('schema').json)
    const { $schema: _, ...rest } = value as Record<string, unknown>
    const doc = isSchema ? value : rest
    if (!obkRoundTrips(target, doc)) {
      out.skipped.push({ file: rel(path), reason: t('o .obk não volta ao mesmo valor; fica em JSON') })
      continue
    }
    if (!dryRun) {
      await writeFile(target, projectFileText(target, doc))
      await rm(path)
    }
    out.converted.push({ from: rel(path), to: rel(target) })
  }
  return out
}

/**
 * Os arquivos do projeto ainda em JSON (conectores e fluxos em qualquer subpasta, ambientes e schemas nas pastas
 * deles): o que o `migrate --obk` troca. As instruções do MCP usam a conta para oferecer a migração.
 */
export async function jsonProjectFiles(dir: string): Promise<string[]> {
  const byKind = (k: string) => PROJECT_FILE_KINDS.find((x) => x.kind === k)!
  return [
    ...(await findFiles(dir, [byKind('connector').json, byKind('flow').json])),
    ...(await list(join(dir, 'environments'), byKind('environment').json)),
    ...(await list(join(dir, 'schemas'), byKind('schema').json))
  ]
}

/** O `$schema` que o JSON de cada tipo leva (o `.obk` não guarda; o schema compartilhado guarda o dele). */
const JSON_SCHEMA_URL: Record<string, string> = {
  connector: 'https://vvpost.dev/schemas/v1/connector.json',
  flow: 'https://vvpost.dev/schemas/v1/flow.json',
  environment: 'https://vvpost.dev/schemas/v1/environment.json'
}

/**
 * `vvpost migrate --to-json`: o caminho de volta, para uma ferramenta de fora que só lê o formato antigo. Cada `.obk`
 * do projeto vira o par em JSON no mesmo lugar, com o `$schema` do tipo; o `.obk` só sai depois de o JSON ser gravado.
 */
export async function migrateToJson(dir: string, { dryRun = false } = {}): Promise<ObkMigration> {
  const out: ObkMigration = { converted: [], skipped: [] }
  const rel = (p: string) => relative(dir, p).split(sep).join('/')
  const byKind = (k: string) => PROJECT_FILE_KINDS.find((x) => x.kind === k)!
  const files = [
    ...(await findFiles(dir, [byKind('connector').obk, byKind('flow').obk])),
    ...(await list(join(dir, 'environments'), byKind('environment').obk)),
    ...(await list(join(dir, 'schemas'), byKind('schema').obk))
  ]
  for (const path of files) {
    const target = twinFile(path)!
    if (await readFile(target).then(() => true, () => false)) {
      out.skipped.push({ file: rel(path), reason: t('{json} já existe', { json: rel(target) }) })
      continue
    }
    let value: unknown
    try {
      value = parseProjectFile(path, await readFile(path, 'utf8'))
    } catch (err) {
      out.skipped.push({ file: rel(path), reason: t('.obk inválido ({message})', { message: (err as Error).message }) })
      continue
    }
    const kind = PROJECT_FILE_KINDS.find((k) => path.endsWith(k.obk))!.kind
    const url = JSON_SCHEMA_URL[kind]
    const doc = url && !(value as Record<string, unknown>).$schema ? { $schema: url, ...(value as Record<string, unknown>) } : value
    if (!dryRun) {
      await writeFile(target, projectFileText(target, doc))
      await rm(path)
    }
    out.converted.push({ from: rel(path), to: rel(target) })
  }
  return out
}

async function list(folder: string, suffix: string): Promise<string[]> {
  const names = await readdir(folder).catch(() => [] as string[])
  return names.filter((n) => n.endsWith(suffix)).sort().map((n) => join(folder, n))
}
