import { existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { enclosingProjectDir, projectDir } from '@vvpost/core/projects'
import { inLocale } from './help-en'
import { t } from '../i18n'
import { workspaceFor } from './call'
import type { Io } from './index'

// i18n-ignore-next-line: a ajuda em português; a em inglês vem logo abaixo.
const HELP_PT = `vvpost certify: a pessoa diz que revisou e que está certo. Certifica uma página, um endpoint ou um cenário como estão
agora (o hash fica em vvpost.certified.json, no Git); se o item mudar depois, o lint acusa doc-certified-changed até
alguém revisar e certificar de novo. O agente lê o estado (get_source, lint_project) e nunca certifica.
  vvpost certify                               lista os itens certificados e o estado de cada um
  vvpost certify docs/pagamentos.md            certifica a página (qualquer .md do projeto)
  vvpost certify loja/criar-pedido             certifica o endpoint (sem os cenários)
  vvpost certify loja/criar-pedido/sem-estoque certifica o cenário
  vvpost certify --changed                     só os que mudaram ou sumiram desde a certificação
  vvpost certify --remove docs/pagamentos.md   volta a ser rascunho
Opções: --by <nome> (padrão: o user.name do Git), --workspace <pasta>, --project <id>, --json -.
Sai com 1 quando a lista tem item que mudou ou sumiu.
`

// i18n-ignore-next-line: a ajuda em inglês.
const HELP_EN = `vvpost certify: a person says they reviewed it and it is right. Certifies a page, an endpoint or a scenario as they are
now (the hash goes into vvpost.certified.json, in Git); if the item changes later, lint reports doc-certified-changed until
someone reviews it and certifies again. The agent reads the state (get_source, lint_project) and never certifies.
  vvpost certify                               lists the certified items and the state of each
  vvpost certify docs/payments.md              certifies the page (any .md in the project)
  vvpost certify shop/create-order             certifies the endpoint (without its scenarios)
  vvpost certify shop/create-order/no-stock    certifies the scenario
  vvpost certify --changed                     only the ones that changed or are gone since they were certified
  vvpost certify --remove docs/payments.md     back to draft
Options: --by <name> (default: Git's user.name), --workspace <folder>, --project <id>, --json -.
Exits with 1 when the list has an item that changed or is gone.
`

export const certifyHelp = (): string => inLocale(HELP_PT, HELP_EN)

const OPTIONS = {
  workspace: { type: 'string' },
  project: { type: 'string' },
  by: { type: 'string' },
  remove: { type: 'boolean' },
  changed: { type: 'boolean' },
  json: { type: 'string' },
  help: { type: 'boolean', short: 'h' }
} as const

export async function certifyCommand(argv: string[], io: Io): Promise<number> {
  let parsed
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true })
  } catch (err) {
    io.stderr(`vvpost certify: ${(err as Error).message}\n${t('Use vvpost certify --help para ver as opções.')}\n`)
    return 2
  }
  const { values, positionals } = parsed
  if (values.help) {
    io.stdout(certifyHelp())
    return 0
  }
  const folder = resolve(io.cwd, values.workspace ?? io.env['VVPOST_WORKSPACE'] ?? '.')
  if (!existsSync(folder) || !statSync(folder).isDirectory()) {
    io.stderr(`vvpost certify: ${t('workspace não encontrado: {folder}', { folder })}\n`)
    return 2
  }
  const found = workspaceFor(folder)
  const projectId = values.project ?? io.env['VVPOST_PROJECT']
  let dir: string
  try {
    dir = projectId ? projectDir(enclosingProjectDir(found) ?? found, projectId) : (enclosingProjectDir(found) ?? found)
  } catch (err) {
    io.stderr(`vvpost certify: ${(err as Error).message}\n`)
    return 2
  }
  const m = await import('@vvpost/core/docs/certified')
  const refs = []
  for (const p of positionals) {
    const ref = m.parseCertifiedRef(p)
    if (!ref) {
      io.stderr(`vvpost certify: ${t('"{ref}" não é docs/x.md, <conector>/<endpoint> nem <conector>/<endpoint>/<cenário>', { ref: p })}\n`)
      return 2
    }
    refs.push(ref)
  }
  const json = values.json === '-'
  const ws = await loadWorkspace(dir)
  try {
    if (values.remove) {
      if (!refs.length) {
        io.stderr(`vvpost certify: ${t('--remove pede o item: vvpost certify --remove docs/x.md')}\n`)
        return 2
      }
      const removed = await m.uncertify(dir, refs)
      if (json) io.stdout(`${JSON.stringify({ removed }, null, 2)}\n`)
      else for (const key of removed) io.stdout(`${t('rascunho de novo: {ref}', { ref: key.slice(key.indexOf(':') + 1) })}\n`)
      return 0
    }
    if (refs.length) {
      const by = values.by ?? m.certifierName(dir)
      const done = await m.certify(ws, { refs, by })
      if (json) io.stdout(`${JSON.stringify({ certified: done }, null, 2)}\n`)
      else for (const s of done) io.stdout(`${t('certificado: {ref} ({by}, {at})', { ref: s.id, by: s.certification.by, at: s.certification.at })}\n`)
      return 0
    }
  } catch (err) {
    io.stderr(`vvpost certify: ${(err as Error).message}\n`)
    return 2
  }
  const loaded = await m.loadCertified(dir)
  if (loaded.issue) {
    io.stderr(`vvpost certify: ${loaded.issue}\n`)
    return 2
  }
  const all = await m.certifiedStatuses(ws, loaded)
  const list = values.changed ? all.filter((s) => s.state !== 'certified') : all
  const stale = all.some((s) => s.state !== 'certified')
  if (json) {
    io.stdout(`${JSON.stringify({ items: list }, null, 2)}\n`)
    return stale ? 1 : 0
  }
  if (!list.length) {
    io.stdout(`${values.changed ? t('nenhum item certificado mudou') : t('nenhum item certificado; certifique com vvpost certify <docs/x.md | conector/endpoint>')}\n`)
    return stale ? 1 : 0
  }
  const label = { certified: t('certificado'), changed: t('mudou'), missing: t('sumiu') }
  const width = Math.max(...Object.values(label).map((l) => l.length))
  for (const s of list) io.stdout(`${label[s.state].padEnd(width)}  ${s.kind.padEnd(8)}  ${s.id}  ${s.certification.by}, ${s.certification.at}\n`)
  return stale ? 1 : 0
}
