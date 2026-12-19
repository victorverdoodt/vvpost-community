// i18n-ignore-file: as instruções vão ao modelo (a central e o agente do relay), não à interface; os rótulos da tela passam pelo t() em chat.ts.

/**
 * A esteira opcional (Victor, 18/12): o VVPost e o VVBuilder não empurram ninguém para a esteira (as etapas do VVBuilder
 * com gates e revisão, configuradas no esteira.yaml). Cada workspace tem um modo, guardado nas conversas da central:
 *
 * - perguntar: opção explícita. O agente pergunta no primeiro pedido se ela quer criar a esteira ou
 *   seguir sem; enquanto ela não escolhe, ele trabalha sem esteira.
 * - sem: o agente trabalha como um Claude Code comum, com o MCP (e o relay) do jeito que achar melhor.
 * - com: o pedido segue a esteira; sem esteira no repositório, o agente monta a do objetivo com o montar-esteira.
 *
 * Só a pessoa grava o modo: o toque num dos botões (Criar esteira, Seguir sem) e a configuração da esteira do projeto. O que o
 * agente responde nunca grava. Nada trava: a única espera é a própria pergunta.
 */
export type EsteiraModo = 'perguntar' | 'sem' | 'com' | 'docs' | 'review' | 'plan' | 'question'

export const ESTEIRA_MODOS: readonly EsteiraModo[] = ['perguntar', 'sem', 'com', 'docs', 'review', 'plan', 'question']

/** Os ids das duas opções da pergunta: o agente do relay manda com eles em responder_pedido, e a conversa reconhece o toque. */
export const ESTEIRA_OPCAO = { com: 'esteira:com', sem: 'esteira:sem' } as const

export const esteiraModo = (v: unknown): EsteiraModo | undefined => (typeof v === 'string' && (ESTEIRA_MODOS as readonly string[]).includes(v) ? (v as EsteiraModo) : undefined)

/** O modo que uma opção tocada grava (esteira:com, esteira:sem); undefined quando a opção não é da pergunta da esteira. */
export const modoDaOpcao = (id: string | undefined): 'sem' | 'com' | undefined => (id === ESTEIRA_OPCAO.com ? 'com' : id === ESTEIRA_OPCAO.sem ? 'sem' : undefined)

/** O que vai ao agente quando a pessoa toca num botão da pergunta (a CLI desta máquina recebe como a mensagem dela). */
export const ESCOLHA_TEXTO = { com: 'Criar esteira', sem: 'Seguir sem esteira' } as const

/** A instrução da esteira que acompanha o pedido do relay (proximo_pedido), pelo modo do workspace. */
export function esteiraInstrucaoRelay(modo: EsteiraModo, pedido: number): string {
  if (modo === 'plan') return 'Inspect the project and propose a plan. Do not write, run a job or implement changes.'
  if (modo === 'question') return 'Answer the question using read-only tools. Do not edit or start any jobs.'
  if (modo === 'docs') return 'Use write_docs_page directly in VVPost for documentation and C4. Do not start a worker.'
  if (modo === 'review') return 'Review the changes, check the evidence and report findings. Do not edit, merge or start a job.'
  if (modo === 'sem') {
    return (
      'Esteira: este workspace segue sem esteira. Trabalhe como um Claude Code comum: faça o pedido com as ações do VVPost do jeito que achar melhor, ' +
      'sem etapas fixas. Se a pessoa pedir para definir a esteira, use vvbuilder_configure_pipeline com repo e goal, depois yaml e proposal. Aguarde a aplicação. Para ativar, peça confirmação com as opções esteira:com e esteira:sem. Para iniciar uma conversa no VVBuilder, use vvbuilder_start_project com skip_pipeline: true.'
    )
  }
  if (modo === 'com') {
    return (
      'Documentação e C4 vão direto ao VVPost com write_docs_page, sem execução. Para código, siga a esteira do VVBuilder (vvbuilder_start_project ou vvbuilder_create_job e o ciclo das etapas). ' +
      'Se o repositório ainda não tem esteira, conduza o vvbuilder_configure_pipeline com a pessoa pela conversa ({ repo, goal }, depois { yaml } e { proposal }) e depois siga o pedido.'
    )
  }
  return (
    'Esteira: este workspace ainda não escolheu. Antes de trabalhar, pergunte em uma linha se a pessoa quer criar a esteira (as etapas do VVBuilder, com gates e revisão) ou seguir sem: ' +
    `responder_pedido { pedido: ${pedido}, texto, final: true, pergunta: true, opcoes: [{ id: "${ESTEIRA_OPCAO.com}", rotulo: "Criar esteira" }, { id: "${ESTEIRA_OPCAO.sem}", rotulo: "Seguir sem" }] }. ` +
    'O toque dela grava a escolha no VVPost e chega por proximo_pedido; se ela responder por texto ou seguir conversando, trabalhe sem esteira. Pedido que só conversa ou tira dúvida não precisa da pergunta.'
  )
}

/** A seção da esteira no prompt de sistema da central desta máquina. */
export function esteiraPromptLocal(modo: EsteiraModo): string {
  if (modo === 'plan') return '## Planejar\nLeia o projeto, apresente um plano e espere a pessoa trocar o modo para executar. Não faça alterações.'
  if (modo === 'question') return '## Perguntar\nResponda com base na leitura do projeto, sem editar nem iniciar execuções.'
  if (modo === 'docs') return '## Documentação direta no VVPost\nLeia o projeto, escreva com write_docs_page e confira o resultado. Não abra execução ou worker nem grave Markdown no Git.'
  if (modo === 'review') return '## Revisão assistida\nInspecione as mudanças, confira os testes e reporte os achados com arquivo e linha. Não edite arquivos, não faça merge e não abra execução.'
  if (modo === 'com') {
    return `## A esteira deste workspace: com esteira
- A pessoa escolheu a esteira: o código vai para as frentes do VVBuilder, como acima.
- Repositório sem esteira (vvbuilder_start_project com skip_pipeline: false responde que ainda não tem): monte a do objetivo com
  vvbuilder_configure_pipeline { repo, goal }, depois { yaml } até ele aceitar e { proposal }, que leva ao balão do
  VVPost, onde a pessoa aplica. Aplicada, siga o pedido.
- Mudar para sem esteira é da pessoa, na configuração da esteira do projeto.`
  }
  const base = `## A esteira deste workspace: sem esteira
- Você trabalha como um Claude Code comum, na pasta do workspace: lê, edita arquivos e roda comandos, e usa o MCP
  "vvpost" do jeito que achar melhor. Não crie etapas fixas por iniciativa própria.
- Não inicie jobs ou workers por padrão. Se a pessoa pedir o agente do VVBuilder, use vvbuilder_create_job com chat: true
  ou vvbuilder_start_project com skip_pipeline: true.
- Se a pessoa pedir para criar ou editar a esteira, use vvbuilder_configure_pipeline { repo, goal }, depois { yaml } para validar e { proposal } para abrir a revisão na Central. Aguarde a aplicação pela pessoa. Não inicie uma execução para configurar.
- Para ativar uma esteira a pedido da pessoa, termine a resposta com a pergunta exata "Ativar a esteira neste projeto?" (ou "Enable the pipeline for this project?"). A pessoa confirma pelo botão. Só a configuração do projeto ou a confirmação muda o modo.`
  if (modo === 'sem') return base
  return `${base}
- A pessoa ainda não escolheu. No primeiro pedido de trabalho desta conversa, antes de começar, pergunte em uma linha se
  ela quer criar a esteira (as etapas do VVBuilder, com gates e revisão) ou seguir sem, e espere a resposta. A conversa
  mostra os botões Criar esteira e Seguir sem; o toque grava a escolha e chega a você como a mensagem dela. Se ela
  responder por texto ou continuar o pedido, siga sem esteira. Conversa ou dúvida não precisa da pergunta.`
}
