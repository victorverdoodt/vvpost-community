import type { PluginPageEntry } from '@vvpost/core/plugins/manager'
import { t } from '../i18n'
import type { ContainerSetup, PluginKitSource } from './setup'

/**
 * O login das CLIs de agente que os plugins trazem para a imagem de uma página (contributes.kits com clis no kit.json,
 * como as CLIs do VVBuilder): depois de instalar a CLI, o worker usa o login que ela já tem nesta máquina, se a página
 * declara containers.login e a pasta existe na home. É o mesmo .env que a aba Instalação grava, somando às CLIs que já
 * estavam ligadas; quem não entrou ainda fica de fora, com o comando para entrar.
 */

export interface AgentLoginResult {
  /** O plugin da página (o da imagem que recebe os kits). */
  plugin: string
  title: string
  /** As CLIs que os kits trazem, pelo id do login (claude-code, codex...). */
  clis: { id: string; label: string; kit: string; from: string; login: 'shared' | 'found' | 'missing' | 'not-offered' }[]
  /** O que a chamada ligou agora (vazio: nada mudou). */
  shared: string[]
}

type Setup = Pick<ContainerSetup, 'kits' | 'status' | 'login'>

export interface AgentLoginDeps {
  pages(): Promise<PluginPageEntry[]>
  kitsFor(pluginId: string): Promise<PluginKitSource[]>
  setup: Setup
}

/**
 * As CLIs de agente de cada página com login e kits. Com apply, liga o login da máquina das que existem na home e ainda
 * não estavam ligadas; only restringe aos kits destes plugins (os recém-instalados).
 */
export async function agentLogins(deps: AgentLoginDeps, options: { apply?: boolean; only?: readonly string[] } = {}): Promise<AgentLoginResult[]> {
  const out: AgentLoginResult[] = []
  const seen = new Set<string>()
  for (const page of await deps.pages()) {
    const spec = page.containers
    if (!spec?.login || !spec.kits || seen.has(page.pluginId)) continue
    seen.add(page.pluginId)
    const pluginKits = await deps.kitsFor(page.pluginId)
    const kits = await deps.setup.kits(spec, pluginKits)
    const wanted = kits.available.filter((k) => k.plugin && k.chosen && k.clis?.length && (!options.only || options.only.includes(k.plugin.id)))
    if (!wanted.length) continue
    let status = await deps.setup.status(spec)
    const offered = status.login ?? []
    const clis = wanted.flatMap((k) => (k.clis ?? []).map((id) => ({ id, kit: k.id, from: k.plugin!.name })))
    const toShare = clis.filter((c) => offered.some((o) => o.id === c.id && o.found && !o.chosen)).map((c) => c.id)
    let shared: string[] = []
    if (options.apply && toShare.length) {
      const current = offered.filter((o) => o.chosen).map((o) => o.id)
      status = await deps.setup.login(spec, [...new Set([...current, ...toShare])])
      shared = [...new Set(toShare)]
    }
    const now = status.login ?? offered
    out.push({
      plugin: page.pluginId,
      title: page.title,
      clis: clis.map((c) => {
        const o = now.find((x) => x.id === c.id)
        return { ...c, label: o?.label ?? c.id, login: !o ? 'not-offered' : o.chosen ? 'shared' : o.found ? 'found' : 'missing' }
      }),
      shared
    })
  }
  return out
}

/** As linhas para pessoas: cada CLI com o estado do login e, para a que não entrou, o que fazer. */
export function agentLoginText(results: AgentLoginResult[], namespaceOf: (pluginId: string) => string | undefined): string {
  const lines: string[] = []
  for (const r of results) {
    lines.push(t('CLIs de agente de {title}:', { title: r.title }))
    for (const c of r.clis) {
      const state =
        c.login === 'shared'
          ? r.shared.includes(c.id)
            ? t('login desta máquina ligado agora')
            : t('usa o login desta máquina')
          : c.login === 'found'
            ? t('login nesta máquina, não ligado')
            : c.login === 'missing'
              ? t('sem login nesta máquina: entre uma vez na CLI e rode de novo com --login, ou crie a conta em Contas e regras')
              : t('a página não oferece o login desta CLI: crie a conta em Contas e regras')
      lines.push(`  ${c.label.padEnd(28)} ${state}`)
    }
    const ns = namespaceOf(r.plugin)
    if (ns) lines.push(t('Vale na próxima subida: vvpost {namespace} containers up', { namespace: ns }))
  }
  return lines.length ? `${lines.join('\n')}\n` : ''
}
