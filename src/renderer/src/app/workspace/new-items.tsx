import type { ReactNode } from 'react'
import { BookOpen, Database, FlaskConical, FolderPlus, KeyRound, Network, Route, Shapes, Workflow, Zap } from 'lucide-react'
import { Shortcut } from '../../design-system'
import { navigate } from '../../lib/navigate'
import { showNewProject } from '../shell/NewProject'
import { openDoc } from './docs'
import type { NewItemKind, NewItemStep } from './NewItem'
import { t } from '../../i18n'

const icon = { size: 18, strokeWidth: 1.75, 'aria-hidden': true } as const

/** O que dá para criar, na ordem do modal Novo e da tela inicial (sem abas abertas). */
export const NEW_ITEM_OPTIONS: { kind: NewItemKind; label: string; description: string; icon: ReactNode; hint?: string }[] = [
  { kind: 'request', label: t('Requisição'), description: t('Quick Request: HTTP, GraphQL, WebSocket ou plugin, com a herança do conector'), icon: <Zap {...icon} />, hint: Shortcut.newRequest },
  { kind: 'query', label: t('Consulta'), description: t('SQL num banco do projeto, com a grade de resultados, os parâmetros e a trava de só leitura'), icon: <Database {...icon} /> },
  { kind: 'flow', label: t('Fluxo'), description: t('Requisições, condições, Python e webhooks em sequência no canvas'), icon: <Workflow {...icon} /> },
  { kind: 'connector', label: t('Fluxo-base (conector)'), description: t('URL base, auth, headers e mTLS que as requisições herdam'), icon: <Network {...icon} /> },
  { kind: 'endpoint', label: t('Requisição de uma base (endpoint)'), description: t('Uma operação que herda URL e auth da base, no editor dela'), icon: <Route {...icon} /> },
  { kind: 'scenario', label: t('Cenário de teste'), description: t('Overrides e asserções de um endpoint, por ambiente'), icon: <FlaskConical {...icon} /> },
  { kind: 'environment', label: t('Ambiente'), description: t('Variáveis e segredos de dev, staging, produção…'), icon: <KeyRound {...icon} /> },
  { kind: 'markdown', label: t('Documento'), description: t('Markdown com as diretivas {{> ...}}: documentação viva, com prévia ou raw'), icon: <BookOpen {...icon} /> },
  { kind: 'diagram', label: t('Diagrama'), description: t('Mermaid (.mmd) com prévia ao vivo, ícones e blocos'), icon: <Shapes {...icon} /> },
  { kind: 'project', label: t('Projeto a partir de um modelo'), description: t('Uma pasta nova com conectores, ambientes e fluxos de exemplo'), icon: <FolderPlus {...icon} /> }
]

const STEPS: readonly NewItemKind[] = ['flow', 'endpoint', 'scenario', 'markdown']

/** Os tipos que pedem um nome ou um conector antes de criar (o passo do modal Novo). */
export function isStep(kind: NewItemKind): kind is NewItemStep {
  return STEPS.includes(kind)
}

/** Sem workspace aberto, só dá para criar uma requisição avulsa ou um projeto. */
export function needsWorkspace(kind: NewItemKind): boolean {
  return kind !== 'request' && kind !== 'project'
}

/** Cria o que não pede nada antes: abre a aba do editor do tipo (ou o módulo dele). */
export function createDirect(kind: Exclude<NewItemKind, NewItemStep>, onNewRequest: () => void): void {
  switch (kind) {
    case 'request':
      return onNewRequest()
    case 'query':
      return openDoc({ kind: 'query', connectorId: null })
    case 'connector':
      return openDoc({ kind: 'connector', connectorId: null })
    case 'diagram':
      return openDoc({ kind: 'diagram', file: null })
    case 'environment':
      return navigate({ module: 'secrets' })
    case 'project':
      return showNewProject()
  }
}
