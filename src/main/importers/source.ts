import { readdir, readFile, stat } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { describeNetworkError, networkFetch } from '@vvpost/core/net'
import type { ImportFolder, ImportText } from './foreign'
import { isInsomnia } from './insomnia'
import { isOpenApi } from './openapi'
import { t } from '../i18n'

/** Arquivos (e respostas) maiores que isso provavelmente não são coleções nem specs, ou travariam a conversão. */
export const MAX_FILE_BYTES = 50 * 1024 * 1024
const FETCH_TIMEOUT_MS = 30_000

/** Um endereço em vez de um arquivo: HTTP(S), ou grpc:// e grpcs:// (o import pelo server reflection). */
export const isUrl = (location: string): boolean => /^(https?|grpcs?):\/\//i.test(location)

/**
 * Lê o conteúdo de um arquivo de import: JSON e, se não for JSON, YAML (specs OpenAPI e a
 * exportação v5 do Insomnia costumam vir em YAML). Só aceita o YAML quando ele é de um desses,
 * para um JSON quebrado de outro formato continuar mostrando o erro de JSON. `.bru` do Bruno, `.proto`, schema
 * GraphQL (`.graphql`, `.graphqls`, `.gql`) e XML (WSDL) seguem como texto, em `{ $text }`.
 */
export function parseImportText(text: string, file: string): unknown {
  const content = text.replace(/^\uFEFF/, '')
  if (/\.(bru|proto|graphqls?|gql)$/i.test(file) || content.trimStart().startsWith('<')) return { $text: content } satisfies ImportText
  const yamlFile = /\.ya?ml$/i.test(file)
  if (!yamlFile) {
    try {
      return JSON.parse(content)
    } catch (err) {
      const data = tryYaml(content)
      if (isOpenApi(data) || isInsomnia(data)) return data
      throw new Error(t('JSON inválido ({message})', { message: (err as Error).message }))
    }
  }
  try {
    return parseYaml(content, { maxAliasCount: 1000 })
  } catch (err) {
    throw new Error(t('YAML inválido ({x1})', { x1: (err as Error).message.split('\n')[0] }))
  }
}

function tryYaml(text: string): unknown {
  try {
    return parseYaml(text, { maxAliasCount: 1000 })
  } catch {
    return undefined
  }
}

/** Lê um arquivo de import do disco, com o limite de tamanho. Uma pasta (coleção do Bruno) vira `{ $folder }`. */
export async function readImportFile(path: string): Promise<unknown> {
  const info = await stat(path)
  if (info.isDirectory()) return readImportFolder(path)
  if (info.size > MAX_FILE_BYTES) throw new Error(t('arquivo maior que 50 MB'))
  return parseImportText(await readFile(path, 'utf8'), basename(path))
}

const MAX_FOLDER_FILES = 5000
const FOLDER_SKIP = new Set(['node_modules', '.git'])

/**
 * Lê uma pasta de coleção do Bruno: os `.bru`, o `bruno.json` e o `.env`, por caminho relativo.
 * O resto (respostas salvas, arquivos de corpo) fica de fora.
 */
export async function readImportFolder(dir: string): Promise<ImportFolder> {
  const files: Record<string, string> = {}
  let total = 0
  let count = 0
  const walk = async (rel: string): Promise<void> => {
    for (const entry of await readdir(join(dir, rel), { withFileTypes: true })) {
      const path = rel ? `${rel}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        if (!FOLDER_SKIP.has(entry.name)) await walk(path)
        continue
      }
      if (!entry.isFile() || !(/\.bru$/i.test(entry.name) || path === 'bruno.json' || path === '.env')) continue
      if (++count > MAX_FOLDER_FILES) throw new Error(t('a pasta tem mais de {MAX_FOLDER_FILES} arquivos .bru', { MAX_FOLDER_FILES }))
      const text = await readFile(join(dir, path), 'utf8')
      total += text.length
      if (total > MAX_FILE_BYTES) throw new Error(t('a pasta tem mais de 50 MB de arquivos .bru'))
      files[path] = text
    }
  }
  await walk('')
  if (!Object.keys(files).some((p) => p.endsWith('.bru') || p === 'bruno.json')) {
    throw new Error(t('a pasta não é uma coleção do Bruno (sem bruno.json nem arquivos .bru)'))
  }
  return { $folder: files, name: basename(dir) }
}

/** O endereço é de uma API GraphQL (o caminho termina em /graphql): o import pede a introspecção em vez de um GET. */
export const isGraphqlUrl = (url: string): boolean => /^https?:\/\//i.test(url) && /\/graphql\/?$/i.test(new URL(url).pathname)

/**
 * A introspecção de uma API GraphQL no ar: um POST com a consulta de introspecção. O resultado leva a URL em `$url`,
 * e o conector importado já sai com o endereço do servidor.
 */
async function fetchGraphqlIntrospection(url: string): Promise<unknown> {
  const { INTROSPECTION_QUERY } = await import('./graphql')
  let res: Response
  try {
    res = await networkFetch(url, {
      method: 'POST',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ query: INTROSPECTION_QUERY, operationName: 'IntrospectionQuery' })
    })
  } catch (err) {
    throw new Error(t('não foi possível baixar {url}: {x2}', { url, x2: describeNetworkError(err) }))
  }
  if (!res.ok) throw new Error(`${url} respondeu ${res.status}`)
  const text = await res.text()
  if (text.length > MAX_FILE_BYTES) throw new Error(t('resposta maior que 50 MB'))
  let body: { data?: { __schema?: unknown }; errors?: { message?: string }[] }
  try {
    body = JSON.parse(text) as typeof body
  } catch {
    throw new Error(t('{url} não respondeu JSON à introspecção GraphQL', { url }))
  }
  if (!body.data?.__schema) {
    const reason = body.errors?.map((e) => e.message).filter(Boolean).join('; ') || t('sem __schema')
    throw new Error(t('{url} recusou a introspecção GraphQL: {reason}', { url, reason }))
  }
  return { data: body.data, $url: url }
}

/** Baixa uma spec (ou coleção) por HTTP(S), com timeout e limite de tamanho. Numa URL /graphql, a introspecção. */
export async function fetchImportUrl(url: string): Promise<unknown> {
  if (!isUrl(url)) throw new Error(t('a URL precisa começar com http:// ou https://'))
  if (/^grpcs?:/i.test(url)) return (await import('./grpc-reflection')).fetchGrpcReflection(url)
  if (isGraphqlUrl(url)) return fetchGraphqlIntrospection(url)
  let res: Response
  try {
    res = await networkFetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers: { accept: 'application/json, application/yaml, text/yaml, text/xml, application/xml, */*' } })
  } catch (err) {
    throw new Error(t('não foi possível baixar {url}: {x2}', { url, x2: describeNetworkError(err) }))
  }
  if (!res.ok) throw new Error(`${url} respondeu ${res.status}`)
  if (Number(res.headers.get('content-length') ?? 0) > MAX_FILE_BYTES) throw new Error(t('resposta maior que 50 MB'))
  const text = await res.text()
  if (text.length > MAX_FILE_BYTES) throw new Error(t('resposta maior que 50 MB'))
  const type = res.headers.get('content-type') ?? ''
  const name = /ya?ml/i.test(type) ? 'spec.yaml' : (new URL(url).pathname.split('/').pop() || 'spec.json')
  return parseImportText(text, name)
}

/**
 * Lê a spec do `source.location` de um conector: URL, ou caminho relativo à pasta do
 * workspace (ou absoluto).
 */
export function readSourceLocation(location: string, workspaceDir: string): Promise<unknown> {
  return isUrl(location) ? fetchImportUrl(location) : readImportFile(resolve(workspaceDir, location))
}

/**
 * Como guardar o caminho de uma spec no conector: relativo ao workspace quando o
 * arquivo está dentro dele (o caminho vale para o time pelo Git), absoluto fora.
 */
export function storedLocation(location: string, workspaceDir: string | undefined): string {
  if (isUrl(location) || !workspaceDir || !isAbsolute(location)) return location
  const rel = relative(workspaceDir, location)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return location
  return rel.split(sep).join('/')
}
