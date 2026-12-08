/**
 * O núcleo do agente próprio, comum aos dois laços (loop-api.ts, pela Messages API; loop-sdk.ts, pelo Claude Agent
 * SDK com o login do Claude Code): as definições das quatro ferramentas, o prompt de sistema, a execução de cada
 * chamada e o portão do fim. Dois modos:
 *
 * - `controle`: só as ferramentas e o portão dos testes. É o braço que separa o efeito do harness do efeito do VVPost.
 * - `vvpost`: o mesmo, com o projeto do VVPost (.obk) embutido no loop (vvpost.ts).
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { argumentos, Ferramentas, type ResultadoFerramenta } from './ferramentas'
import { FORMATO_OBK, ModoVvpost } from './vvpost'

export type Modo = 'controle' | 'vvpost'

export interface OpcoesSessao {
  raiz: string
  modo: Modo
  /** Prefixos de comando que o `rodar` aceita. */
  permitidos: string[]
  /** O comando dos testes do portão (sem shell); null = o portão não roda testes. */
  testes?: string | null
  /** Modo vvpost: o workspace (relativo à raiz) e o `cli.js` do VVPost. */
  workspace?: string
  cli?: string
  ambiente?: NodeJS.ProcessEnv
  /** Quantas vezes o portão pode recusar o fim. */
  recusas?: number
  /** Modo vvpost: a base do sync (padrão, o primeiro commit). */
  desde?: string
  /** Modo vvpost: só a documentação se edita; o código já mudou por quem pediu (o `do_task` do MCP). */
  soDocumentacao?: boolean
  /** Cada arquivo gravado ou apagado pelo `editar` (caminho absoluto). */
  gravou?: (abs: string, texto: string | null) => void
}

export const NOMES = ['ler', 'buscar', 'editar', 'rodar'] as const
export type NomeFerramenta = (typeof NOMES)[number]

export const DESCRICOES: Record<NomeFerramenta, string> = {
  ler: 'Lê arquivos (ou lista uma pasta). Junte numa chamada tudo o que vai precisar; `de`/`ate` para um trecho (até 400 linhas).',
  buscar: 'Busca um regex (JavaScript) nas linhas dos arquivos do repositório; `glob` filtra (ex.: `src/**/*.js`). Devolve arquivo:linha.',
  editar:
    'Grava um lote atômico de mudanças: código, testes e documentação juntos. `antigo` é um trecho que aparece uma vez só no arquivo e vira `novo`; ' +
    '`antigo: null` cria ou reescreve o arquivo inteiro com `novo`; `apagar: true` remove. Se uma mudança falhar, nada é gravado.',
  rodar: 'Roda um comando no repositório, sem shell (um por vez, sem |, && ou >). Só os comandos permitidos.'
}

/** Os esquemas em JSON Schema (strict: todo campo obrigatório, os opcionais aceitam null). */
export const ESQUEMAS: Record<NomeFerramenta, Record<string, unknown>> = {
  ler: {
    type: 'object',
    additionalProperties: false,
    required: ['itens'],
    properties: {
      itens: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['caminho', 'de', 'ate'],
          properties: { caminho: { type: 'string' }, de: { type: ['integer', 'null'] }, ate: { type: ['integer', 'null'] } }
        }
      }
    }
  },
  buscar: {
    type: 'object',
    additionalProperties: false,
    required: ['padrao', 'glob'],
    properties: { padrao: { type: 'string' }, glob: { type: ['string', 'null'] } }
  },
  editar: {
    type: 'object',
    additionalProperties: false,
    required: ['mudancas'],
    properties: {
      mudancas: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['caminho', 'antigo', 'novo', 'apagar'],
          properties: {
            caminho: { type: 'string' },
            antigo: { type: ['string', 'null'] },
            novo: { type: ['string', 'null'] },
            apagar: { type: ['boolean', 'null'] }
          }
        }
      }
    }
  },
  rodar: { type: 'object', additionalProperties: false, required: ['comando'], properties: { comando: { type: 'string' } } }
}

const BASE = `Você é o agente de manutenção deste repositório. Faça o pedido do começo ao fim, sem perguntar nada.

Como trabalhar (cada requisição relê todo o contexto, então menos requisições custam menos):
- Leia de uma vez, numa chamada \`ler\` com vários itens, o que o pedido toca: o código, os testes e a documentação.
- Grave tudo num \`editar\` só: código, testes e documentação no mesmo lote. Não releia o que gravou: o resultado diz.
  Lote com mais de ~4 mil caracteres: divida em dois \`editar\` (um lote grande demais pode chegar cortado).
- Depois de gravar, rode os testes uma vez. Se falharem, corrija e rode de novo.
- Ao terminar, responda em 1 a 3 frases o que mudou. No fim, um portão confere o trabalho; se recusar, corrija o que apontar.
- Nunca escreva valores de credenciais (chaves, tokens, senhas) em arquivos nem na resposta.`

const BASE_DOCS = `Você atualiza a documentação da API deste repositório a pedido de outro agente, que já mudou o código. Faça o pedido do
começo ao fim, sem perguntar nada.

- Edite só o projeto do VVPost (os .obk e as páginas); o código e os testes ficam como estão, e o \`editar\` recusa o resto.
- Leia de uma vez, numa chamada \`ler\` com vários itens, o código que mudou e os arquivos do projeto que o descrevem.
- Grave tudo num \`editar\` só. Não releia o que gravou: o resultado diz.
- Ao terminar, responda em 1 a 3 frases o que mudou na documentação. Um portão confere; se recusar, corrija o que apontar.
- Nunca escreva valores de credenciais (chaves, tokens, senhas) em arquivos nem na resposta.`

const MODO_VVPOST = `## Documentação (VVPost)

A documentação da API é o projeto do VVPost em \`__WS__/\`, em arquivos .obk: fluxos (um por endpoint, com os
exemplos de resposta), \`schemas/\`, ambientes e páginas em \`__WS__/docs/\`. Edite esses arquivos direto, no mesmo
\`editar\` do código. Aqui não há MCP: regra do repositório que mande usar ferramentas do MCP do VVPost (\`edit_project\`,
\`write_docs_page\`, \`sync_code\`) vale pelo \`editar\` e pelo \`rodar\`. O \`editar\` confere cada .obk antes de gravar e, quando o código muda, roda o \`vvpost sync\`:
o resultado diz o que ele já trocou nas páginas e o que ficou pendente (arquivo e linha). Resolva as pendências.
Chamar uma API do catálogo: \`rodar\` com \`vvpost call <conector>.<endpoint> --env <ambiente>\` (sozinho, lista); a
credencial sai do cofre. Página é Markdown em \`__WS__/docs/<nome>.md\` (crie a pasta se não houver). Para citar um endpoint, uma linha
\`{{> endpoint <id>}}\` com o id do fluxo do endpoint copiado inteiro (a coluna id do mapa; num endpoint novo, o da
linha \`flow\` do .obk que você criou): o VVPost a expande com método, caminho e exemplos. Endpoint
novo sem página que o cite, o portão recusa.
O mapa abaixo tem uma linha por objeto do projeto; leia só os arquivos de que precisar.`

/** O que vem do CLAUDE.md do repositório: as instruções do projeto, sem a seção do MCP do VVPost (aqui não há MCP). */
function instrucoesDoRepositorio(raiz: string): string {
  const f = ['CLAUDE.md', 'AGENTS.md'].map((n) => join(raiz, n)).find(existsSync)
  if (!f) return ''
  const t = readFileSync(f, 'utf8')
  const i = t.indexOf('<!-- vvpost:docs -->')
  return (i >= 0 ? t.slice(0, i) : t).replace(/ \(servidor MCP `vvpost`\)/g, '').trim()
}

export class Sessao {
  readonly ferramentas: Ferramentas
  readonly vvpost: ModoVvpost | null
  private recusas = 0
  private mascarar: (t: string) => string = (t) => t
  /** Os testes passavam antes do agente: só então o portão recusa por teste falhando (dívida do repositório não conta). */
  private testesPassavam = false
  /** `liberou`: passou com motivos abertos, porque já tinha recusado o máximo de vezes. */
  readonly eventosPortao: { recusou: boolean; liberou: boolean; motivos: string[] }[] = []

  constructor(private readonly op: OpcoesSessao) {
    this.vvpost =
      op.modo === 'vvpost'
        ? new ModoVvpost({
            raiz: op.raiz,
            workspace: op.workspace ?? 'api',
            cli: op.cli ?? join(__dirname, 'cli.js'),
            ambiente: op.ambiente,
            ...(op.desde && { desde: op.desde }),
            ...(op.soDocumentacao && { soDocumentacao: true }),
            ...(op.gravou && { gravou: op.gravou })
          })
        : null
    const cli = op.cli ?? join(__dirname, 'cli.js')
    this.ferramentas = new Ferramentas(op.raiz, op.permitidos, this.vvpost?.ganchos() ?? {}, op.ambiente, this.vvpost ? { vvpost: [process.execPath, cli] } : {})
  }

  /** Carrega os segredos do projeto para mascarar os resultados (o SecretSanitizer do VVPost). */
  async preparar(): Promise<void> {
    if (this.op.testes) this.testesPassavam = !(await this.ferramentas.rodar(this.op.testes)).erro
    if (!this.vvpost) return
    try {
      const [{ createSecretSanitizer }, { loadWorkspace }] = await Promise.all([import('@vvpost/core/sanitizer'), import('@vvpost/core/connectors/workspace')])
      // Em prosa: só o que tem cara de credencial. Sem isso, `apiKey: 'k'` de um teste vira o marcador no `ler` e o
      // agente grava o marcador de volta no arquivo.
      const s = createSecretSanitizer({ prose: true })
      s.addWorkspace(await loadWorkspace(join(this.op.raiz, this.op.workspace ?? 'api')))
      this.mascarar = (t) => s.text(t)
    } catch {
      // workspace que não carrega: sem os valores dele (o portão acusa o resto)
    }
  }

  sistema(): string {
    const partes = [this.op.soDocumentacao && this.vvpost ? BASE_DOCS : BASE]
    const repo = instrucoesDoRepositorio(this.op.raiz)
    if (repo) partes.push(`## Instruções do repositório\n\n${repo}`)
    if (this.vvpost) {
      let modo = MODO_VVPOST.replaceAll('__WS__', this.op.workspace ?? 'api')
      if (this.op.soDocumentacao) modo = modo.replace('Edite esses arquivos direto, no mesmo\n`editar` do código.', 'Edite esses arquivos direto.')
      partes.push(`${modo}\n\n${FORMATO_OBK}`, this.vvpost.mapa())
    }
    partes.push(`## Comandos permitidos no \`rodar\`\n\n${this.op.permitidos.join(' | ')}`)
    partes.push(`## Arquivos do repositório\n\n${this.ferramentas.listar().join('\n')}`)
    return partes.join('\n\n')
  }

  async executar(nome: string, entrada: Record<string, unknown>): Promise<ResultadoFerramenta> {
    let r: ResultadoFerramenta
    try {
      if (nome === 'ler') r = this.ferramentas.ler((entrada.itens as never) ?? [])
      else if (nome === 'buscar') r = this.ferramentas.buscar(String(entrada.padrao ?? ''), (entrada.glob as string | null) ?? null)
      else if (nome === 'editar') r = await this.ferramentas.editar((entrada.mudancas as never) ?? [])
      else if (nome === 'rodar') r = await this.ferramentas.rodar(String(entrada.comando ?? ''))
      else r = { texto: `ferramenta desconhecida: ${nome}`, erro: true }
    } catch (e) {
      r = { texto: `erro: ${(e as Error).message}`, erro: true }
    }
    return { texto: this.mascarar(r.texto), erro: r.erro }
  }

  /** O motivo da recusa do fim, ou null (passou, ou já recusou o máximo de vezes). */
  async portao(): Promise<string | null> {
    const motivos: string[] = []
    if (this.op.testes && this.testesPassavam) {
      const t = await this.ferramentas.rodar(this.op.testes)
      if (t.erro) motivos.push(`${this.op.testes}:\n${t.texto.slice(-1500)}`)
    }
    if (this.vvpost) motivos.push(...this.vvpost.portao())
    const recusou = motivos.length > 0 && this.recusas < (this.op.recusas ?? 3)
    this.eventosPortao.push({ recusou, liberou: motivos.length > 0 && !recusou, motivos })
    if (!recusou) return null
    this.recusas++
    return this.mascarar(`O portão recusou o fim. Corrija antes de terminar:\n${motivos.join('\n\n')}`).slice(0, 2500)
  }
}

/** O comando dos testes, conferido: sem shell, como o `rodar`. */
export function comandoValido(c: string): boolean {
  try {
    return argumentos(c).length > 0
  } catch {
    return false
  }
}
