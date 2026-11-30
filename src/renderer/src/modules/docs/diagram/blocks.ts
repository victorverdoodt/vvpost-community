import type { DiagramBlock } from '@shared/ipc'
import { t } from '../../../i18n'

/**
 * Paleta do editor de diagramas: blocos prontos (como as formas do draw.io) que entram no cursor
 * ou são arrastados para o código, e modelos que começam um diagrama inteiro. Os plugins somam
 * blocos e pacotes de ícones (contributes.diagrams).
 */

/** Tipo do diagrama pela primeira linha útil: escolhe que grupos da paleta vêm primeiro. */
export function diagramKind(code: string): string {
  const first = code
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith('%%'))
  const word = (first ?? '').split(/\s+/)[0]!.toLowerCase()
  if (word === 'graph' || word === 'flowchart') return 'flowchart'
  if (word.startsWith('c4')) return 'c4'
  if (word === 'architecture-beta') return 'architecture'
  if (word === 'statediagram-v2' || word === 'statediagram') return 'state'
  return word
}

/** Grupo da paleta para cada tipo de diagrama. */
const KIND_CATEGORY: Record<string, string> = {
  flowchart: t('Fluxograma'),
  sequencediagram: t('Sequência'),
  c4: 'C4',
  architecture: t('Arquitetura'),
  classdiagram: t('Classes'),
  state: t('Estados'),
  erdiagram: t('Entidade-relacionamento')
}
export const categoryForKind = (kind: string): string | undefined => KIND_CATEGORY[kind]

export const BUILTIN_BLOCKS: readonly DiagramBlock[] = [
  // Fluxograma
  { category: t('Fluxograma'), title: t('Início / fim'), code: t('  inicio([Início])') },
  { category: t('Fluxograma'), title: t('Processo'), code: t('  passo[Processo]') },
  { category: t('Fluxograma'), title: t('Decisão'), code: t('  decisao{Decisão?}') },
  {
    category: t('Fluxograma'),
    title: t('Entrada / saída'),
    code: t('  dados[/Entrada/]')
  },
  { category: t('Fluxograma'), title: t('Banco de dados'), code: t('  banco[(Banco)]') },
  {
    category: t('Fluxograma'),
    title: t('Subprocesso'),
    code: t('  sub[[Subprocesso]]')
  },
  {
    category: t('Fluxograma'),
    title: t('Documento'),
    code: t('  doc@{ shape: doc, label: "Documento" }')
  },
  {
    category: t('Fluxograma'),
    title: t('Fila'),
    code: t('  fila@{ shape: das, label: "Fila" }')
  },
  {
    category: t('Fluxograma'),
    title: t('Nó com ícone'),
    code: t('  servico@{ icon: "vv:servidor", form: "rounded", label: "Serviço", pos: "b" }'),
    icon: 'vv:servidor'
  },
  { category: t('Fluxograma'), title: t('Ligação'), code: '  a --> b' },
  {
    category: t('Fluxograma'),
    title: t('Ligação com texto'),
    code: t('  a -->|sim| b')
  },
  { category: t('Fluxograma'), title: t('Ligação tracejada'), code: '  a -.-> b' },
  {
    category: t('Fluxograma'),
    title: t('Grupo'),
    code: t('  subgraph grupo [Grupo]\n    direction TB\n    x[Item]\n  end')
  },
  {
    category: t('Fluxograma'),
    title: t('Estilo de destaque'),
    code: t('  classDef destaque fill:#0b5fff,stroke:#0b5fff,color:#fff\n  class passo destaque')
  },
  // Sequência
  { category: t('Sequência'), title: t('Participante'), code: '  participant API' },
  { category: t('Sequência'), title: t('Ator'), code: t('  actor Usuario as Usuário') },
  {
    category: t('Sequência'),
    title: t('Mensagem'),
    code: t('  Usuario->>API: Requisição')
  },
  {
    category: t('Sequência'),
    title: t('Resposta'),
    code: t('  API-->>Usuario: Resposta')
  },
  {
    category: t('Sequência'),
    title: t('Mensagem assíncrona'),
    code: t('  API-)Fila: Evento')
  },
  {
    category: t('Sequência'),
    title: t('Ativação'),
    code: t('  activate API\n  API->>Banco: Consulta\n  deactivate API')
  },
  {
    category: t('Sequência'),
    title: t('Nota'),
    code: t('  Note over Usuario,API: Observação')
  },
  {
    category: t('Sequência'),
    title: t('Repetição'),
    code: t('  loop A cada minuto\n    API->>API: Verifica\n  end')
  },
  {
    category: t('Sequência'),
    title: t('Alternativa'),
    code: t('  alt Sucesso\n    API-->>Usuario: 200\n  else Erro\n    API-->>Usuario: 4xx\n  end')
  },
  {
    category: t('Sequência'),
    title: t('Opcional'),
    code: t('  opt Com cache\n    API->>Cache: Lê\n  end')
  },
  // C4
  {
    category: 'C4',
    title: t('Pessoa'),
    code: t('  Person(usuario, "Usuário", "Quem usa o sistema")')
  },
  {
    category: 'C4',
    title: t('Sistema'),
    code: t('  System(sistema, "Sistema", "O que ele faz")')
  },
  {
    category: 'C4',
    title: t('Sistema externo'),
    code: t('  System_Ext(externo, "Sistema externo", "Integração")')
  },
  {
    category: 'C4',
    title: t('Contêiner'),
    code: t('  Container(api, "API", "Node.js", "Expõe os endpoints")')
  },
  {
    category: 'C4',
    title: t('Banco (contêiner)'),
    code: t('  ContainerDb(banco, "Banco", "PostgreSQL", "Guarda os dados")')
  },
  {
    category: 'C4',
    title: t('Fila (contêiner)'),
    code: t('  ContainerQueue(fila, "Fila", "Kafka", "Eventos")')
  },
  {
    category: 'C4',
    title: t('Componente'),
    code: t('  Component(comp, "Componente", "Módulo", "Responsabilidade")')
  },
  {
    category: 'C4',
    title: t('Relação'),
    code: t('  Rel(usuario, sistema, "Usa", "HTTPS")')
  },
  {
    category: 'C4',
    title: t('Fronteira do sistema'),
    code: t('  System_Boundary(fronteira, "Sistema") {\n    Container(app, "App", "React")\n  }')
  },
  // Arquitetura (com ícones)
  {
    category: t('Arquitetura'),
    title: t('Grupo'),
    code: t('  group nuvem(cloud)[Nuvem]')
  },
  {
    category: t('Arquitetura'),
    title: t('Serviço'),
    code: t('  service servidor(vv:servidor)[Servidor] in nuvem'),
    icon: 'vv:servidor'
  },
  {
    category: t('Arquitetura'),
    title: t('Banco'),
    code: t('  service banco(vv:banco)[Banco] in nuvem'),
    icon: 'vv:banco'
  },
  {
    category: t('Arquitetura'),
    title: t('Gateway'),
    code: t('  service gateway(vv:gateway)[Gateway] in nuvem'),
    icon: 'vv:gateway'
  },
  {
    category: t('Arquitetura'),
    title: t('Fila'),
    code: t('  service fila(vv:fila)[Fila] in nuvem'),
    icon: 'vv:fila'
  },
  {
    category: t('Arquitetura'),
    title: t('Usuário'),
    code: t('  service usuario(vv:usuario)[Usuário]'),
    icon: 'vv:usuario'
  },
  {
    category: t('Arquitetura'),
    title: t('Junção'),
    code: t('  junction juncao in nuvem')
  },
  {
    category: t('Arquitetura'),
    title: t('Ligação'),
    code: t('  servidor:R --> L:banco')
  },
  // Classes, estados e ER
  {
    category: t('Classes'),
    title: t('Classe'),
    code: t('  class Pedido {\n    +String id\n    +total() Number\n  }')
  },
  { category: t('Classes'), title: t('Herança'), code: t('  Base <|-- Pedido') },
  { category: t('Classes'), title: t('Composição'), code: t('  Pedido *-- Item') },
  { category: t('Estados'), title: t('Estado'), code: t('  Pendente') },
  {
    category: t('Estados'),
    title: t('Transição'),
    code: t('  Pendente --> Pago: pagamento aprovado')
  },
  {
    category: t('Estados'),
    title: t('Início e fim'),
    code: t('  [*] --> Pendente\n  Pago --> [*]')
  },
  {
    category: t('Entidade-relacionamento'),
    title: t('Entidade'),
    code: t('  CLIENTE {\n    string id PK\n    string nome\n  }')
  },
  {
    category: t('Entidade-relacionamento'),
    title: t('Um para muitos'),
    code: t('  CLIENTE ||--o{ PEDIDO : faz')
  }
]

export interface DiagramTemplate {
  id: string
  title: string
  code: string
}

export const DIAGRAM_TEMPLATES: readonly DiagramTemplate[] = [
  {
    id: 'flowchart',
    title: t('Fluxograma'),
    code: t('flowchart LR\n  inicio([Início]) --> passo[Processo]\n  passo --> decisao{Deu certo?}\n  decisao -->|sim| fim([Fim])\n  decisao -->|não| passo')
  },
  {
    id: 'sequence',
    title: t('Sequência'),
    code: t('sequenceDiagram\n  actor Usuario as Usuário\n  participant API\n  participant Banco\n  Usuario->>API: POST /pedidos\n  API->>Banco: grava\n  Banco-->>API: ok\n  API-->>Usuario: 201 Created')
  },
  {
    id: 'c4-context',
    title: t('C4: contexto'),
    code: t('C4Context\n  title Contexto do sistema\n  Person(usuario, "Usuário", "Quem usa o sistema")\n  System(sistema, "Sistema", "O que ele faz")\n  System_Ext(externo, "Sistema externo", "Integração")\n  Rel(usuario, sistema, "Usa", "HTTPS")\n  Rel(sistema, externo, "Chama", "REST")')
  },
  {
    id: 'c4-container',
    title: t('C4: contêineres'),
    code: t('C4Container\n  title Contêineres\n  Person(usuario, "Usuário")\n  System_Boundary(sistema, "Sistema") {\n    Container(web, "Web", "React", "Interface")\n    Container(api, "API", "Node.js", "Regras de negócio")\n    ContainerDb(banco, "Banco", "PostgreSQL", "Dados")\n  }\n  Rel(usuario, web, "Usa")\n  Rel(web, api, "Chama", "JSON/HTTPS")\n  Rel(api, banco, "Lê e grava", "SQL")')
  },
  {
    id: 'architecture',
    title: t('Arquitetura com ícones'),
    code: t('architecture-beta\n  group nuvem(cloud)[Nuvem]\n  service usuario(vv:usuario)[Usuário]\n  service gateway(vv:gateway)[Gateway] in nuvem\n  service api(vv:servidor)[API] in nuvem\n  service banco(vv:banco)[Banco] in nuvem\n  usuario:R --> L:gateway\n  gateway:R --> L:api\n  api:B --> T:banco')
  },
  {
    id: 'class',
    title: t('Classes'),
    code: t('classDiagram\n  class Pedido {\n    +String id\n    +total() Number\n  }\n  class Item\n  Pedido *-- Item')
  },
  {
    id: 'state',
    title: t('Estados'),
    code: t('stateDiagram-v2\n  [*] --> Pendente\n  Pendente --> Pago: aprovado\n  Pendente --> Cancelado: recusado\n  Pago --> [*]')
  },
  {
    id: 'er',
    title: t('Entidade-relacionamento'),
    code: t('erDiagram\n  CLIENTE ||--o{ PEDIDO : faz\n  PEDIDO ||--|{ ITEM : contém')
  },
  {
    id: 'gantt',
    title: t('Cronograma (Gantt)'),
    code: t('gantt\n  title Entregas\n  dateFormat YYYY-MM-DD\n  section API\n  Desenho :a1, 2026-11-02, 5d\n  Implementação :after a1, 10d')
  },
  {
    id: 'mindmap',
    title: t('Mapa mental'),
    code: t('mindmap\n  root((Produto))\n    API\n      Pedidos\n      Pagamentos\n    Integrações\n      ERP')
  },
  {
    id: 'timeline',
    title: t('Linha do tempo'),
    code: t('timeline\n  title Versões\n  2026-01 : v1 pública\n  2026-06 : v2 com webhooks')
  }
]
