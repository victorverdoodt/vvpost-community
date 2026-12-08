/**
 * O modo VVPost do agente próprio: o que no Claude Code são ferramentas do MCP (sync, help, dryRun, catálogo) aqui é
 * comportamento do loop.
 *
 * - O prompt leva o mapa do projeto (uma linha por conector, endpoint, schema, ambiente e página), lido dos arquivos
 *   em .obk ou JSON.
 * - Editar um arquivo do projeto valida o texto antes de gravar (o .obk que não lê volta com a linha e o formato).
 * - Editar código roda o `vvpost sync --code` (contra o commit inicial) e devolve, no mesmo resultado, o que ele trocou
 *   nas páginas e o que ficou pendente.
 * - No fim, o portão: problemas novos do `validate --lint`, `sync --code --check`, `guard` (segredo do cofre escrito
 *   num arquivo) e os testes; recusa até 3 vezes.
 *
 * Os comandos do VVPost rodam pelo `cli.js` ao lado (os extratores do código vêm dos plugins instalados, como no
 * terminal de quem usa o VVPost).
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { isObkFile, parseProjectFile, projectFileKind, twinFile } from '@vvpost/core/open-backend/files'
import type { Ganchos } from './ferramentas'

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {})

function arquivosDe(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out
  for (const n of readdirSync(dir)) {
    const f = join(dir, n)
    if (statSync(f).isDirectory()) arquivosDe(f, out)
    else out.push(f)
  }
  return out
}

function lerProjeto(f: string): Obj | null {
  try {
    return obj(parseProjectFile(f, readFileSync(f, 'utf8')))
  } catch {
    return null
  }
}

const auth = (a: Obj): string => {
  if (!a.type) return ''
  if (a.type === 'bearer') return `bearer ${String(a.token ?? '')}`
  if (a.type === 'apiKey' || a.type === 'apikey') return `apiKey ${String(a.in ?? 'header')} ${String(a.name ?? a.key ?? '')}=${String(a.value ?? '')}`
  return String(a.type)
}

/** O mapa denso do projeto em `ws` (caminhos relativos ao repositório `raiz`). Nunca traz valor de segredo. */
export function mapaDoProjeto(raiz: string, ws: string): string {
  const rel = (f: string) => relative(raiz, f).split(sep).join('/')
  const todos = arquivosDe(ws)
  const L = ['# Mapa do projeto do VVPost (gerado dos arquivos)']
  const flows = todos.filter((f) => projectFileKind(f)?.kind === 'flow').map((f) => ({ f, j: lerProjeto(f) })).filter((x) => x.j) as { f: string; j: Obj }[]
  L.push('', '## Conectores: id | nome | baseUrl | auth | arquivo')
  for (const { f, j } of flows.filter((x) => !x.j.extends)) {
    const d = obj(j.defaults)
    L.push(`${String(j.id ?? '')} | ${String(j.name ?? '')} | ${String(d.baseUrl ?? '')} | ${auth(obj(d.auth))} | ${rel(f)}`)
  }
  for (const f of todos.filter((f) => projectFileKind(f)?.kind === 'connector')) {
    const j = lerProjeto(f)
    if (j) L.push(`${String(j.id ?? '')} | ${String(j.name ?? '')} | ${String(j.baseUrl ?? '')} | ${auth(obj(j.auth))} | ${rel(f)}`)
  }
  L.push('', '## Endpoints: id (o que a página cita) | MÉTODO caminho | respostas (status:schema) | arquivo')
  for (const { f, j } of flows.filter((x) => x.j.extends)) {
    const no = (Array.isArray(j.nodes) ? j.nodes : []).map(obj).find((n) => n.type === 'request')
    const req = obj(no?.request)
    const resp = (Array.isArray(j.examples) ? j.examples : [])
      .map(obj)
      .map((e) => `${String(e.status ?? '')}${obj(e.schema).$ref ? ':' + String(obj(e.schema).$ref).replace(/^schema:/, '') : ''}`)
      .join(',')
    L.push(`${String(j.id ?? '')} | ${String(req.method ?? '')} ${String(req.url ?? '')} | ${resp} | ${rel(f)}`)
  }
  const schemas = todos.filter((f) => projectFileKind(f)?.kind === 'schema').map(rel)
  L.push('', `## Schemas: ${schemas.join(', ')}`)
  L.push('', '## Ambientes: id | variáveis (* = secreta, valor só no cofre) | arquivo')
  for (const f of todos.filter((f) => projectFileKind(f)?.kind === 'environment')) {
    const j = lerProjeto(f)
    if (!j) continue
    const vars = Object.entries(obj(j.variables)).map(([k, v]) => `${k}${obj(v).isSecret ? '*' : ''}`)
    L.push(`${String(j.id ?? '')} | ${vars.join(', ')} | ${rel(f)}`)
  }
  L.push('', '## Páginas: arquivo | título | seções')
  for (const f of todos.filter((f) => f.endsWith('.md'))) {
    const t = readFileSync(f, 'utf8')
    const titulo = t.match(/^# (.+)$/m)?.[1] ?? ''
    const secoes = [...t.matchAll(/^## (.+)$/gm)].map((m) => m[1]).join('; ')
    L.push(`${rel(f)} | ${titulo} | ${secoes}`)
  }
  return L.join('\n') + '\n'
}

/** Como se escreve um arquivo do projeto em .obk: vai junto do erro, para o modelo corrigir sem ler um exemplo. */
export const FORMATO_OBK =
  'Formato .obk: a 1ª linha é `openbackend 1 <nome>`; depois o objeto do arquivo (`schema ...`, `flow <conector>.<id> "Título" ...`, ' +
  '`environment ...`) e os filhos por indentação de 2 espaços; atributos `chave=valor` na linha (texto com espaço entre aspas, ' +
  'listas e objetos em JSON), propriedades de schema como `nome type=string`. Copie a forma de um arquivo vizinho.'

export interface OpcoesVvpost {
  /** O repositório (raiz do Git). */
  raiz: string
  /** O workspace do VVPost, relativo à raiz (ex.: `api`). */
  workspace: string
  /** O `cli.js` do VVPost. */
  cli: string
  ambiente?: NodeJS.ProcessEnv
  /** A base do sync (`--since`): padrão, o primeiro commit (a bancada). O `do_task` usa HEAD: o código que o agente de fora mudou. */
  desde?: string
  /** Só o projeto do VVPost se escreve: o código e os testes ficam com quem chamou (o `do_task`). */
  soDocumentacao?: boolean
  /** Cada arquivo que o loop gravou ou apagou (caminho absoluto). */
  gravou?: (abs: string, texto: string | null) => void
}

// O que não é achado: o total do lint, avisos do Node vindos dos plugins, e o doc-code-pending (o sync acusa o mesmo).
const RUIDO = /problems? in workspace|problema|DeprecationWarning|--trace-deprecation|\[doc-code-pending\]/
const limpar = (s: string) =>
  s
    .split('\n')
    .filter((l) => !/DeprecationWarning|--trace-deprecation/.test(l))
    .join('\n')
    .trim()

const AVISO = /^warning:/
// Só linha de achado: `error:`/`warning:` ou `<arquivo>: ...`. O resumo ("Workspace ok: 2 conectores, 15 fluxos") muda
// quando a tarefa cria ou apaga um fluxo, e não é problema.
const ACHADO = /^(error|warning):\s|^[\w@.-]+(\/[\w@.-]+)*\.[\w]+:\s/

export const SEM_LINHA = (s: string) =>
  s
    .split('\n')
    .map((l) => l.replace(/:\d+(:\d+)?:/g, ':').trim())
    .filter((l) => l && !RUIDO.test(l) && ACHADO.test(l))

export class ModoVvpost {
  private readonly ws: string
  private readonly inicial: string
  private readonly lintInicial: Set<string>

  constructor(private readonly op: OpcoesVvpost) {
    this.ws = join(op.raiz, op.workspace)
    this.inicial = op.desde ?? spawnSync('git', ['rev-list', '--max-parents=0', 'HEAD'], { cwd: op.raiz, encoding: 'utf8' }).stdout.trim().split('\n')[0] ?? ''
    this.lintInicial = new Set(SEM_LINHA(this.vv(['validate', '--workspace', this.op.workspace, '--lint']).saida))
  }

  private vv(args: string[], env: NodeJS.ProcessEnv = this.op.ambiente ?? process.env, cwd = this.op.raiz): { codigo: number; saida: string } {
    const r = spawnSync(process.execPath, [this.op.cli, ...args], { cwd, encoding: 'utf8', env: { ...env, NODE_NO_WARNINGS: '1' }, timeout: 120_000 })
    return { codigo: r.status ?? 1, saida: limpar(`${r.stdout ?? ''}${r.stderr ?? ''}`) }
  }

  mapa(): string {
    return mapaDoProjeto(this.op.raiz, this.ws)
  }

  private doProjeto(caminho: string): boolean {
    return caminho === this.op.workspace || caminho.startsWith(`${this.op.workspace}/`)
  }

  /** Código que o sync acompanha: fora do workspace, fora dos testes e não Markdown. */
  private ehCodigo(caminho: string): boolean {
    return !this.doProjeto(caminho) && !/(^|\/)(test|tests|__tests__|spec)\//.test(caminho) && !/\.(md|txt)$/.test(caminho)
  }

  ganchos(): Ganchos {
    return {
      ...(this.op.soDocumentacao && {
        escrever: (caminho: string) => (this.doProjeto(caminho) ? null : `só o projeto do VVPost em ${this.op.workspace}/ se edita aqui; o código e os testes ficam com quem pediu`)
      }),
      ...(this.op.gravou && { gravou: this.op.gravou }),
      validar: (caminho, texto) => {
        if (!this.doProjeto(caminho) || !projectFileKind(caminho)) return []
        const par = twinFile(caminho)
        if (!isObkFile(caminho) && par && existsSync(join(this.op.raiz, par))) return [`o projeto está em .obk: edite ${par}`]
        try {
          parseProjectFile(caminho, texto)
          return []
        } catch (e) {
          const linha = (e as { line?: number }).line
          const msg = (e as Error).message
          return [`${linha && !msg.startsWith('linha') ? `linha ${linha}: ` : ''}${msg}. ${isObkFile(caminho) ? FORMATO_OBK : ''}`.trim()]
        }
      },
      // Código mudou: o sync troca o que pode nas páginas e diz o que falta. Projeto mudou: o lint confere o que a
      // edição quebrou (exemplo fora do schema novo, referência sumida), em vez de deixar para o portão do fim.
      depois: async (caminhos) => {
        const partes: string[] = []
        if (caminhos.some((c) => this.ehCodigo(c))) {
          const r = this.vv(['sync', '--workspace', this.op.workspace, '--code', ...(this.inicial ? ['--since', this.inicial] : [])])
          partes.push(`vvpost sync --code:\n${r.saida.slice(0, 2500)}`)
        }
        if (caminhos.some((c) => this.doProjeto(c))) {
          const novos = this.lintNovo()
          const erros = novos.filter((l) => !AVISO.test(l))
          const avisos = novos.filter((l) => AVISO.test(l))
          if (erros.length) partes.push(`vvpost validate (erros novos; corrija no próximo editar, o portão do fim recusa):\n${erros.join('\n').slice(0, 2000)}`)
          if (avisos.length) partes.push(`vvpost lint (avisos novos; opcionais):\n${avisos.join('\n').slice(0, 800)}`)
        }
        return partes.join('\n')
      }
    }
  }

  /** Os problemas do `validate --lint` que não estavam no início (sem o número da linha, que muda com a edição). */
  private lintNovo(): string[] {
    return SEM_LINHA(this.vv(['validate', '--workspace', this.op.workspace, '--lint']).saida).filter((l) => !this.lintInicial.has(l))
  }

  /** Os motivos de recusa do portão; vazio = passa. */
  portao(): string[] {
    const motivos: string[] = []
    // Só erro segura o fim: aviso novo de lint (endpoint sem descrição ou sem cenário) já saiu no resultado do editar.
    const novos = this.lintNovo().filter((l) => !AVISO.test(l))
    if (novos.length) motivos.push(`vvpost validate (erros novos):\n${novos.join('\n')}`)
    const sync = this.vv(['sync', '--workspace', this.op.workspace, '--code', '--check', ...(this.inicial ? ['--since', this.inicial] : [])])
    if (sync.codigo !== 0) motivos.push(`vvpost sync --code --check:\n${sync.saida}`)
    // O guard lê o índice do Git: num índice temporário com tudo (inclusive arquivo novo), o da rodada fica intacto.
    const git = join(this.op.raiz, '.git')
    const idx = join(git, 'vvpost-agente.index')
    try {
      copyFileSync(join(git, 'index'), idx)
      const env = { ...(this.op.ambiente ?? process.env), GIT_INDEX_FILE: idx }
      spawnSync('git', ['add', '-A'], { cwd: this.op.raiz, env })
      const guard = this.vv(['guard'], env, this.ws)
      if (guard.codigo !== 0) motivos.push(`vvpost guard:\n${guard.saida}`)
    } finally {
      rmSync(idx, { force: true })
    }
    return motivos
  }
}
