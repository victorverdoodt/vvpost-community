import { existsSync, statSync } from 'node:fs'
import { rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { SchemaId, validateBackendContract, type BackendContract } from '@vvpost/schemas'
import { CONTRACT_JSON, CONTRACT_OBK, contractText, parseContractText } from '@vvpost/core/docs/facts/contract-format'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { enclosingProjectDir, projectDir } from '@vvpost/core/projects'
import { t } from '../i18n'
import { workspaceFor } from './call'
import { usePluginExtractors } from './plugin-extractors'
import type { Io } from './index'

// i18n-ignore-next-line: a ajuda do vvpost backend é a mesma nos dois idiomas (os exemplos são o que importa).
export const BACKEND_HELP = `vvpost backend: o contrato do backend (contrato.obk, no Open Backend), com o que o código tem e o que uma pessoa ou um agente escreve.
  vvpost backend init                       grava o contrato.obk com os fatos do código (origin=extracted)
  vvpost backend init --kind integration --kind schedule
  vvpost backend sync                       atualiza os objetos extraídos, acrescenta os novos e renomeia os que mudaram de nome
  vvpost backend sync --check               só relata (sai com 1 se o contrato está atrás do código): gate do CI
  vvpost backend migrate                    importa o vvpost.backend.json de antes (e backend/*.backend.json) para .obk, sem perda
  vvpost backend export                     o contrato em JSON (para outra ferramenta); o arquivo de trabalho é só o .obk
  vvpost backend import eventos.yaml        a AsyncAPI (2.x ou 3.0) no contrato como objetos declared: canais (publish e
                                            queue), mensagens e payloads; --file backend/<nome>.obk escolhe o destino
O que foi escrito à mão (origin=declared, resumo, descrição, ligações) nunca é reescrito; o import só atualiza o que
um import anterior gravou (tags=asyncapi) e deixa de fora o que o código já mostra. Sem --kind, o init grava todos
os tipos menos rotas, chamadas, dependências, migrations e colunas, e o sync cuida dos tipos que o contrato já tem.
Opções: --workspace <pasta>, --project <id>, --kind <tipo> (repetível), --force (init sobre um contrato que existe), --json -.
`

const OPTIONS = {
  workspace: { type: 'string' },
  project: { type: 'string' },
  kind: { type: 'string', multiple: true },
  check: { type: 'boolean' },
  force: { type: 'boolean' },
  file: { type: 'string' },
  json: { type: 'string' },
  help: { type: 'boolean', short: 'h' }
} as const

const write = (dir: string, file: string, contract: BackendContract) => writeFile(join(dir, file), contractText(file, contract))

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
  if (!['init', 'sync', 'migrate', 'export', 'import'].includes(sub) || positionals.length > (sub === 'import' ? 2 : 1) || (sub === 'import' && positionals.length < 2)) {
    io.stderr(`vvpost backend: ${t('use init, sync, migrate, export ou import <spec>')}\n`)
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
  const [{ workspaceFacts, workspaceFactSources, contractFiles, legacyContractFiles }, { initContract, syncContract }] = await Promise.all([import('@vvpost/core/docs/facts/docs'), import('@vvpost/core/docs/facts/contract-sync')])
  // Os arquivos do contrato, lidos e validados (no formato de cada um).
  const read = async (cmd: string, legacy = false): Promise<{ file: string; contract: BackendContract }[] | null> => {
    const out: { file: string; contract: BackendContract }[] = []
    for (const f of await (legacy ? legacyContractFiles : contractFiles)(dir)) {
      let data: unknown
      try {
        data = parseContractText(f.rel, f.text)
      } catch (err) {
        io.stderr(`vvpost backend ${cmd}: ${f.rel}: ${(err as Error).message}\n`)
        return null
      }
      const result = validateBackendContract(data)
      if (!result.ok) {
        io.stderr(`vvpost backend ${cmd}: ${f.rel}: ${result.issues.map((i) => `${i.path || '/'} ${i.message}`).join('; ')}\n`)
        return null
      }
      out.push({ file: f.rel, contract: result.value })
    }
    return out
  }

  if (sub === 'import') {
    const spec = resolve(io.cwd, positionals[1]!)
    const [{ readImportFile }, { importAsyncApiToContract }] = await Promise.all([import('../importers/source'), import('../backend-import')])
    const stop = await usePluginExtractors(io)
    let result
    try {
      result = await importAsyncApiToContract(dir, { file: positionals[1]!, data: await readImportFile(spec) }, { ...(values.check && { check: true }), ...(values.file && { target: values.file }) })
    } catch (err) {
      io.stderr(`vvpost backend import: ${(err as Error).message}\n`)
      return 2
    } finally {
      await stop()
    }
    for (const w of result.warnings) io.stderr(`${t('aviso:')} ${w}\n`)
    if (values.json === '-') io.stdout(`${JSON.stringify(result, null, 2)}\n`)
    else if (!result.changes.length) io.stdout(`${t('o contrato já tem o que a spec {title} descreve', { title: result.title })}\n`)
    else {
      const word: Record<string, string> = { added: t('novo'), updated: t('atualizado'), kept: t('mantido'), 'in-code': t('já no código') }
      for (const c of result.changes) io.stdout(`  ${word[c.change]!.padEnd(16)} ${c.kind}:${c.name}  ${c.file ?? ''}\n`)
    }
    return 0
  }

  const legacyHint = async () =>
    (await legacyContractFiles(dir)).length ? ` ${t('O projeto tem o vvpost.backend.json de antes: importe com vvpost backend migrate.')}` : ''

  if (sub === 'export') {
    const files = await read('export')
    if (!files) return 2
    if (!files.length) {
      io.stderr(`vvpost backend export: ${t('o projeto não tem contrato do backend')}.${await legacyHint()}\n`)
      return 2
    }
    const out = files.length === 1 ? { $schema: SchemaId.Backend, ...files[0]!.contract } : Object.fromEntries(files.map((f) => [f.file, { $schema: SchemaId.Backend, ...f.contract }]))
    io.stdout(`${JSON.stringify(out, null, 2)}\n`)
    return 0
  }

  if (sub === 'migrate') {
    const json = await read('migrate', true)
    if (!json) return 2
    if (!json.length) {
      io.stdout(`${t('nada a migrar: não há vvpost.backend.json nem backend/*.backend.json')}\n`)
      return 0
    }
    const moved: { from: string; to: string; objects: number }[] = []
    for (const f of json) {
      const to = f.file === CONTRACT_JSON ? CONTRACT_OBK : f.file.replace(/\.backend\.json$/, '.obk')
      if (existsSync(join(dir, to))) {
        io.stderr(`vvpost backend migrate: ${t('{to} já existe; junte com o {from} à mão antes', { to, from: f.file })}\n`)
        return 2
      }
      const text = contractText(to, f.contract)
      // Ida e volta sem perda antes de apagar o JSON: o que o .obk lê de volta tem de ser o mesmo contrato.
      const { $schema: _schema, ...expected } = f.contract
      const back = parseContractText(to, text) as BackendContract
      if (JSON.stringify(canonical(back)) !== JSON.stringify(canonical(expected))) {
        io.stderr(`vvpost backend migrate: ${f.file}: ${t('o .obk não volta ao mesmo contrato; nada foi gravado')}\n`)
        return 1
      }
      moved.push({ from: f.file, to, objects: Object.values(f.contract.objects ?? {}).reduce((n, l) => n + Object.keys(l).length, 0) })
    }
    if (!values.check)
      for (const m of moved) {
        await writeFile(join(dir, m.to), contractText(m.to, json.find((f) => f.file === m.from)!.contract))
        await rm(join(dir, m.from))
      }
    if (values.json === '-') io.stdout(`${JSON.stringify({ migrated: moved, written: !values.check }, null, 2)}\n`)
    else for (const m of moved) io.stdout(`  ${m.from} → ${m.to} (${t('{n} objetos', { n: m.objects })})\n`)
    return 0
  }

  const kinds = (values.kind ?? []).flatMap((k) => k.split(',')).map((k) => k.trim()).filter(Boolean)
  // O sync lê também os tipos que o contrato já tem e que não se citam por nome (as rotas): sem eles, a rota do
  // contrato pareceria ter sumido do código.
  const files = sub === 'init' ? [] : await read('sync')
  if (!files) return 2
  const contractKinds = files.flatMap((f) => Object.keys(f.contract.objects ?? {}))
  const ws = await loadWorkspace(dir)
  const stop = await usePluginExtractors(io)
  // O que as fontes carregadas (os extratores instalados e os padrões do vvpost.docs.json) leem: o resto do contrato
  // não é conferido. Sem os padrões do projeto, o tipo declarado só em facts.patterns nunca era dado como sumido.
  const sources = (await workspaceFactSources(dir)).sources
  const reads = (kind: string, file: string) => sources.some((s) => s.kinds.includes(kind) && s.matches(file))
  const facts = await workspaceFacts(ws, { contract: false, kinds: [...new Set([...kinds, ...contractKinds])] }).finally(stop)
  const unread = [...new Set(files.flatMap((f) => Object.entries(f.contract.objects ?? {}).filter(([kind, list]) => Object.values(list).some((o) => o.origin === 'extracted' && o.source?.[0] && !reads(kind, o.source[0].file))).map(([kind]) => kind)))]
  if (sub === 'sync' && unread.length) io.stderr(`${t('aviso:')} ${t('nenhum extrator instalado lê {kinds}: esses objetos do contrato não foram conferidos', { kinds: unread.join(', ') })}\n`)

  if (sub === 'init') {
    if (existsSync(join(dir, CONTRACT_OBK)) && !values.force) {
      io.stderr(`vvpost backend init: ${t('o contrato.obk já existe; use vvpost backend sync (ou --force para gravar de novo)')}\n`)
      return 2
    }
    if (!values.force && (await legacyContractFiles(dir)).length) {
      io.stderr(`vvpost backend init: ${t('o projeto tem o vvpost.backend.json de antes: importe com vvpost backend migrate')}\n`)
      return 2
    }
    const target = CONTRACT_OBK
    const contract = initContract(facts.facts, { kinds })
    const count = Object.values(contract.objects ?? {}).reduce((n, l) => n + Object.keys(l).length, 0)
    if (!values.check) await write(dir, target, contract)
    if (values.json === '-') io.stdout(`${JSON.stringify({ file: target, objects: count, kinds: Object.keys(contract.objects ?? {}) }, null, 2)}\n`)
    else io.stdout(`${t('{file} gravado com {n} objetos do código ({kinds})', { file: target, n: count, kinds: Object.keys(contract.objects ?? {}).join(', ') || '—' })}\n`)
    return 0
  }

  if (!files.length) {
    io.stderr(`vvpost backend sync: ${t('o projeto não tem contrato do backend; comece com vvpost backend init')}.${await legacyHint()}\n`)
    return 2
  }
  const result = syncContract(files, facts.facts, { kinds, reads })
  const behind = result.changes.some((c) => c.change !== 'stale')
  if (!values.check) {
    const touched = new Set(result.changes.filter((c) => c.change !== 'stale').map((c) => c.file))
    for (const f of result.files) if (touched.has(f.file)) await write(dir, f.file, f.contract)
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

/** O contrato com as chaves em ordem, para comparar a ida e volta sem depender da ordem em que o JSON foi escrito. */
function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical)
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, canonical(x)]))
  return v
}
