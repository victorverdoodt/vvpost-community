import {
  Copy,
  CopyPlus,
  Download,
  FlaskConical,
  FolderOpen,
  GitBranchPlus,
  KeyRound,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  SquarePlus,
  Terminal,
  Trash2,
  Zap
} from 'lucide-react'
import type { ProjectEdit, RegistryConnector, RegistryEndpoint } from '@shared/ipc'
import type { Connector } from '@vvpost/schemas'
import { formatShortcut, separator, Shortcut, useToast, usePromptDialog, type ContextMenuEntries } from '../../design-system'
import { copyName, freeId } from '../../lib/clipboard'
import { navigate } from '../../lib/navigate'
import { openInQuickRequest } from '../../lib/open-request'
import { toCode } from '../../lib/request-code'
import { docsMenuItems } from '../docs/open'
import { t } from '../../i18n'

const icon = { size: 14, 'aria-hidden': true } as const
const CONNECTOR_ID = /^[a-z0-9]+([._-][a-z0-9]+)*$/

/** Id livre para a cópia de um conector: connector.users → connector.users-copia (-2, -3...). */
function copyConnectorId(id: string, taken: ReadonlySet<string>): string {
  let next = `${id}-copia`
  for (let i = 2; taken.has(next); i++) next = `${id}-copia-${i}`
  return next
}

/**
 * Menus de contexto do Catálogo: projeto, conector, endpoint e request (cenário). As
 * mudanças passam pela camada em lote (editProject), as de nome pelo editor do conector.
 */
export function useCatalogMenus(props: {
  connectors: RegistryConnector[]
  reload: () => void
  onSelect: (connectorId: string) => void
  onEdit: (connectorId: string) => void
  onCreate: () => void
}) {
  const toast = useToast()
  const dialog = usePromptDialog()
  const ids = new Set(props.connectors.map((c) => c.id))

  const apply = async (ops: ProjectEdit[], done: string) => {
    const r = await window.vvpost.editProject(ops)
    if (!r.ok) {
      toast(r.message, 'danger')
      return false
    }
    props.reload()
    toast(done, 'success')
    return true
  }
  const copy = (text: string, what: string) =>
    void navigator.clipboard.writeText(text).then(() => toast(t('{what} na área de transferência.', { what }), 'success'))
  const reveal = (path: string) =>
    void window.vvpost.revealInFolder({ workspacePath: path }).then((r) => !r.ok && toast(r.message, 'danger'))

  /** O arquivo do conector como está no disco (para duplicar e editar um endpoint). */
  const source = async (connectorId: string) => {
    const r = await window.vvpost.readConnector(connectorId)
    if (!r.ok) toast(r.message, 'danger')
    return r.ok ? r.value : null
  }

  const endpointCurl = (e: RegistryEndpoint) =>
    toCode('curl', { method: e.method, url: e.url ?? e.path, headers: e.headers, ...(e.body && { body: e.body }) })

  const openEndpoint = (c: RegistryConnector, e: RegistryEndpoint) =>
    openInQuickRequest({
      method: e.method,
      url: e.path,
      headers: e.headers,
      body: e.body ?? '',
      connectorId: c.id,
      environmentId: null,
      endpointId: e.id
    })

  const projectEntries = (dir: string): ContextMenuEntries => [
    { id: 'new-connector', label: t('Novo conector'), icon: <Plus {...icon} />, run: props.onCreate },
    { id: 'reload', label: t('Recarregar'), icon: <RefreshCw {...icon} />, run: props.reload },
    { id: 'reveal', label: t('Revelar a pasta'), icon: <FolderOpen {...icon} />, shortcut: Shortcut.reveal, run: () => reveal('') },
    { id: 'export', label: t('Exportar o projeto…'), icon: <Download {...icon} />, run: () => navigate({ module: 'import-export' }) },
    { id: 'copy-dir', label: t('Copiar o caminho da pasta'), icon: <Copy {...icon} />, run: () => copy(dir, t('Caminho copiado')) },
    separator,
    ...docsMenuItems({ kind: 'project' })
  ]

  const connectorEntries = (c: RegistryConnector): ContextMenuEntries => [
    { id: 'edit', label: t('Editar'), icon: <Pencil {...icon} />, run: () => props.onEdit(c.id) },
    {
      id: 'quick',
      label: t('Abrir no Quick Request'),
      icon: <Zap {...icon} />,
      shortcut: Shortcut.openInNewTab,
      disabled: !!c.error,
      run: () =>
        openInQuickRequest({ method: 'GET', url: '', headers: [], body: '', connectorId: c.id, environmentId: null })
    },
    {
      id: 'tests',
      label: t('Abrir os cenários em Tests'),
      icon: <FlaskConical {...icon} />,
      run: () => navigate({ module: 'scenarios', connectorId: c.id })
    },
    ...(c.source
      ? [
          {
            id: 'reimport-spec',
            label: t('Reimportar a spec OpenAPI'),
            icon: <RefreshCw {...icon} />,
            keywords: ['openapi', 'swagger', 'sincronizar', 'atualizar'],
            run: () => navigate({ module: 'import-export', reimportConnectorId: c.id })
          }
        ]
      : []),
    separator,
    {
      id: 'new-child',
      label: t('Novo conector filho'),
      icon: <GitBranchPlus {...icon} />,
      run: async () => {
        const id = await dialog.prompt({
          title: t('Novo conector que herda de {name}', { name: c.name }),
          label: t('Id do conector'),
          initial: copyConnectorId(c.id, ids).replace(/-copia(-\d+)?$/, '.filho'),
          confirmLabel: t('Criar'),
          validate: (v) => (!CONNECTOR_ID.test(v) ? t('Use minúsculas, números, ponto, - e _.') : ids.has(v) ? t('Já existe um conector com esse id.') : undefined)
        })
        if (!id) return
        const connector: Connector = { id, name: `${c.name} (filho)`, version: '1.0.0', extends: c.id, endpoints: [] }
        if (await apply([{ op: 'upsertConnector', connector }], `Conector ${id} criado.`)) props.onEdit(id)
      }
    },
    {
      id: 'duplicate',
      label: t('Duplicar'),
      icon: <CopyPlus {...icon} />,
      shortcut: Shortcut.duplicate,
      run: async () => {
        const src = await source(c.id)
        if (!src) return
        const id = copyConnectorId(c.id, ids)
        const connector = { ...structuredClone(src.connector), id, name: copyName(c.name, props.connectors.map((x) => x.name)) }
        if (await apply([{ op: 'upsertConnector', connector }], `Conector duplicado como ${id}.`)) props.onSelect(id)
      }
    },
    {
      id: 'rename',
      label: t('Renomear…'),
      icon: <Pencil {...icon} />,
      shortcut: Shortcut.rename,
      run: async () => {
        const name = await dialog.prompt({ title: t('Renomear {name}', { name: c.name }), label: t('Nome'), initial: c.name })
        if (!name || name === c.name) return
        const src = await source(c.id)
        if (!src) return
        const r = await window.vvpost.saveConnector({ ...src.connector, name }, src.file, src.version)
        if (!r.ok) return toast(r.message, 'danger')
        props.reload()
        toast(t('Conector renomeado para {name}.', { name }), 'success')
      }
    },
    {
      id: 'move-id',
      label: t('Trocar o id…'),
      icon: <Pencil {...icon} />,
      run: async () => {
        const newId = await dialog.prompt({
          title: t('Trocar o id de {name}', { name: c.name }),
          message: t('Os filhos (extends) e os nós dos fluxos que usam o conector são atualizados juntos.'),
          label: t('Id'),
          initial: c.id,
          validate: (v) =>
            !CONNECTOR_ID.test(v) ? t('Use minúsculas, números, ponto, - e _.') : v !== c.id && ids.has(v) ? t('Já existe um conector com esse id.') : undefined
        })
        if (!newId || newId === c.id) return
        if (await apply([{ op: 'moveConnector', id: c.id, newId }], t('Id trocado para {newId}.', { newId }))) props.onSelect(newId)
      }
    },
    {
      id: 'clear-token',
      label: t('Limpar o token em cache'),
      icon: <KeyRound {...icon} />,
      disabled: !c.resolved?.auth,
      run: () => void window.vvpost.clearAuthCache(c.id).then(() => toast(t('Token de {name} descartado; o próximo envio faz login de novo.', { name: c.name }), 'success'))
    },
    separator,
    { id: 'copy-id', label: t('Copiar o id'), icon: <Copy {...icon} />, shortcut: Shortcut.copy, run: () => copy(c.id, t('Id copiado')) },
    { id: 'reveal', label: t('Revelar o arquivo'), icon: <FolderOpen {...icon} />, shortcut: Shortcut.reveal, run: () => reveal(c.file) },
    separator,
    {
      id: 'delete',
      label: t('Excluir…'),
      icon: <Trash2 {...icon} />,
      shortcut: Shortcut.remove,
      danger: true,
      run: async () => {
        if (c.children.length) {
          return toast(t('{name} tem filhos ({children}): exclua ou mova os filhos antes.', { name: c.name, children: c.children.join(', ') }), 'warning')
        }
        const ok = await dialog.confirm({
          title: t('Excluir o conector {name}?', { name: c.name }),
          message: t('O arquivo {file} (e a documentação .md ao lado) é apagado do workspace. Dá para recuperar pelo Git.', { file: c.file }),
          confirmLabel: t('Excluir'),
          danger: true
        })
        if (ok) await apply([{ op: 'deleteConnector', id: c.id }], t('Conector {name} excluído.', { name: c.name }))
      }
    },
    separator,
    ...docsMenuItems({ kind: 'connector', connectorId: c.id })
  ]

  const endpointEntries = (c: RegistryConnector, e: RegistryEndpoint): ContextMenuEntries => [
    { id: 'quick', label: t('Abrir no Quick Request'), icon: <SquarePlus {...icon} />, shortcut: Shortcut.openInNewTab, run: () => openEndpoint(c, e) },
    {
      id: 'run',
      label: t('Executar os cenários'),
      icon: <Play {...icon} />,
      disabled: !e.scenarios.length,
      run: () => navigate({ module: 'scenarios', connectorId: c.id, endpointId: e.id, action: 'run' })
    },
    {
      id: 'new-scenario',
      label: t('Novo cenário'),
      icon: <FlaskConical {...icon} />,
      run: () => navigate({ module: 'scenarios', connectorId: c.id, endpointId: e.id, action: 'new' })
    },
    separator,
    {
      id: 'duplicate',
      label: t('Duplicar'),
      icon: <CopyPlus {...icon} />,
      shortcut: Shortcut.duplicate,
      run: async () => {
        const src = await source(c.id)
        const original = src?.connector.endpoints?.find((x) => x.id === e.id)
        if (!src || !original) return
        const taken = (src.connector.endpoints ?? []).map((x) => x.id)
        const endpoint = { ...structuredClone(original), id: freeId(`${e.id}-copia`, taken), name: copyName(e.name, (src.connector.endpoints ?? []).map((x) => x.name)) }
        const index = (src.connector.endpoints ?? []).findIndex((x) => x.id === e.id) + 1
        await apply([{ op: 'upsertEndpoint', connectorId: c.id, endpoint, index }], `Endpoint duplicado como ${endpoint.id}.`)
      }
    },
    {
      id: 'rename',
      label: t('Renomear…'),
      icon: <Pencil {...icon} />,
      shortcut: Shortcut.rename,
      run: async () => {
        const name = await dialog.prompt({ title: t('Renomear {name}', { name: e.name }), label: t('Nome'), initial: e.name })
        if (!name || name === e.name) return
        const src = await source(c.id)
        const original = src?.connector.endpoints?.find((x) => x.id === e.id)
        if (!original) return
        const { scenarios: _keep, ...rest } = original
        await apply([{ op: 'upsertEndpoint', connectorId: c.id, endpoint: { ...rest, name } }], t('Endpoint renomeado para {name}.', { name }))
      }
    },
    separator,
    { id: 'copy-curl', label: t('Copiar como cURL'), icon: <Terminal {...icon} />, shortcut: Shortcut.copyAsCurl, run: () => copy(endpointCurl(e), t('cURL copiado (sem a auth do conector)')) },
    { id: 'copy-path', label: t('Copiar o caminho'), icon: <Copy {...icon} />, shortcut: Shortcut.copy, run: () => copy(e.path, t('Caminho copiado')) },
    { id: 'copy-id', label: t('Copiar o id'), run: () => copy(e.id, t('Id copiado')) },
    separator,
    {
      id: 'delete',
      label: t('Excluir…'),
      icon: <Trash2 {...icon} />,
      shortcut: Shortcut.remove,
      danger: true,
      run: async () => {
        const ok = await dialog.confirm({
          title: t('Excluir o endpoint {name}?', { name: e.name }),
          message: e.scenarios.length ? t('Os {length} cenários dele vão junto.', { length: e.scenarios.length }) : undefined,
          confirmLabel: t('Excluir'),
          danger: true
        })
        if (ok) await apply([{ op: 'deleteEndpoint', connectorId: c.id, endpointId: e.id }], t('Endpoint {name} excluído.', { name: e.name }))
      }
    },
    separator,
    ...docsMenuItems({ kind: 'endpoint', connectorId: c.id, endpointId: e.id })
  ]

  const scenarioEntries = (c: RegistryConnector, e: RegistryEndpoint, s: { id: string; name: string }): ContextMenuEntries =>
    scenarioMenu({
      connectorId: c.id,
      endpointId: e.id,
      scenario: s,
      apply,
      dialog,
      openInQuick: () => openEndpoint(c, e),
      copyCurl: () => copy(endpointCurl(e), t('cURL do endpoint copiado')),
      onEdit: () => navigate({ module: 'scenarios', connectorId: c.id, endpointId: e.id, scenarioId: s.id, action: 'edit' }),
      onRun: () => navigate({ module: 'scenarios', connectorId: c.id, endpointId: e.id, scenarioId: s.id, action: 'run' })
    })

  return { projectEntries, connectorEntries, endpointEntries, scenarioEntries, dialog: dialog.element }
}

/** Itens de um cenário (request): no Catálogo e nos Tests. */
export function scenarioMenu(p: {
  connectorId: string
  endpointId: string
  scenario: { id: string; name: string }
  apply: (ops: ProjectEdit[], done: string) => Promise<boolean>
  dialog: ReturnType<typeof usePromptDialog>
  openInQuick: () => void
  copyCurl: () => void
  onEdit: () => void
  onRun: () => void
}): ContextMenuEntries {
  const { connectorId, endpointId, scenario: s } = p
  const original = async () => {
    const r = await window.vvpost.readConnector(connectorId)
    const endpoint = r.ok ? r.value.connector.endpoints?.find((x) => x.id === endpointId) : undefined
    return endpoint ? { endpoint, scenario: endpoint.scenarios?.find((x) => x.id === s.id) } : null
  }
  return [
    { id: 'run', label: t('Executar'), icon: <Play {...icon} />, hint: formatShortcut(Shortcut.run), keywords: ['testar', 'cenario', 'rodar'], run: p.onRun },
    { id: 'edit', label: t('Editar'), icon: <Pencil {...icon} />, run: p.onEdit },
    { id: 'quick', label: t('Abrir o endpoint no Quick Request'), icon: <SquarePlus {...icon} />, shortcut: Shortcut.openInNewTab, run: p.openInQuick },
    { id: 'copy-curl', label: t('Copiar como cURL'), icon: <Terminal {...icon} />, shortcut: Shortcut.copyAsCurl, run: p.copyCurl },
    separator,
    {
      id: 'duplicate',
      label: t('Duplicar'),
      icon: <CopyPlus {...icon} />,
      shortcut: Shortcut.duplicate,
      run: async () => {
        const found = await original()
        if (!found?.scenario) return
        const all = found.endpoint.scenarios ?? []
        const scenario = { ...structuredClone(found.scenario), id: freeId(`${s.id}-copia`, all.map((x) => x.id)), name: copyName(s.name, all.map((x) => x.name)) }
        await p.apply([{ op: 'upsertScenario', connectorId, endpointId, scenario }], t('Cenário duplicado como {id}.', { id: scenario.id }))
      }
    },
    {
      id: 'rename',
      label: t('Renomear…'),
      icon: <Pencil {...icon} />,
      shortcut: Shortcut.rename,
      run: async () => {
        const name = await p.dialog.prompt({ title: t('Renomear {name}', { name: s.name }), label: t('Nome'), initial: s.name })
        if (!name || name === s.name) return
        const found = await original()
        if (!found?.scenario) return
        await p.apply([{ op: 'upsertScenario', connectorId, endpointId, scenario: { ...found.scenario, name } }], t('Cenário renomeado para {name}.', { name }))
      }
    },
    {
      id: 'delete',
      label: t('Excluir…'),
      icon: <Trash2 {...icon} />,
      shortcut: Shortcut.remove,
      danger: true,
      run: async () => {
        const ok = await p.dialog.confirm({ title: t('Excluir o cenário {name}?', { name: s.name }), confirmLabel: t('Excluir'), danger: true })
        if (ok) await p.apply([{ op: 'deleteScenario', connectorId, endpointId, scenarioId: s.id }], t('Cenário {name} excluído.', { name: s.name }))
      }
    },
    separator,
    ...docsMenuItems({ kind: 'request', connectorId, endpointId, scenarioId: s.id })
  ]
}

