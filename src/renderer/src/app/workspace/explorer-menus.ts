import { createElement } from 'react'
import {
  ArrowRightLeft,
  BookOpen,
  Boxes,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  Database,
  FlaskConical,
  FolderOpen,
  KeyRound,
  Languages,
  Network,
  Pencil,
  Play,
  RefreshCw,
  Route,
  ScrollText,
  Shapes,
  SquarePlus,
  Trash2,
  Workflow,
  Zap,
  type LucideIcon
} from 'lucide-react'
import type { CatalogConnector, ProjectEdit } from '@shared/ipc'
import { separator, type ContextMenuEntries, type ContextMenuItem } from '../../design-system/navigation/menu-entries'
import { Shortcut } from '../../design-system/navigation/shortcuts'
import type { NavigateTarget } from '../../lib/navigate'
import type { OpenRequest } from '../../lib/open-request'
import { docsMenuItems } from '../../modules/docs/open'
import { openDoc } from './docs'
import { parseTranslation } from '@vvpost/core/docs/languages'
import { t } from '../../i18n'

// Menus de contexto (botão direito, Shift+F10) das linhas do explorador. Sem estado: o
// Explorer passa as ações (deps), e os testes conferem os itens sem montar a árvore.

const ic = (I: LucideIcon) => createElement(I, { size: 14, 'aria-hidden': true })

type Endpoint = CatalogConnector['endpoints'][number]

export interface ExplorerMenuDeps {
  navigate: (target: NavigateTarget) => void
  openQuick: (request: OpenRequest) => void
  copy: (text: string, what: string) => void
  /** Caminho relativo ao workspace. */
  reveal: (path: string) => void
  /** Confirma e aplica a exclusão pela camada em lote (editProject). */
  remove: (what: { title: string; message?: string; ops: ProjectEdit[]; done: string }) => void
  /** Pede o novo nome e renomeia (ou move) o .md/.mmd. */
  renameFile: (file: string) => void
  /** Confirma e exclui o .md/.mmd. */
  removeFile: (file: string) => void
  /** Pede o idioma e cria a tradução do .md/.mmd (pagina.en.md). */
  translateFile: (file: string) => void
  /** Criar um item novo do tipo (direto no editor, ou no passo do modal Novo que pede o nome). */
  create: (kind: NewKind) => void
}

/** O que dá para criar pelo menu de uma seção. */
export type NewKind = 'log' | 'request' | 'query' | 'database' | 'connector' | 'endpoint' | 'scenario' | 'flow' | 'environment' | 'markdown' | 'diagram'

const open = (run: () => void): ContextMenuItem => ({ id: 'open', label: t('Abrir'), run })
const copyItem = (id: string, label: string, text: string, done: string, d: ExplorerMenuDeps, shortcut?: string): ContextMenuItem => ({
  id,
  label,
  icon: ic(Copy),
  ...(shortcut && { shortcut }),
  run: () => d.copy(text, done)
})
const revealItem = (path: string, d: ExplorerMenuDeps): ContextMenuItem => ({
  id: 'reveal',
  label: t('Revelar o arquivo'),
  icon: ic(FolderOpen),
  shortcut: Shortcut.reveal,
  run: () => d.reveal(path)
})
const deleteItem = (run: () => void): ContextMenuItem => ({ id: 'delete', label: t('Excluir…'), icon: ic(Trash2), danger: true, shortcut: Shortcut.remove, run })

export function connectorMenu(c: CatalogConnector, onOpen: () => void, d: ExplorerMenuDeps): ContextMenuEntries {
  const editable = !c.shared && !c.asFlow
  return [
    open(onOpen),
    { id: 'catalog', label: t('Abrir no Catálogo'), icon: ic(Network), run: () => d.navigate({ module: 'catalog', connectorId: c.id }) },
    {
      id: 'quick',
      label: t('Nova requisição no conector'),
      icon: ic(Zap),
      disabled: !!c.error,
      run: () => d.openQuick({ method: 'GET', url: '', headers: [], body: '', connectorId: c.id, environmentId: null })
    },
    { id: 'tests', label: t('Abrir os cenários em Tests'), icon: ic(FlaskConical), run: () => d.navigate({ module: 'scenarios', connectorId: c.id }) },
    separator,
    copyItem('copy-id', t('Copiar o id'), c.id, t('Id copiado'), d, Shortcut.copy),
    !!c.file && !c.shared && revealItem(c.file, d),
    separator,
    editable &&
      deleteItem(() =>
        d.remove({
          title: t('Excluir o conector {name}?', { name: c.name }),
          message: t('O arquivo {x1} (e a documentação .md ao lado) é apagado do workspace. Dá para recuperar pelo Git.', { x1: c.file ?? c.id }),
          ops: [{ op: 'deleteConnector', id: c.id }],
          done: t('Conector {name} excluído.', { name: c.name })
        })
      ),
    separator,
    ...(c.shared ? [] : docsMenuItems({ kind: 'connector', connectorId: c.id }))
  ]
}

/** `flowId`: o fluxo de requisição que define o endpoint, quando ele vem de um fluxo. */
export function endpointMenu(c: CatalogConnector, e: Endpoint, onOpen: () => void, d: ExplorerMenuDeps, flowId?: string): ContextMenuEntries {
  const file = e.flowFile ?? c.file
  return [
    open(onOpen),
    {
      id: 'quick',
      label: t('Abrir no Quick Request'),
      icon: ic(SquarePlus),
      run: () => d.openQuick({ method: e.method, url: e.path, headers: [], body: '', connectorId: c.id, environmentId: null, endpointId: e.id })
    },
    !c.shared && { id: 'catalog', label: t('Abrir no Catálogo'), icon: ic(Network), run: () => d.navigate({ module: 'catalog', connectorId: c.id, endpointId: e.id }) },
    {
      id: 'run',
      label: t('Executar os cenários'),
      icon: ic(Play),
      disabled: !e.scenarios.length,
      run: () => d.navigate({ module: 'scenarios', connectorId: c.id, endpointId: e.id, action: 'run' })
    },
    !c.shared && {
      id: 'new-scenario',
      label: t('Novo cenário'),
      icon: ic(FlaskConical),
      run: () => d.navigate({ module: 'scenarios', connectorId: c.id, endpointId: e.id, action: 'new' })
    },
    separator,
    copyItem('copy-path', t('Copiar o caminho'), e.path, t('Caminho copiado'), d, Shortcut.copy),
    copyItem('copy-id', t('Copiar o id'), e.id, t('Id copiado'), d),
    !!file && !c.shared && revealItem(file, d),
    separator,
    !c.shared &&
      (e.flowFile ? !!flowId : !c.asFlow) &&
      deleteItem(() =>
        d.remove({
          title: t('Excluir o endpoint {name}?', { name: e.name }),
          message: e.flowFile
            ? t('O fluxo {flowFile} é apagado do workspace. Dá para recuperar pelo Git.', { flowFile: e.flowFile })
            : e.scenarios.length
              ? t('Os {length} cenários dele vão junto.', { length: e.scenarios.length })
              : undefined,
          ops: e.flowFile ? [{ op: 'deleteFlow', id: flowId! }] : [{ op: 'deleteEndpoint', connectorId: c.id, endpointId: e.id }],
          done: t('Endpoint {name} excluído.', { name: e.name })
        })
      ),
    separator,
    ...(c.shared ? [] : docsMenuItems({ kind: 'endpoint', connectorId: c.id, endpointId: e.id }))
  ]
}

/** Banco de dados (seção Bancos de dados): nova consulta, a conexão no editor do conector, e o de sempre. */
export function databaseMenu(c: CatalogConnector, d: ExplorerMenuDeps): ContextMenuEntries {
  const editable = !c.shared && !c.asFlow
  return [
    { id: 'new-query', label: t('Nova consulta'), icon: ic(ScrollText), disabled: !!c.error, run: () => openDoc({ kind: 'query', connectorId: c.id }) },
    { id: 'connection', label: t('Editar a conexão'), icon: ic(Database), run: () => openDoc({ kind: 'connector', connectorId: c.id }) },
    separator,
    copyItem('copy-id', t('Copiar o id'), c.id, t('Id copiado'), d, Shortcut.copy),
    !!c.file && !c.shared && revealItem(c.file, d),
    separator,
    editable &&
      deleteItem(() =>
        d.remove({
          title: t('Excluir o banco {name}?', { name: c.name }),
          message: t('O arquivo {x1} e as consultas salvas nele são apagados do workspace. O banco não muda. Dá para recuperar pelo Git.', { x1: c.file ?? c.id }),
          ops: [{ op: 'deleteConnector', id: c.id }],
          done: t('Banco {name} excluído.', { name: c.name })
        })
      )
  ]
}

/** Consulta com nome de um banco: um .sql em databases/<banco>/ ou um endpoint do driver no conector. */
export function queryMenu(c: CatalogConnector, e: Endpoint, d: ExplorerMenuDeps): ContextMenuEntries {
  const sql = typeof e.plugin?.config?.sql === 'string' ? e.plugin.config.sql : ''
  return [
    open(() => openDoc({ kind: 'query', connectorId: c.id, endpointId: e.id })),
    { id: 'run-query', label: t('Executar'), icon: ic(Play), disabled: !!c.error || !sql.trim(), run: () => openDoc({ kind: 'query', connectorId: c.id, endpointId: e.id, run: true }) },
    {
      id: 'run',
      label: t('Executar os cenários'),
      icon: ic(Play),
      disabled: !e.scenarios.length,
      run: () => d.navigate({ module: 'scenarios', connectorId: c.id, endpointId: e.id, action: 'run' })
    },
    separator,
    copyItem('copy-name', t('Copiar o nome para o CLI'), `${c.id}.${e.id}`, t('Nome copiado'), d, Shortcut.copy),
    copyItem('copy-sql', t('Copiar o SQL'), sql, t('SQL copiado'), d),
    !!e.sqlFile && revealItem(e.sqlFile, d),
    separator,
    !c.shared &&
      !c.asFlow &&
      deleteItem(() =>
        d.remove({
          title: t('Excluir a consulta {name}?', { name: e.name }),
          ...(e.sqlFile
            ? { message: t('O arquivo {file} sai do projeto. Dá para recuperar pelo Git.', { file: e.sqlFile }) }
            : e.scenarios.length && { message: t('Os {length} cenários dela vão junto.', { length: e.scenarios.length }) }),
          ops: [{ op: 'deleteEndpoint', connectorId: c.id, endpointId: e.id }],
          done: t('Consulta {name} excluída.', { name: e.name })
        })
      )
  ]
}

/** Pasta de consultas de um banco (databases/<banco>/<pasta>/). */
export function queryFolderMenu(c: CatalogConnector, folder: string, d: ExplorerMenuDeps): ContextMenuEntries {
  return [
    { id: 'new-query', label: t('Nova consulta nesta pasta'), icon: ic(ScrollText), disabled: !!c.error, run: () => openDoc({ kind: 'query', connectorId: c.id, folder }) },
    separator,
    copyItem('copy-path', t('Copiar o caminho'), `databases/${c.id}/${folder}`, t('Caminho copiado'), d)
  ]
}

export function scenarioMenu(c: CatalogConnector, e: Endpoint, s: { id: string; name: string }, onOpen: () => void, d: ExplorerMenuDeps): ContextMenuEntries {
  const at = { module: 'scenarios', connectorId: c.id, endpointId: e.id, scenarioId: s.id } as const
  return [
    open(onOpen),
    { id: 'run', label: t('Executar'), icon: ic(Play), run: () => d.navigate({ ...at, action: 'run' }) },
    !c.shared && { id: 'edit', label: t('Editar em Tests'), icon: ic(FlaskConical), run: () => d.navigate({ ...at, action: 'edit' }) },
    separator,
    copyItem('copy-id', t('Copiar o id'), s.id, t('Id copiado'), d, Shortcut.copy),
    separator,
    !c.shared &&
      !e.flowFile &&
      deleteItem(() =>
        d.remove({
          title: t('Excluir o cenário {name}?', { name: s.name }),
          ops: [{ op: 'deleteScenario', connectorId: c.id, endpointId: e.id, scenarioId: s.id }],
          done: t('Cenário {name} excluído.', { name: s.name })
        })
      ),
    separator,
    ...(c.shared ? [] : docsMenuItems({ kind: 'request', connectorId: c.id, endpointId: e.id, scenarioId: s.id }))
  ]
}

export function flowMenu(flow: { id: string; name: string }, file: string, onOpen: () => void, d: ExplorerMenuDeps): ContextMenuEntries {
  return [
    open(onOpen),
    { id: 'canvas', label: t('Abrir no canvas'), icon: ic(Workflow), run: () => d.navigate({ module: 'flows', flowId: flow.id }) },
    separator,
    copyItem('copy-path', t('Copiar o caminho'), file, t('Caminho copiado'), d, Shortcut.copy),
    copyItem('copy-id', t('Copiar o id'), flow.id, t('Id copiado'), d),
    revealItem(file, d),
    separator,
    deleteItem(() =>
      d.remove({
        title: t('Excluir o fluxo {name}?', { name: flow.name }),
        message: t('O arquivo {file} é apagado do workspace. Dá para recuperar pelo Git.', { file }),
        ops: [{ op: 'deleteFlow', id: flow.id }],
        done: t('Fluxo {name} excluído.', { name: flow.name })
      })
    )
  ]
}

export function environmentMenu(env: { id: string; name: string }, onOpen: () => void, d: ExplorerMenuDeps): ContextMenuEntries {
  return [
    { id: 'open', label: t('Abrir os segredos'), run: onOpen },
    separator,
    copyItem('copy-id', t('Copiar o id'), env.id, t('Id copiado'), d, Shortcut.copy),
    separator,
    deleteItem(() =>
      d.remove({
        title: t('Excluir o ambiente {name}?', { name: env.name }),
        message: t('O arquivo do ambiente é apagado, com as variáveis. Os valores do vault local continuam guardados.'),
        ops: [{ op: 'deleteEnvironment', id: env.id }],
        done: t('Ambiente {name} excluído.', { name: env.name })
      })
    )
  ]
}

/** Documento (.md) ou diagrama (.mmd) de docs/. */
export function fileMenu(file: string, onOpen: () => void, d: ExplorerMenuDeps): ContextMenuEntries {
  return [
    open(onOpen),
    separator,
    { id: 'rename', label: t('Renomear…'), icon: ic(Pencil), shortcut: Shortcut.rename, run: () => d.renameFile(file) },
    !parseTranslation(file) && { id: 'translate', label: t('Traduzir para…'), icon: ic(Languages), run: () => d.translateFile(file) },
    copyItem('copy-path', t('Copiar o caminho'), file, t('Caminho copiado'), d, Shortcut.copy),
    revealItem(file, d),
    separator,
    deleteItem(() => d.removeFile(file))
  ]
}

/** Um arquivo do grupo Código: abrir e copiar o caminho (relativo à pasta do código). */
export function codeFileMenu(file: string, onOpen: () => void, d: ExplorerMenuDeps): ContextMenuEntries {
  return [open(onOpen), separator, copyItem('copy-path', t('Copiar o caminho'), file, t('Caminho copiado'), d, Shortcut.copy)]
}

/** Uma pasta do grupo Código: um arquivo novo dentro dela. */
export function codeFolderMenu(dir: string, newFile: (dir: string) => void, d: ExplorerMenuDeps): ContextMenuEntries {
  return [
    { id: 'new-file', label: t('Novo arquivo aqui…'), icon: ic(SquarePlus), run: () => newFile(dir) },
    separator,
    copyItem('copy-path', t('Copiar o caminho'), dir, t('Caminho copiado'), d, Shortcut.copy)
  ]
}

export type { ExplorerSection } from './explorer-status'
import type { ExplorerSection } from './explorer-status'

/** O estado e as ações da seção que o menu do cabeçalho usa. */
export interface SectionMenuContext {
  collapsed: boolean
  toggle: () => void
  reload: () => void
  /** Conectores: abrir ou fechar todas as bases e endpoints. */
  expandAll?: () => void
  collapseAll?: () => void
  /** Conectores no formato antigo, que dá para converter em fluxos. */
  legacy?: number
  convert?: () => void
  /** Bases do Compartilhado sem uso no projeto, e se estão à mostra. */
  unused?: number
  showUnused?: boolean
  toggleUnused?: () => void
  /** Código: um arquivo novo na pasta do código. */
  newFile?: () => void
}

const SECTION_FOLDER: Record<ExplorerSection, string> = {
  databases: 'connectors',
  connectors: 'connectors',
  flows: 'flows',
  environments: 'environments',
  docs: 'docs',
  skills: 'docs/skills',
  artifacts: 'docs/artifacts',
  diagrams: 'docs/diagramas',
  brand: 'brand',
  code: ''
}

const newItem = (id: string, label: string, icon: LucideIcon, kind: NewKind, d: ExplorerMenuDeps): ContextMenuItem => ({
  id,
  label,
  icon: ic(icon),
  run: () => d.create(kind)
})

/** Menu do cabeçalho de uma seção (Conectores, Fluxos, Ambientes, Documentos, Diagramas). */
export function sectionMenu(section: ExplorerSection, s: SectionMenuContext, d: ExplorerMenuDeps): ContextMenuEntries {
  const own: ContextMenuEntries = {
    databases: [
      newItem('new-query', t('Nova consulta'), ScrollText, 'query', d),
      newItem('new-database', t('Nova conexão de banco'), Database, 'database', d)
    ],
    connectors: [
      newItem('new-connector', t('Novo fluxo-base (conector)'), Network, 'connector', d),
      newItem('new-log', t('Novo stream de logs'), Network, 'log', d),
      newItem('new-endpoint', t('Nova requisição de uma base (endpoint)'), Route, 'endpoint', d),
      newItem('new-scenario', t('Novo cenário de teste'), FlaskConical, 'scenario', d),
      newItem('new-request', t('Nova requisição no Quick Request'), Zap, 'request', d),
      separator,
      !!s.legacy && !!s.convert && { id: 'convert', label: t('Converter para fluxos…'), icon: ic(ArrowRightLeft), run: s.convert },
      !!s.unused &&
        !!s.toggleUnused && {
          id: 'unused',
          label: s.showUnused ? t('Esconder {n} do Compartilhado sem uso aqui', { n: s.unused }) : t('Mostrar {n} do Compartilhado sem uso aqui', { n: s.unused }),
          icon: ic(Boxes),
          run: s.toggleUnused
        },
      !!s.expandAll && { id: 'expand-all', label: t('Expandir tudo'), icon: ic(ChevronsUpDown), run: s.expandAll },
      !!s.collapseAll && { id: 'collapse-all', label: t('Recolher tudo'), icon: ic(ChevronsDownUp), run: s.collapseAll }
    ],
    flows: [newItem('new-flow', t('Novo fluxo'), Workflow, 'flow', d)],
    environments: [
      newItem('new-environment', t('Novo ambiente'), KeyRound, 'environment', d),
      separator,
      { id: 'secrets', label: t('Abrir os segredos'), icon: ic(KeyRound), run: () => d.navigate({ module: 'secrets' }) }
    ],
    docs: [
      newItem('new-markdown', t('Novo documento'), BookOpen, 'markdown', d),
      separator,
      ...docsMenuItems({ kind: 'project' })
    ],
    skills: [],
    artifacts: [],
    diagrams: [newItem('new-diagram', t('Novo diagrama'), Shapes, 'diagram', d)],
    brand: [],
    code: s.newFile ? [{ id: 'new-file', label: t('Novo arquivo…'), icon: ic(SquarePlus), run: s.newFile }] : []
  }[section]
  return [
    ...own,
    separator,
    // A pasta do código pode ser outro Git (git.pasta): o Explorador revela pelo caminho do workspace, então fica de fora.
    section !== 'code' && {
      id: 'reveal-folder',
      label: t('Revelar a pasta {x1}/', { x1: SECTION_FOLDER[section] }),
      icon: ic(FolderOpen),
      run: () => d.reveal(SECTION_FOLDER[section])
    },
    separator,
    { id: 'toggle', label: s.collapsed ? t('Expandir a seção') : t('Recolher a seção'), run: s.toggle },
    { id: 'reload', label: t('Recarregar'), icon: ic(RefreshCw), run: s.reload }
  ]
}
