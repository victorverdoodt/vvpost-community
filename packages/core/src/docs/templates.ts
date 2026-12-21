import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import type { DocsConfig } from '@vvpost/schemas'
import { findFiles, type LoadedWorkspace } from '../connectors/workspace'
import { isProjectDir } from '../projects'
import { createSecretSanitizer } from '../sanitizer'
import { DocsError } from './build'
import { DOCS_STARTER_SOURCE, parseDocsConfig } from './compose'
import { loadDocTypes } from './doc-types'
import { pluginDocFolders, pluginFilePath } from './plugin-files'

/** Modelo próprio de documentação: um arquivo com este sufixo, no projeto ou na pasta do usuário. */
export const DOC_TEMPLATE_SUFFIX = '.doc-template.vvpost.json'
const MAX_TEMPLATE_BYTES = 1024 * 1024

/**
 * De onde o modelo vem: do VVPost, do projeto (vai para o Git), do Compartilhado do workspace
 * (docs/templates na raiz, vale para todos os projetos dele), de um plugin ligado (a pasta templates/ dos arquivos de
 * documentação dele, contributes.docFiles) ou do usuário (todos os projetos).
 */
export type DocTemplateOrigin = 'builtin' | 'project' | 'shared' | 'plugin' | 'user'

export interface DocTemplate {
  /** builtin:<id>, project:<arquivo>, shared:<arquivo>, plugin:<id do plugin>/templates/<arquivo>, doctype:<id do plugin>/<tipo> ou user:<arquivo>. */
  id: string
  name: string
  description: string
  origin: DocTemplateOrigin
  /** Arquivo do modelo (project: relativo ao workspace; plugin: plugin:<id>/templates/<arquivo>; user: o nome na pasta do usuário). */
  file?: string
  /** Formato que o modelo traz (sem source: o documento-fonte do projeto fica onde está). */
  config: DocsConfig
  source: string
}

const builtin = (id: string, name: string, description: string, config: DocsConfig, source: string): DocTemplate => ({
  id: `builtin:${id}`,
  name,
  description,
  origin: 'builtin',
  config,
  source
})

/**
 * Modelos que vêm com o VVPost, cada um seguindo uma metodologia. Os trechos {{> ...}} são
 * montados do projeto; o texto em itálico é o que a pessoa troca pelo do seu sistema.
 */
export const BUILTIN_DOC_TEMPLATES: readonly DocTemplate[] = [
  builtin(
    'api-guide',
    'Guia da API',
    'Visão geral, ambientes e a referência completa gerada do projeto. O ponto de partida padrão.',
    { cover: true, toc: true },
    DOCS_STARTER_SOURCE
  ),
  builtin(
    'c4',
    'C4 (contexto, contêineres, componentes)',
    'Modelo C4 de Simon Brown: contexto do sistema, contêineres, componentes e código, com os diagramas C4 montados do catálogo e do código e a referência dos conectores.',
    { cover: true, toc: true, numberHeadings: true, subtitle: 'Arquitetura no modelo C4' },
    `## Contexto do sistema (nível 1)

_Quem usa o sistema e com quais sistemas externos ele conversa. Troque os nomes do diagrama pelos do seu domínio._

\`\`\`mermaid
C4Context
  title Contexto do sistema
  Person(cliente, "Cliente", "Quem consome a API")
  System(api, "Nossa API", "O sistema documentado aqui")
  System_Ext(externo, "Sistema externo", "Pagamentos, identidade, mensageria...")
  Rel(cliente, api, "Usa", "HTTPS")
  Rel(api, externo, "Chama", "HTTPS")
\`\`\`

## Contêineres (nível 2)

_As unidades que rodam e guardam dados: aplicações, serviços, bancos, filas. O diagrama sai do código (os serviços do compose e os Dockerfiles, os bancos e as filas que o código usa, as APIs que cada um chama) e do catálogo._

{{> c4 containers}}

Mapa das integrações do projeto (conectores, herança, endpoints e fluxos):

{{> map}}

## Componentes (nível 3)

_As áreas do código como componentes: troque a linha abaixo por \`{{> c4 components <pasta>}}\` com a pasta das áreas (\`src/Api/Features\`), e o diagrama mostra cada área com as rotas, as tabelas, quem usa quem e as APIs que ela chama._

_Cada conector é um componente de integração: herança, autenticação, endpoints e os cenários que validam cada um._

{{> reference}}

## Dinâmica

_Os fluxos que encadeiam as chamadas entre os componentes._

{{> flows}}

## Implantação

{{> environments}}

{{> variables}}

## Decisões de arquitetura

| # | Decisão | Status | Data |
| --- | --- | --- | --- |
| 1 | _Descreva a decisão_ | proposta | _aaaa-mm-dd_ |
`
  ),
  builtin(
    'arc42',
    'arc42 (resumido)',
    'As seções do arc42 para documentar arquitetura: objetivos, restrições, contexto, solução, blocos, execução, implantação, conceitos, decisões, qualidade, riscos e glossário.',
    { cover: true, toc: true, numberHeadings: true, subtitle: 'Documentação de arquitetura (arc42)' },
    `## Introdução e objetivos

_O que o sistema faz, os principais requisitos e quem são as partes interessadas._

{{> summary}}

## Restrições

_Técnicas, organizacionais e de convenções que a solução precisa respeitar._

## Contexto e escopo

_O sistema e seus vizinhos: quem chama e quem é chamado._

{{> c4}}

{{> map}}

## Estratégia da solução

_As decisões fundamentais e as tecnologias escolhidas._

## Visão de blocos

{{> c4 containers}}

{{> reference}}

## Visão de execução

{{> flows}}

## Visão de implantação

{{> environments}}

{{> variables}}

## Conceitos transversais

_Autenticação, tratamento de erros, observabilidade, versionamento: uma página por conceito, com \`type: concept\` no cabeçalho._

{{> pages type=concept}}

## Decisões de arquitetura

_Uma página por decisão (ADR), com \`type: adr\`, \`status\`, \`date\` e \`supersedes\` no cabeçalho._

{{> pages type=adr sort=-date}}

## Requisitos de qualidade

_Um requisito por página, com \`type: requirement\`; o cenário ou o fluxo que o confere leva \`requirements: [id]\`._

{{> pages type=requirement columns=title,id,status,proven}}

## Riscos e dívidas técnicas

{{> issues}}

## Glossário

| Termo | Significado |
| --- | --- |
| _Termo_ | _Definição_ |
`
  ),
  builtin(
    'diataxis',
    'Diátaxis (tutorial, guias, referência, explicação)',
    'Os quatro tipos de documentação do Diátaxis: tutoriais para aprender, guias práticos para resolver, referência para consultar e explicação para entender.',
    { cover: true, toc: true, subtitle: 'Documentação no modelo Diátaxis' },
    `## Tutoriais

_Aprender fazendo: um caminho guiado, do zero até a primeira chamada que funciona. Cada tutorial é uma página com \`type: tutorial\`._

1. _Peça as credenciais do ambiente de desenvolvimento._
2. _Faça a primeira chamada._

{{> environments}}

{{> pages type=tutorial}}

## Guias práticos

_Receitas para tarefas específicas, uma por página com \`type: guide\`. Inclua trechos de outras docs com {{> include}}._

{{> pages type=guide}}

## Referência

_Consulta técnica completa, gerada do projeto._

{{> reference}}

{{> variables}}

## Explicação

_O porquê das escolhas: conceitos, arquitetura e decisões. Cada explicação é uma página com \`type: explanation\` (ou \`concept\`)._

{{> pages type=explanation}}

{{> map}}

{{> flows}}
`
  ),
  builtin(
    'adr',
    'Registro de decisões (ADR)',
    'Decisões de arquitetura no formato de Michael Nygard (contexto, decisão, consequências), com a referência técnica do projeto no fim.',
    { cover: true, toc: true, numberHeadings: true, subtitle: 'Registro de decisões de arquitetura' },
    `## Decisões do projeto

_Uma página por decisão, com \`type: adr\`, \`id\`, \`status\`, \`date\` e \`supersedes\` no cabeçalho: a lista sai delas._

{{> pages type=adr sort=-date}}

## ADR 1: _título da decisão_

- **Status:** proposta
- **Data:** _aaaa-mm-dd_

### Contexto

_A situação e as forças em jogo que levaram à decisão._

### Decisão

_O que foi decidido, na voz ativa: "Vamos..."._

### Consequências

_O que fica mais fácil e o que fica mais difícil depois dela._

## Referência técnica

{{> summary}}

{{> reference}}
`
  ),
  builtin(
    'gdd',
    'Game Design Document (GDD)',
    'Visão do jogo, ciclo de ações, mecânicas, balanceamento, cenas e testes com jogadores.',
    { cover: true, toc: true, numberHeadings: true },
    `## Visão do jogo {#game-vision}

_Qual sensação o jogo deve provocar? Defina público, plataformas, modo de jogo, duração de uma partida e limites do primeiro protótipo._

## Ciclo principal {#game-loop}

_Descreva o que o jogador observa, decide, executa e recebe. Explique como vence, perde e recomeça._

## Mecânica de salto {#mechanic-jump}

| Condição | Ação | Resultado observável |
| --- | --- | --- |
| No chão | Apertar salto | O personagem sobe e inicia a animação |
| No ar | Apertar novamente | O impulso permanece igual |
| Ao pousar | Apertar salto | Um novo salto é permitido |

_Duplique a seção por mecânica com um ID único. Em outra página, cite esta regra com \`{{> include docs/game.md#mechanic-jump}}\` usando o caminho real do documento._

## Progressão e balanceamento {#game-balance}

_Registre recursos, custos, recompensas e unidades. Se o projeto usa JSON, cite o parâmetro diretamente, por exemplo \`{{> value data/balance.json#jump.height}}\`._

## Cenas, arte e áudio {#game-scenes}

_Liste objetivo, entrada, saída, câmera e feedback visual e sonoro de cada cena. Vincule assets, autoria e licença. Registre a versão da engine e os controles alternativos._

## Teste com jogadores {#playtest}

_Indique a revisão, dispositivo, cenário, comportamento esperado, resultado observado e decisão. Alguém consegue descobrir o salto sem instruções?_
`
  ),
  builtin(
    'frontend',
    'Frontend · telas e componentes',
    'Jornadas, estados de interface, contratos, acessibilidade e critérios de aceite por componente.',
    { cover: true, toc: true, numberHeadings: true },
    `## Jornada {#ui-journey}

_Quem chega a esta tela, por qual rota e com quais permissões? Registre o objetivo, a navegação de volta e o resultado esperado._

## Componente de busca {#component-search}

_Defina propriedades, eventos, valores iniciais e quem controla a consulta. Vincule a implementação e a história do componente, se houver._

### Estados da busca {#states-search}

| Estado | Quando ocorre | O que a pessoa vê e pode fazer |
| --- | --- | --- |
| Carregando | Consulta pendente | Indicador de progresso e opção de cancelar |
| Vazio | Nenhum item | Explicação e botão para limpar filtros |
| Erro | Falha de rede | Aviso e nova tentativa sem perder a consulta |
| Sucesso | Há itens | Contagem, resultados e navegação por teclado |

_Em outra página cite \`{{> include docs/ui.md#states-search}}\` com o caminho real. Use um ID único por componente._

## Dados e integração {#ui-data}

_Vincule o contrato com \`{{> endpoint api/search}}\` se existir. Documente cache, validação e como descartar respostas atrasadas._

## Layout e acessibilidade {#ui-accessibility}

_Compare larguras estreitas e amplas, zoom, contraste, ordem de foco, teclado e anúncios de mudança de estado. Cite tokens com \`{{> value design/tokens.json#space.small}}\`._

## Critérios de aceite {#ui-acceptance}

_Dada uma busca com erro, quando a pessoa tenta de novo pelo teclado, a consulta deve permanecer e o leitor de tela deve anunciar o resultado. Registre o teste, a captura e a revisão verificada._
`
  )
]

/** Modelo validado: nome, descrição, o formato pelo schema docs.json (sem source) e o texto. */
export function parseDocTemplate(data: unknown, where: string): Omit<DocTemplate, 'id' | 'origin' | 'file'> {
  const d = data as Record<string, unknown> | null
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw new DocsError(`${where}: o modelo precisa ser um objeto`)
  if (typeof d['name'] !== 'string' || !d['name'].trim() || d['name'].length > 120) throw new DocsError(`${where}: "name" precisa ser texto (até 120 caracteres)`)
  if (d['description'] !== undefined && typeof d['description'] !== 'string') throw new DocsError(`${where}: "description" precisa ser texto`)
  if (typeof d['source'] !== 'string') throw new DocsError(`${where}: "source" precisa ser o Markdown do modelo`)
  const { source: _path, ...config } = parseDocsConfig(d['config'] ?? {})
  return { name: d['name'].trim(), description: (d['description'] as string | undefined) ?? '', config, source: d['source'] }
}

async function readTemplate(path: string, where: string): Promise<Omit<DocTemplate, 'id' | 'origin' | 'file'>> {
  const text = await readFile(path, 'utf8')
  if (Buffer.byteLength(text) > MAX_TEMPLATE_BYTES) throw new DocsError(`${where}: passa de 1 MB`)
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch (err) {
    throw new DocsError(`${where}: JSON inválido (${(err as Error).message})`)
  }
  return parseDocTemplate(data, where)
}

/**
 * Os modelos disponíveis: os do VVPost, os do projeto (*.doc-template.vvpost.json em qualquer
 * pasta do workspace, compartilhados pelo Git), os do Compartilhado, os dos plugins ligados e os do usuário (`userDir`, valem em todo
 * projeto). Arquivo inválido vira problema e fica de fora.
 */
export async function listDocTemplates(
  dir: string,
  userDir?: string
): Promise<{ templates: DocTemplate[]; issues: { file: string; message: string }[] }> {
  const templates: DocTemplate[] = [...BUILTIN_DOC_TEMPLATES]
  const issues: { file: string; message: string }[] = []
  const root = resolve(dir)
  for (const path of await findFiles(root, DOC_TEMPLATE_SUFFIX)) {
    const file = relative(root, path).split(sep).join('/')
    try {
      templates.push({ id: `project:${file}`, origin: 'project', file, ...(await readTemplate(path, file)) })
    } catch (err) {
      issues.push({ file, message: (err as Error).message })
    }
  }
  // Num projeto de um workspace, os modelos do Compartilhado: o mesmo padrão em todos os projetos.
  if (isProjectDir(root)) {
    const sharedDir = join(dirname(root), 'docs', 'templates')
    const names = await readdir(sharedDir).catch(() => [] as string[])
    for (const name of names.filter((n) => n.endsWith(DOC_TEMPLATE_SUFFIX)).sort()) {
      const file = `docs/templates/${name}`
      try {
        templates.push({ id: `shared:${file}`, origin: 'shared', file, ...(await readTemplate(join(sharedDir, name), file)) })
      } catch (err) {
        issues.push({ file: `../${file}`, message: (err as Error).message })
      }
    }
  }
  // Os dos plugins ligados: o kit de um domínio traz os modelos dele (o manual de usuário, a página do projeto).
  const plugins = await pluginDocFolders()
  for (const id of Object.keys(plugins).sort()) {
    const dir = join(plugins[id]!, 'templates')
    const names = await readdir(dir).catch(() => [] as string[])
    for (const name of names.filter((n) => n.endsWith(DOC_TEMPLATE_SUFFIX)).sort()) {
      const file = `plugin:${id}/templates/${name}`
      try {
        templates.push({ id: file, origin: 'plugin', file, ...(await readTemplate(await pluginFilePath(file, plugins), file)) })
      } catch (err) {
        issues.push({ file, message: (err as Error).message })
      }
    }
  }
  // Os tipos de documento dos plugins ligados (contributes.docTypes): o modelo é a página com o `type:` do tipo, que
  // herda a base dele (doc-types.ts). É o caminho do app até os tipos, como o `vvpost docs types` no terminal.
  const types = await loadDocTypes()
  for (const type of types) {
    const shared = types.filter((x) => x.id === type.id).length > 1
    templates.push({
      id: `doctype:${type.pluginId}/${type.id}`,
      name: type.title,
      description: type.description ?? `Tipo de documento do plugin ${type.pluginId}: a página herda ${type.base}.`,
      origin: 'plugin',
      config: {},
      source: `---\ntype: ${shared ? `${type.pluginId}/${type.id}` : type.id}\n---\n`
    })
  }
  if (userDir) {
    const names = await readdir(userDir).catch(() => [] as string[])
    for (const name of names.filter((n) => n.endsWith(DOC_TEMPLATE_SUFFIX)).sort()) {
      try {
        templates.push({ id: `user:${name}`, origin: 'user', file: name, ...(await readTemplate(join(userDir, name), name)) })
      } catch (err) {
        issues.push({ file: `~/${name}`, message: (err as Error).message })
      }
    }
  }
  return { templates, issues }
}

/** Nome de arquivo de um modelo a partir do nome dado pela pessoa. */
export function docTemplateFileName(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return `${slug || 'modelo'}${DOC_TEMPLATE_SUFFIX}`
}

/**
 * Grava um modelo próprio: no projeto (docs/templates/, vai para o Git) ou na pasta do
 * usuário. Recusa valor de segredo do workspace (o modelo também é compartilhado).
 */
export async function saveDocTemplate(
  ws: LoadedWorkspace,
  input: { name: string; description?: string; config: unknown; source: string },
  target: { origin: 'project' } | { origin: 'user'; dir: string }
): Promise<DocTemplate> {
  const parsed = parseDocTemplate(input, 'modelo')
  const json = `${JSON.stringify({ name: parsed.name, description: parsed.description, config: parsed.config, source: parsed.source }, null, 2)}\n`
  const sanitizer = createSecretSanitizer()
  sanitizer.addWorkspace(ws)
  if (sanitizer.leaks(json)) throw new DocsError('o modelo tem o valor de um segredo do workspace; nada foi gravado')
  const name = docTemplateFileName(parsed.name)
  if (target.origin === 'user') {
    await mkdir(target.dir, { recursive: true })
    await writeFile(join(target.dir, name), json)
    return { id: `user:${name}`, origin: 'user', file: name, ...parsed }
  }
  const { workspaceWritePath } = await import('./compose')
  const file = `docs/templates/${name}`
  await writeFile(await workspaceWritePath(ws.dir, file), json)
  return { id: `project:${file}`, origin: 'project', file, ...parsed }
}

/**
 * O rascunho que um modelo dá ao projeto: o texto do modelo e o formato dele, mantendo o que
 * identifica o projeto (título, subtítulo, organização, versão, logo e onde fica a fonte).
 */
export function applyDocTemplate(template: DocTemplate, current: DocsConfig): { config: DocsConfig; source: string } {
  const keep: (keyof DocsConfig)[] = ['title', 'subtitle', 'organization', 'version', 'logo', 'source']
  const config: DocsConfig = { ...template.config }
  for (const key of keep) if (current[key] !== undefined) (config as Record<string, unknown>)[key] = current[key]
  // Lembra a metodologia escolhida: o estilo da documentação mostra qual está em uso.
  config.methodology = template.name
  return { config, source: template.source }
}
