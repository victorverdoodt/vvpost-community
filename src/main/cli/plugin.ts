import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { extractArchive, writeZip } from '@vvpost/core/plugins/archive'
import { readManifest } from '@vvpost/core/plugins/manager'
import { sha256Hex } from '@vvpost/core/plugins/registry'
import { generateSigningKey, listPluginFiles, signPluginDir, SIGNATURE_FILE, verifyPluginDir } from '@vvpost/core/plugins/signature'
import type { Io } from './index'
import { pluginBuild, pluginCheckEntry } from './plugin-source'
import { pluginCatalogCommand } from './plugin-catalog'
import { inLocale, PLUGIN_HELP_EN } from './help-en'
import { t } from '../i18n'

/**
 * `vvpost plugin`: ferramentas de quem publica plugins (docs/plugins.md, "Publicar").
 * keygen cria a chave Ed25519, sign grava vvpost-plugin.sig.json, pack gera o .zip (assinando
 * antes, com --key) e mostra a entrada do registro, verify confere uma pasta ou um pacote.
 */

// i18n-ignore-next-line: a ajuda em inglês fica em help-en.ts.
const PLUGIN_HELP_PT = `Uso: vvpost plugin <subcomando>

  keygen --out <arquivo.key>          Cria a chave de assinatura: Ed25519 e ML-DSA-65 (pós-quântica) no mesmo arquivo
  keygen ml-dsa-65 --out <arquivo>    Só a ML-DSA-65, para juntar a uma chave Ed25519 que já existe
  sign <pasta> --key <arquivo.key>    Assina o plugin: grava ${SIGNATURE_FILE} com o hash de cada arquivo
  pack <pasta> [--key <arquivo.key>] [--out <arquivo.zip>]
                                      Gera o pacote .zip (assinando antes, com --key) e mostra o SHA-256
                                      e a entrada para o vvpost-registry.json
  verify <pasta|pacote>               Confere a assinatura; sai com 0 se ela for válida, 1 se não houver ou não conferir

Desenvolver um plugin:
  dev [pasta] [--once] [--json -] [--capture <pasta>] [--responses <arquivo.json>] [--browser <executável>]
                                      A cada gravação, relê o manifesto, sobe o main num processo novo como o app e
                                      abre cada página num navegador sem janela com a ponte do app; mostra o que cada
                                      página desenhou (texto, console, erros, chamadas a window.vvpost) e a captura.
                                      Com --json -, uma linha de JSON por rodada; com --once, roda uma vez e sai com
                                      0 ou 1. --responses responde vvpost.request e ctx.http ("GET /jobs": { status, body })

Catálogo de plugins:
  new <pasta> [--id <id>] [--name <nome>] [--author <nome>] [--github <login>] [--license <spdx>] [--json -]
                                      Cria um plugin pelo template: manifesto, um nó de exemplo, testes, README e o CI
                                      que monta como o índice e carrega como o app; sai pronto para o submit
  build [pasta] [--out <pasta>] [--key <arquivo.key>] [--json -]
                                      Monta o plugin como o VVPost monta da fonte (receita none, npm ou bundle), assina
                                      com --key e mostra o artifactSha256 e a versão para o índice
  check-entry <plugins/id.json> [versão...] [--signatures <pasta>] [--json -]
                                      Busca o commit de cada versão, monta e confere hash, manifesto e
                                      assinatura contra a entrada (o CI do índice roda este)
  submit [pasta] --key <arquivo.key> [--github <login>] [--license <spdx>] [--summary <texto>]
         [--index <dono/repo>] [--index-dir <pasta>] [--dry-run] [--json -]
                                      Monta do commit, assina e abre o pull request no índice (vvpost-plugins) pelo
                                      gh, num fork: entrada nova ou a versão no fim, owners e assinatura. Com
                                      --index-dir, só escreve num checkout do índice; com --dry-run, só mostra

Instalar pelo catálogo (fontes em userData/plugins.json, as mesmas da aba Extensões e Plugins):
  search [texto] [--source <nome>] [--json -]
                                      Busca nas fontes ligadas por nome, resumo e o que o plugin contribui
  info <id> [--source <nome>] [--json -]
                                      Versões, permissões, repositório e a fonte de um plugin
  install <id>[@versão] [--source <nome>] [--yes] [--json -]
                                      Busca o commit fixado, monta, confere o hash do índice e a assinatura do
                                      autor e mostra a prévia; só instala com --yes
  install <id>[@versão] <id>... [--file <lista>] [--login] [--source <nome>] [--yes] [--json -]
                                      Uma lista de uma vez (a lista do --file: um id por linha, ou JSON): mostra a
                                      prévia de todos e só instala com --yes e todos prontos. --login liga, para a
                                      próxima subida, o login desta máquina das CLIs de agente que eles trazem
                                      (ex.: vvpost-vvbuilder vvpost-vvbuilder-claude-code vvpost-vvbuilder-codex)
  install --from-lock [--workspace <pasta>] [--yes] [--json -]
                                      Instala exatamente o que o vvpost.plugins.lock.json fixa: a mesma fonte, a versão,
                                      o commit e o SHA-256 do pacote; o que já está igual fica
  settings <id> [chave=valor ...] [--json -]
                                      As configurações do plugin (contributes.settings), nesta máquina; chave= tira o
                                      valor. Arquivo e pasta são caminhos desta máquina
  lock [--workspace <pasta>] [--json -]
                                      Grava o vvpost.plugins.lock.json com a versão, a fonte, o commit e o hash
                                      instalados de cada plugin do vvpost.plugins.json, para o CI instalar o mesmo
  install --detect [pasta] [--yes] [--json -]
                                      Acha a stack do repositório (.csproj, package.json, go.mod, Gemfile...) e
                                      instala os extratores oficiais que faltam; sem eles, o VVPost não lê o código
  sources [list|add <url> [--name <nome>]|remove <nome>|enable <nome>|disable <nome>]
                                      Fontes de índice: a Comunidade vem com o VVPost (só desliga); acrescente um
                                      index.json publicado (https) ou o repositório Git de um índice privado

Índice privado (repositório Git no layout do vvpost-plugins, lido como fonte com as credenciais do git):
  index init [pasta] [--name <nome>] [--json -]
                                      Cria o layout (plugins/, signatures/, readmes/, revoked.json), o README e o CI
                                      que roda o index check em cada PR
  index check [pasta] [--base <ref>] [--all] [--json -]
                                      Confere as entradas e o revoked.json, recusa versão publicada que mudou de commit
                                      ou hash e monta do commit cada versão nova desde --base (todas, com --all)
  index mirror <id>[@versão]... [--index-dir <pasta>] [--from <fonte>] [--json -]
                                      Espelho da Comunidade: copia as versões escolhidas da fonte (a Comunidade,
                                      conferida pela chave da curadoria) com as assinaturas dos autores e os READMEs
  index compat [pasta] [--channel release|next] [--json -]
                                      Matriz de compatibilidade: monta a versão mais nova de cada plugin e carrega num
                                      processo isolado, como o app; o JSON vira o selo "testado com" do índice
`

const pluginHelp = (): string => inLocale(PLUGIN_HELP_PT, PLUGIN_HELP_EN)

const MAX = { maxFiles: 5_000, maxBytes: 100 * 1024 * 1024 }

async function manifestOf(dir: string) {
  const read = await readManifest(dir)
  if ('error' in read) throw new Error(`${dir}: ${read.error}`)
  return read.manifest
}

export async function pluginCommand(
  io: Io,
  args: string[],
  values: {
    key?: string
    out?: string
    json?: string
    signatures?: string
    source?: string
    name?: string
    yes?: boolean
    detect?: boolean
    index?: string
    'index-dir'?: string
    'dry-run'?: boolean
    github?: string
    license?: string
    summary?: string
    workspace?: string
    'from-lock'?: boolean
    file?: string
    login?: boolean
    base?: string
    from?: string
    all?: boolean
    channel?: string
    id?: string
    author?: string
    once?: boolean
    capture?: string
    responses?: string
    browser?: string
  }
): Promise<number> {
  const [sub, target, ...rest] = args
  const path = (p: string) => resolve(io.cwd, p)
  try {
    if (sub === 'keygen') {
      if (!values.out) throw new Error(`keygen: ${t('informe --out <arquivo.key>')}`)
      if (target && target !== 'ml-dsa-65') throw new Error(`keygen: ${t('algoritmo desconhecido: {target} (só ml-dsa-65)', { target })}`)
      const key = generateSigningKey(target === 'ml-dsa-65' ? 'ml-dsa-65' : undefined)
      await writeFile(path(values.out), key.privateKeyPem, { mode: 0o600, flag: 'wx' })
      io.stdout(
        `${t('Chave privada: {file} (guarde fora do repositório)', { file: path(values.out) })}\n` +
          (key.publicKey ? `${t('Chave pública: {key}', { key: key.publicKey })}\n${t('Impressão digital: {fingerprint}', { fingerprint: key.fingerprint })}\n` : '') +
          (key.fingerprintPq ? `${t('Impressão digital ML-DSA-65: {fingerprint}', { fingerprint: key.fingerprintPq })}\n` : '')
      )
      return 0
    }
    if (sub === 'sign' || sub === 'pack') {
      if (!target) throw new Error(`${sub}: ${t('informe a pasta do plugin')}`)
      const dir = path(target)
      const manifest = await manifestOf(dir)
      if (sub === 'sign' && !values.key) throw new Error(`sign: ${t('informe --key <arquivo.key>')}`)
      if (values.key) {
        const signature = await signPluginDir(dir, await readFile(path(values.key), 'utf8'), manifest)
        await writeFile(join(dir, SIGNATURE_FILE), `${JSON.stringify(signature, null, 2)}\n`)
        io.stderr(`${t('Assinado: {plugin}, {n} arquivos', { plugin: `${manifest.id}@${manifest.version}`, n: Object.keys(signature.files).length })}\n`)
      }
      if (sub === 'sign') return 0
      const signed = await verifyPluginDir(dir, manifest)
      if (signed.status === 'invalid') throw new Error(t('a assinatura da pasta não confere ({reason}); assine de novo com --key', { reason: signed.reason }))
      const files = await listPluginFiles(dir)
      if (signed.status === 'valid') files.push(SIGNATURE_FILE)
      const zip = writeZip(await Promise.all(files.map(async (rel) => ({ path: rel, data: await readFile(join(dir, ...rel.split('/'))) }))))
      const out = path(values.out ?? `${manifest.id}-${manifest.version}.zip`)
      await writeFile(out, zip)
      const sha256 = sha256Hex(zip)
      const entry = { version: manifest.version, url: basename(out), sha256, ...(signed.status === 'valid' && { publicKey: signed.publicKey }) }
      io.stdout(
        `${t('Pacote: {file} ({n} arquivos, {kb} KB)', { file: out, n: files.length, kb: Math.max(1, Math.round(zip.length / 1024)) })}\nSHA-256: ${sha256}\n` +
          `${signed.status === 'valid' ? t('Assinatura: {fingerprint}', { fingerprint: signed.fingerprint }) : t('Sem assinatura (use --key)')}\n` +
          (signed.status === 'valid' && signed.fingerprintPq ? `${t('Assinatura ML-DSA-65: {fingerprint}', { fingerprint: signed.fingerprintPq })}\n` : '') +
          `${t('Entrada em plugins[].versions do vvpost-registry.json:')}\n${JSON.stringify(entry, null, 2)}\n`
      )
      return 0
    }
    if (sub === 'build') return await pluginBuild(io, target, values)
    if (sub === 'dev') return await (await import('./plugin-dev')).pluginDev(io, target, values)
    if (sub === 'new') return await (await import('./plugin-new')).pluginNew(io, target, values)
    if (sub === 'index') return await (await import('./plugin-index')).pluginIndexCommand(io, [target, ...rest].filter((a): a is string => !!a), values)
    if (sub === 'check-entry') return await pluginCheckEntry(io, target, rest, values)
    if (sub === 'submit') return await (await import('./plugin-submit')).pluginSubmit(io, target, values)
    if (sub === 'settings') return await pluginCatalogCommand(io, sub, [target, ...rest].filter((a): a is string => !!a), values)
    if (sub === 'search' || sub === 'info' || sub === 'install' || sub === 'sources' || sub === 'lock') {
      // A conta do GitHub entrada no VVPost (vvpost git login) vale para a fonte Git privada e o repositório do plugin.
      await (await import('../workspace/github-account')).applyGitHubAuth().catch(() => undefined)
      return await pluginCatalogCommand(io, sub, target === undefined ? rest : [target, ...rest], values)
    }
    if (sub === 'verify') {
      if (!target) throw new Error(`verify: ${t('informe a pasta ou o pacote')}`)
      const source = path(target)
      let dir = source
      let temp: string | undefined
      if (!(await stat(source)).isDirectory()) {
        temp = await mkdtemp(join(tmpdir(), 'vvpost-plugin-'))
        dir = await extractArchive(source, temp, MAX)
      }
      try {
        const manifest = await manifestOf(dir)
        const check = await verifyPluginDir(dir, manifest)
        if (values.json === '-') io.stdout(`${JSON.stringify({ id: manifest.id, version: manifest.version, ...check })}\n`)
        else if (check.status === 'valid') io.stdout(`${manifest.id}@${manifest.version}: ${t('assinatura válida ({fingerprint})', { fingerprint: check.fingerprint })}\n`)
        else if (check.status === 'unsigned') io.stdout(`${manifest.id}@${manifest.version}: ${t('sem assinatura')}\n`)
        else io.stdout(`${manifest.id}@${manifest.version}: ${t('assinatura inválida: {reason}', { reason: check.reason })}\n`)
        return check.status === 'valid' ? 0 : 1
      } finally {
        if (temp) await rm(temp, { recursive: true, force: true })
      }
    }
    io.stderr(sub ? `vvpost plugin: ${t('subcomando desconhecido "{sub}"', { sub })}\n\n${pluginHelp()}` : pluginHelp())
    return 2
  } catch (err) {
    io.stderr(`vvpost plugin: ${(err as Error).message}\n`)
    return 2
  }
}
