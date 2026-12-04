import { existsSync, statSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { SchemaId, validateBackendContract, type BackendContract } from '@vvpost/schemas'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { enclosingProjectDir, projectDir } from '@vvpost/core/projects'
import { t } from '../i18n'
import { workspaceFor } from './call'
import { usePluginExtractors } from './plugin-extractors'
import type { Io } from './index'

// i18n-ignore-next-line: a ajuda do vvpost backend é a mesma nos dois idiomas (os exemplos são o que importa).
export const BACKEND_HELP = `vvpost backend: o contrato do backend (vvpost.backend.json), com o que o código tem e o que uma pessoa ou um agente escreve.
  vvpost backend init                       grava o vvpost.backend.json com os fatos do código (origin: extracted)
  vvpost backend init --kind integration --kind schedule
  vvpost backend sync                       atualiza os objetos extraídos, acrescenta os novos e renomeia os que mudaram de nome
  vvpost backend sync --check               só relata (sai com 1 se o contrato está atrás do código): gate do CI
O que foi escrito à mão (origin: declared, summary, description, links) nunca é reescrito. Sem --kind, o init grava todos
os tipos menos rotas, chamadas, dependências, migrations e colunas, e o sync cuida dos tipos que o contrato já tem.
Opções: --workspace <pasta>, --project <id>, --kind <tipo> (repetível), --force (init sobre um contrato que existe), --json -.
`

const OPTIONS = {
  workspace: { type: 'string' },
  project: { type: 'string' },
  kind: { type: 'string', multiple: true },
  check: { type: 'boolean' },
  force: { type: 'boolean' },
  json: { type: 'string' },
  help: { type: 'boolean', short: 'h' }
} as const

const write = (path: string, contract: BackendContract) => writeFile(path, `${JSON.stringify(contract, null, 2)}\n`)

export async function backendCommand(argv: string[], io: Io): Promise<number> {
  let parsed
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true })
  } catch (err) {
    io.stderr(`vvpost backend: ${(err as Error).message}\n${t('Use vvpost backend --help para ver as opções.')}\n`)
    return 2
  }
  const { values, positionals } = parsed
  const sub = positionals[0]
  if (values.help || !sub) {
    io.stdout(BACKEND_HELP)
    return values.help ? 0 : 2
  }
  if ((sub !== 'init' && sub !== 'sync') || positionals.length > 1) {
    io.stderr(`vvpost backend: ${t('use init ou sync')}\n`)
    return 2
  }
  const folder = resolve(io.cwd, values.workspace ?? io.env['VVPOST_WORKSPACE'] ?? '.')
  if (!existsSync(folder) || !statSync(folder).isDirectory()) {
    io.stderr(`vvpost backend: ${t('workspace não encontrado: {folder}', { folder })}\n`)
    return 2
  }
  const found = workspaceFor(folder)
  const projectId = values.project ?? io.env['VVPOST_PROJECT']
  let dir: string
  try {
    dir = projectId ? projectDir(enclosingProjectDir(found) ?? found, projectId) : (enclosingProjectDir(found) ?? found)
  } catch (err) {
    io.stderr(`vvpost backend: ${(err as Error).message}\n`)
    return 2
  }
  const [{ workspaceFacts, contractFiles }, { initContract, syncContract }] = await Promise.all([import('@vvpost/core/docs/facts/docs'), import('@vvpost/core/docs/facts/contract-sync')])
  const ws = await loadWorkspace(dir)
  const stop = await usePluginExtractors(io)
  const facts = await workspaceFacts(ws, { contract: false }).finally(stop)
  const kinds = (values.kind ?? []).flatMap((k) => k.split(',')).map((k) => k.trim()).filter(Boolean)
  const main = join(dir, 'vvpost.backend.json')

  if (sub === 'init') {
    if (existsSync(main) && !values.force) {
      io.stderr(`vvpost backend init: ${t('o vvpost.backend.json já existe; use vvpost backend sync (ou --force para gravar de novo)')}\n`)
      return 2
    }
    const contract = initContract(facts.facts, { kinds, schema: SchemaId.Backend })
    const count = Object.values(contract.objects ?? {}).reduce((n, l) => n + Object.keys(l).length, 0)
    if (!values.check) await write(main, contract)
    if (values.json === '-') io.stdout(`${JSON.stringify({ file: 'vvpost.backend.json', objects: count, kinds: Object.keys(contract.objects ?? {}) }, null, 2)}\n`)
    else io.stdout(`${t('vvpost.backend.json gravado com {n} objetos do código ({kinds})', { n: count, kinds: Object.keys(contract.objects ?? {}).join(', ') || '—' })}\n`)
    return 0
  }

  const files: { file: string; contract: BackendContract }[] = []
  for (const f of await contractFiles(dir)) {
    let data: unknown
    try {
      data = JSON.parse(f.text.replace(/^﻿/, ''))
    } catch (err) {
      io.stderr(`vvpost backend sync: ${f.rel}: ${t('JSON inválido')} (${(err as Error).message})\n`)
      return 2
    }
    const result = validateBackendContract(data)
    if (!result.ok) {
      io.stderr(`vvpost backend sync: ${f.rel}: ${result.issues.map((i) => `${i.path || '/'} ${i.message}`).join('; ')}\n`)
      return 2
    }
    files.push({ file: f.rel, contract: result.value })
  }
  if (!files.length) {
    io.stderr(`vvpost backend sync: ${t('o projeto não tem vvpost.backend.json; comece com vvpost backend init')}\n`)
    return 2
  }
  const result = syncContract(files, facts.facts, { kinds })
  const behind = result.changes.some((c) => c.change !== 'stale')
  if (!values.check) {
    const touched = new Set(result.changes.filter((c) => c.change !== 'stale').map((c) => c.file))
    for (const f of result.files) if (touched.has(f.file)) await write(join(dir, f.file), f.contract)
  }
  if (values.json === '-') io.stdout(`${JSON.stringify({ changes: result.changes, written: !values.check }, null, 2)}\n`)
  else if (!result.changes.length) io.stdout(`${t('o contrato está em dia com o código')}\n`)
  else {
    const word: Record<string, string> = { added: t('novo'), updated: t('atualizado'), renamed: t('renomeado'), stale: t('sumiu do código') }
    for (const c of result.changes) io.stdout(`  ${word[c.change]!.padEnd(16)} ${c.kind}:${c.name}${c.from ? ` (${t('era')} ${c.from})` : ''}  ${c.file ?? ''}\n`)
    if (values.check && behind) io.stdout(`${t('o contrato está atrás do código: rode vvpost backend sync')}\n`)
  }
  return values.check && (behind || result.changes.some((c) => c.change === 'stale')) ? 1 : 0
}
