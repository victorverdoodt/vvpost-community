import { access, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import type { PluginPageEntry } from '@vvpost/core/plugins/manager'
import type { ContainerKits, ContainerSetup, ContainerStatus, PluginKitSource } from '../containers/setup'
import type { RuntimeReport } from '../containers/runtime'
import { t } from '../i18n'

/**
 * `vvpost <namespace> containers ...`: a instalação de uma página com containers no manifesto (a aba Instalação do app),
 * pelo terminal. É o mesmo src/main/containers do app, com a mesma pasta de estado (<userData>/containers): subir pela
 * CLI e abrir o app mostram a mesma instalação. O plugin não roda nada aqui: o host lê o Compose de dentro da pasta dele.
 */
export const CONTAINER_OPS = ['status', 'up', 'stop', 'down', 'connect', 'kits', 'login'] as const
export type ContainerCliOp = (typeof CONTAINER_OPS)[number]

export interface ContainerCliDeps {
  userData: string
  env: NodeJS.ProcessEnv
  /** Para os testes: o setup e a detecção no lugar dos de verdade. */
  setup?: Pick<ContainerSetup, 'status' | 'up' | 'stop' | 'down' | 'settle' | 'kits' | 'kitsSource' | 'kitsChoose' | 'login'>
  detect?: () => Promise<RuntimeReport>
  /** Os kits que plugins instalados trazem para esta imagem (contributes.kits). */
  pluginKits?: PluginKitSource[]
}

export function containersHelp(namespace: string, page: PluginPageEntry): string {
  const spec = page.containers!
  return [
    t('vvpost {namespace} containers: a instalação de {title} no Docker desta máquina (projeto {project})', { namespace, title: page.title, project: spec.project }),
    '',
    t('  status              O runtime, os serviços e o endereço'),
    t('  up                  Baixa as imagens e sobe ({images})', { images: spec.images.join(', ') }),
    t('  stop                Para os contêineres (os dados ficam)'),
    t('  down                Remove os contêineres e a rede (os volumes ficam)'),
    ...(page.connector ? [t('  connect [--url <u>] Cria o conector {connector} no workspace, para esta instalação ou outro endereço', { connector: page.connector })] : []),
    ...(spec.kits
      ? [
          t('  kits                Os kits da pasta escolhida, montados por cima de {image}', { image: spec.kits.base }),
          t('    --source <pasta>  A pasta com kits/<id>/kit.json e Dockerfile (--clear esquece a pasta)'),
          t('    --use <a,b>       Os kits que a próxima subida monta (--none volta à imagem como veio)')
        ]
      : []),
    ...(spec.login
      ? [
          t('  login               As CLIs cujo login desta máquina o worker usa ({list})', { list: spec.login.options.map((o) => o.id).join(', ') }),
          t('    --use <a,b>       Liga o login destas CLIs (só as que têm login nesta máquina); --none desliga'),
          t('    --agents          Liga o das CLIs de agente que os plugins instalados trazem')
        ]
      : []),
    ''
  ].join('\n')
}

/** O setup e a detecção do runtime, os de verdade ou os dos testes (deps.setup, deps.detect). */
export async function containerTools(deps: ContainerCliDeps) {
  if (deps.setup && deps.detect) return { setup: deps.setup, detect: deps.detect }
  const [runtime, setupMod] = await Promise.all([import('../containers/runtime'), import('../containers/setup')])
  const home = homedir()
  const exists = (path: string) => access(path).then(() => true, () => false)
  const detect = () =>
    runtime.detectRuntime({
      platform: process.platform,
      env: deps.env,
      home,
      exists,
      readText: (path) => readFile(path, 'utf8').catch(() => null),
      get: (host, path) => runtime.dockerGet(host, path),
      run: async (file, args, env) => {
        const out = await setupMod.execFile(file, args, env)
        return out.code === 0 ? out.stdout : null
      }
    })
  const setup = new setupMod.ContainerSetup({ stateDir: join(deps.userData, 'containers'), detect, home, exists, env: deps.env })
  return { setup, detect }
}

export function statusText(status: ContainerStatus, report: RuntimeReport | null): string {
  const lines: string[] = []
  if (report) {
    if (report.runtime) lines.push(t('Runtime: {name} {version} ({host})', { name: report.runtime.name, version: report.runtime.version, host: report.runtime.host }))
    if (report.problem) lines.push(`${report.problem.message}${report.problem.hint ? ` ${report.problem.hint}` : ''}`)
  }
  lines.push(t('Projeto {project}: {state}', { project: status.project, state: status.configured ? (status.url ? status.url : t('configurado')) : t('nunca subiu') }))
  for (const s of status.services) lines.push(`  ${s.name.padEnd(24)} ${s.state}${s.health ? ` (${s.health})` : ''}`)
  if (status.op) lines.push(t('Última operação: {kind} {state}{error}', { kind: status.op.kind, state: status.op.running ? t('em andamento') : t('terminou'), error: status.op.error ? `: ${status.op.error}` : '' }))
  return `${lines.join('\n')}\n`
}

export function kitsText(kits: ContainerKits): string {
  const lines = [t('Base: {image}', { image: kits.base }), t('Pasta: {folder}', { folder: kits.source ?? t('nenhuma (use --source <pasta>)') })]
  for (const k of kits.available) lines.push(`  [${k.chosen ? 'x' : ' '}] ${k.id.padEnd(16)} ${k.name}${k.version ? ` ${k.version}` : ''}${k.tools.length ? ` (${k.tools.join(', ')})` : ''}${k.plugin ? ` ${t('do plugin {name}', { name: k.plugin.name })}` : ''}`)
  if (kits.image) lines.push(t('Montada: {image} ({kits})', { image: kits.image, kits: kits.built.join(', ') }))
  if (kits.chosen.join(',') !== kits.built.join(',')) lines.push(t('A escolha vale na próxima subida (up).'))
  for (const p of kits.problems) lines.push(`! ${p}`)
  return `${lines.join('\n')}\n`
}

/** vvpost <namespace> containers kits: lista, grava a pasta (--source, --clear) e a escolha (--use, --none). */
export async function kitsCommand(
  page: PluginPageEntry,
  options: { source?: string; clear?: boolean; use?: string[] },
  io: { stdout(s: string): void; stderr(s: string): void },
  deps: ContainerCliDeps,
  json: boolean
): Promise<{ code: number; kits?: ContainerKits }> {
  const spec = page.containers!
  if (!spec.kits) {
    io.stderr(t('O manifesto não declara kits: a imagem sobe como veio.') + '\n')
    return { code: 2 }
  }
  const { setup } = await containerTools(deps)
  const plugins = deps.pluginKits ?? []
  let kits = options.clear ? await setup.kitsSource(spec, null, plugins) : options.source ? await setup.kitsSource(spec, resolve(options.source), plugins) : await setup.kits(spec, plugins)
  if (options.use) kits = await setup.kitsChoose(spec, options.use, plugins)
  io.stdout(json ? `${JSON.stringify(kits, null, 2)}\n` : kitsText(kits))
  return { code: 0, kits }
}

/**
 * vvpost <namespace> containers login: lista as CLIs que a página oferece (achada na home, ligada); --use grava a
 * escolha (--none desliga) e --agents soma as CLIs de agente dos kits dos plugins instalados que têm login aqui.
 */
export async function loginCommand(
  page: PluginPageEntry,
  options: { use?: string[]; agents?: boolean },
  io: { stdout(s: string): void; stderr(s: string): void },
  deps: ContainerCliDeps,
  json: boolean
): Promise<{ code: number; status?: ContainerStatus }> {
  const spec = page.containers!
  if (!spec.login) {
    io.stderr(t('O manifesto não declara login: as CLIs da máquina ficam de fora.') + '\n')
    return { code: 2 }
  }
  const { setup } = await containerTools(deps)
  if (options.agents) {
    const { agentLogins } = await import('../containers/agents')
    await agentLogins({ pages: async () => [page], kitsFor: async () => deps.pluginKits ?? [], setup }, { apply: true })
  }
  const status = options.use ? await setup.login(spec, options.use) : await setup.status(spec)
  const login = status.login ?? []
  if (json) io.stdout(`${JSON.stringify(login, null, 2)}\n`)
  else
    io.stdout(
      login.map((o) => `${o.id.padEnd(16)} ${o.label.padEnd(28)} ${o.chosen ? t('ligado') : o.found ? t('login nesta máquina') : t('sem login nesta máquina')}`).join('\n') +
        `\n${options.use || options.agents ? t('Vale na próxima subida (up).') + '\n' : ''}`
    )
  return { code: 0, status }
}

/** O runtime e a instalação da página agora: o status da CLI e da ferramenta <namespace>_containers_status do MCP. */
export async function containersStatus(page: PluginPageEntry, deps: ContainerCliDeps): Promise<{ runtime: RuntimeReport; status: ContainerStatus }> {
  const { setup, detect } = await containerTools(deps)
  const runtime = await detect()
  return { runtime, status: await setup.status(page.containers!, runtime) }
}

/** Roda a operação; up, stop e down esperam o fim mostrando o progresso no stderr. */
export async function containersCommand(
  page: PluginPageEntry,
  compose: () => Promise<string>,
  op: string,
  io: { stdout(s: string): void; stderr(s: string): void },
  deps: ContainerCliDeps,
  json: boolean
): Promise<{ code: number; status?: ContainerStatus }> {
  const spec = page.containers!
  if (!(CONTAINER_OPS as readonly string[]).includes(op)) {
    io.stderr(t('operação desconhecida "{op}" (use {ops})', { op, ops: CONTAINER_OPS.join(', ') }) + '\n')
    return { code: 2 }
  }
  if (op === 'status') {
    const { runtime: report, status } = await containersStatus(page, deps)
    io.stdout(json ? `${JSON.stringify({ runtime: report, status }, null, 2)}\n` : statusText(status, report))
    return { code: 0, status }
  }
  if (op === 'kits') return kitsCommand(page, {}, io, deps, json)
  if (op === 'login') return loginCommand(page, {}, io, deps, json)
  const { setup, detect } = await containerTools(deps)
  // connect só pergunta o endereço: quem grava o conector é o plugin-commands.ts, que carrega o workspace.
  if (op === 'connect') return { code: 0, status: await setup.status(spec) }
  const report = await detect()
  if (report.problem || !report.runtime) {
    io.stderr(`${report.problem?.message ?? t('Nenhum runtime de contêineres achado.')}${report.problem?.hint ? `\n${report.problem.hint}` : ''}\n`)
    return { code: 2 }
  }
  const started = op === 'up' ? await setup.up(spec, await compose(), deps.pluginKits ?? []) : op === 'stop' ? await setup.stop(spec) : await setup.down(spec)
  let shown = 0
  let step = ''
  let current = started.op
  for (;;) {
    const lines = current?.lines ?? []
    // As linhas ficam num anel de 200: mostra só as novas.
    for (const line of lines.slice(shown)) io.stderr(`  ${line}\n`)
    shown = lines.length
    if (current && current.step !== step) {
      step = current.step
      io.stderr(`» ${step}\n`)
    }
    if (!current?.running) break
    current = await setup.settle(spec.project, 1000)
  }
  const status = await setup.status(spec, report)
  if (current?.error) {
    io.stderr(`${current.error}\n`)
    return { code: 1, status }
  }
  io.stdout(json ? `${JSON.stringify(status, null, 2)}\n` : statusText(status, null))
  return { code: 0, status }
}
