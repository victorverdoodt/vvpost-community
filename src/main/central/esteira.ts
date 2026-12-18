// i18n-ignore-file: as instruções vão ao modelo (a central e o agente do relay), não à interface; os rótulos da tela passam pelo t() em chat.ts.

/**
 * A esteira opcional (Victor, 18/12): o VVPost e o VVBuilder não empurram ninguém para a esteira (as etapas do VVBuilder
 * com gates e revisão, configuradas no esteira.yaml). Cada workspace tem um modo, guardado nas conversas da central:
 *
 * - perguntar: o padrão até a pessoa escolher. O agente pergunta no primeiro pedido se ela quer criar a esteira ou
 *   seguir sem; enquanto ela não escolhe, ele trabalha sem esteira.
 * - sem: o agente trabalha como um Claude Code comum, com o MCP (e o relay) do jeito que achar melhor.
 * - com: o pedido segue a esteira; sem esteira no repositório, o agente monta a do objetivo com o montar-esteira.
 *
 * Só a pessoa grava o modo: o toque num dos botões (Criar esteira, Seguir sem) e o seletor Esteira da conversa. O que o
 * agente responde nunca grava. Nada trava: a única espera é a própria pergunta.
 */
export type EsteiraModo = 'perguntar' | 'sem' | 'com'

export const ESTEIRA_MODOS: readonly EsteiraModo[] = ['perguntar', 'sem', 'com']

/** Os ids das duas opções da pergunta: o agente do relay manda com eles em responder_pedido, e a conversa reconhece o toque. */
export const ESTEIRA_OPCAO = { com: 'esteira:com', sem: 'esteira:sem' } as const

export const esteiraModo = (v: unknown): EsteiraModo | undefined => (typeof v === 'string' && (ESTEIRA_MODOS as readonly string[]).includes(v) ? (v as EsteiraModo) : undefined)

/** O modo que uma opção tocada grava (esteira:com, esteira:sem); undefined quando a opção não é da pergunta da esteira. */
export const modoDaOpcao = (id: string | undefined): 'sem' | 'com' | undefined => (id === ESTEIRA_OPCAO.com ? 'com' : id === ESTEIRA_OPCAO.sem ? 'sem' : undefined)

/** O que vai ao agente quando a pessoa toca num botão da pergunta (a CLI desta máquina recebe como a mensagem dela). */
export const ESCOLHA_TEXTO = { com: 'Criar esteira', sem: 'Seguir sem esteira' } as const

/** A instrução da esteira que acompanha o pedido do relay (proximo_pedido), pelo modo do workspace. */
export function esteiraInstrucaoRelay(modo: EsteiraModo, pedido: number): string {
  if (modo === 'sem') {
    return (
      'Esteira: este workspace segue sem esteira. Trabalhe como um Claude Code comum: faça o pedido com as ações do VVPost do jeito que achar melhor, ' +
      'sem montar-esteira nem etapas fixas. Se decidir abrir um job do VVBuilder (vvbuilder_iniciar_projeto ou vvbuilder_pedir), passe sem-esteira: true.'
    )
  }
  if (modo === 'com') {
    return (
      'Esteira: a pessoa escolheu trabalhar com a esteira do VVBuilder. Siga o pedido nela (vvbuilder_iniciar_projeto ou vvbuilder_pedir e o ciclo das etapas). ' +
      'Se o repositório ainda não tem esteira, conduza o vvbuilder_montar_esteira com a pessoa pela conversa ({ repo, objetivo }, depois { yaml } e { proposta }) e depois siga o pedido.'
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
  if (modo === 'com') {
    return `## A esteira deste workspace: com esteira
- A pessoa escolheu a esteira: o código vai para as frentes do VVBuilder, como acima.
- Repositório sem esteira (vvbuilder_iniciar_projeto responde que ainda não tem): monte a do objetivo com
  vvbuilder_montar_esteira { repo, objetivo }, depois { yaml } até ele aceitar e { proposta }, que leva ao balão do
  VVBuilder, onde a pessoa aplica. Aplicada, siga o pedido.
- Mudar para sem esteira é da pessoa, no seletor Esteira da conversa.`
  }
  const base = `## A esteira deste workspace: sem esteira
- Você trabalha como um Claude Code comum, na pasta do workspace: lê, edita arquivos e roda comandos, e usa o MCP
  "vvpost" do jeito que achar melhor. Não monte esteira nem abra etapas fixas.
- O VVBuilder continua à mão se ajudar: uma frente (vvbuilder_pedir) ou um projeto (vvbuilder_iniciar_projeto, com
  sem-esteira: true) roda com as regras do painel.
- Mudar para com esteira é da pessoa, no seletor Esteira da conversa.`
  if (modo === 'sem') return base
  return `${base}
- A pessoa ainda não escolheu. No primeiro pedido de trabalho desta conversa, antes de começar, pergunte em uma linha se
  ela quer criar a esteira (as etapas do VVBuilder, com gates e revisão) ou seguir sem, e espere a resposta. A conversa
  mostra os botões Criar esteira e Seguir sem; o toque grava a escolha e chega a você como a mensagem dela. Se ela
  responder por texto ou continuar o pedido, siga sem esteira. Conversa ou dúvida não precisa da pergunta.`
}
