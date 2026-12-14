import { access, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { PluginPageEntry } from '@vvpost/core/plugins/manager'
import type { ContainerSetup, ContainerStatus } from '../containers/setup'
import type { RuntimeReport } from '../containers/runtime'
import { t } from '../i18n'

/**
 * `vvpost <namespace> containers ...`: a instalação de uma página com containers no manifesto (a aba Instalação do app),
 * pelo terminal. É o mesmo src/main/containers do app, com a mesma pasta de estado (<userData>/containers): subir pela
 * CLI e abrir o app mostram a mesma instalação. O plugin não roda nada aqui: o host lê o Compose de dentro da pasta dele.
 */
export const CONTAINER_OPS = ['status', 'up', 'stop', 'down', 'connect'] as const
export type ContainerCliOp = (typeof CONTAINER_OPS)[number]

export interface ContainerCliDeps {
  userData: string
  env: NodeJS.ProcessEnv
  /** Para os testes: o setup e a detecção no lugar dos de verdade. */
  setup?: Pick<ContainerSetup, 'status' | 'up' | 'stop' | 'down' | 'settle'>
  detect?: () => Promise<RuntimeReport>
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
    ''
  ].join('\n')
}

async function tools(deps: ContainerCliDeps) {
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

/** O runtime e a instalação da página agora: o status da CLI e da ferramenta <namespace>_containers_status do MCP. */
export async function containersStatus(page: PluginPageEntry, deps: ContainerCliDeps): Promise<{ runtime: RuntimeReport; status: ContainerStatus }> {
  const { setup, detect } = await tools(deps)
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
  const { setup, detect } = await tools(deps)
  // connect só pergunta o endereço: quem grava o conector é o plugin-commands.ts, que carrega o workspace.
  if (op === 'connect') return { code: 0, status: await setup.status(spec) }
  const report = await detect()
  if (report.problem || !report.runtime) {
    io.stderr(`${report.problem?.message ?? t('Nenhum runtime de contêineres achado.')}${report.problem?.hint ? `\n${report.problem.hint}` : ''}\n`)
    return { code: 2 }
  }
  const started = op === 'up' ? await setup.up(spec, await compose()) : op === 'stop' ? await setup.stop(spec) : await setup.down(spec)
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
