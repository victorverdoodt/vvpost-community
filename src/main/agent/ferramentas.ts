/**
 * As quatro ferramentas do agente próprio do VVPost (vvpost-enterprise/docs/core/planos, "agente nativo em .obk"):
 * ler, buscar, editar e rodar, sobre a cópia de um repositório. Não falam com o modelo: o loop (loop-api.ts ou
 * loop-sdk.ts) chama, e o modo VVPost (vvpost.ts) entra por `ganchos` para validar o .obk antes de gravar e
 * sincronizar a documentação depois.
 *
 * - Todo caminho é relativo à raiz do repositório e não sai dela (nem por `..`, nem por link).
 * - `editar` é um lote atômico: confere todas as mudanças em memória e só grava se todas passarem.
 * - `rodar` executa sem shell e só o que começa por um prefixo permitido.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { comandoWindows } from './comando-windows'

export interface ItemLer {
  caminho: string
  de?: number | null
  ate?: number | null
}

export interface Mudanca {
  caminho: string
  /** Trecho que existe uma vez só no arquivo; null cria ou reescreve o arquivo inteiro. */
  antigo?: string | null
  /** O texto novo; com `apagar`, ignorado. */
  novo?: string | null
  apagar?: boolean | null
}

export interface ResultadoFerramenta {
  texto: string
  erro: boolean
}

/** O que o modo VVPost acrescenta a uma edição: validar antes, sincronizar depois. */
export interface Ganchos {
  /** Erros de um arquivo com o texto novo (ex.: .obk que não lê); vazio = passa. */
  validar?: (caminho: string, texto: string) => string[]
  /** Depois de gravar: o que mais o resultado deve dizer (sync da documentação, pendências). */
  depois?: (caminhos: string[]) => Promise<string>
  /** Pode escrever (ou apagar) este caminho? null libera; o texto é o motivo da recusa (o lote inteiro não grava). */
  escrever?: (caminho: string) => string | null
  /** Cada arquivo gravado (texto) ou apagado (null), com o caminho absoluto: o `do_task` anota no registro de gravações. */
  gravou?: (abs: string, texto: string | null) => void
}

const LIMITE_LINHAS = 400
const LIMITE_CARACTERES = 40_000
const LIMITE_ACHADOS = 80
const IGNORAR = /^(\.git|node_modules|out|dist|target|bin|obj|__pycache__|\.venv|vendor|\.gradle|\.vvpost)$/

/** Um comando quebrado em argumentos, com aspas simples e duplas, sem expansão nenhuma. */
export function argumentos(comando: string): string[] {
  const out: string[] = []
  let atual = ''
  let aspas: string | null = null
  let tem = false
  for (const c of comando.trim()) {
    if (aspas) {
      if (c === aspas) aspas = null
      else atual += c
    } else if (c === '"' || c === "'") {
      aspas = c
      tem = true
    } else if (/\s/.test(c)) {
      if (tem || atual) out.push(atual)
      atual = ''
      tem = false
    } else {
      atual += c
      tem = true
    }
  }
  if (aspas) throw new Error('aspas sem fechar')
  if (tem || atual) out.push(atual)
  return out
}

/** Operadores de shell não têm efeito (não há shell); recusa para o modelo não achar que encadeou comandos. */
const SHELL = /(^|\s)(\||&&|\|\||;|>|>>|<|\$\(|`)/

export class Ferramentas {
  readonly raiz: string
  private readonly permitidos: string[][]

  constructor(
    raiz: string,
    permitidos: string[],
    private readonly ganchos: Ganchos = {},
    private readonly ambiente: NodeJS.ProcessEnv = process.env,
    /** Comandos que viram outro executável (ex.: `vvpost` → node cli.js), sem depender do PATH nem de shell. */
    private readonly apelidos: Record<string, string[]> = {}
  ) {
    this.raiz = realpathSync(resolve(raiz))
    this.permitidos = permitidos.map((p) => argumentos(p))
  }

  /** O caminho absoluto, se ficar dentro da raiz; senão, erro. */
  private dentro(caminho: string): string {
    const limpo = caminho.replace(/^\.\//, '')
    if (isAbsolute(limpo)) throw new Error(`${caminho}: use um caminho relativo à raiz do repositório`)
    const abs = resolve(this.raiz, limpo)
    const rel = relative(this.raiz, abs)
    if (rel.startsWith('..') || isAbsolute(rel)) throw new Error(`${caminho}: fora do repositório`)
    if (existsSync(abs)) {
      const real = realpathSync(abs)
      if (real !== this.raiz && !real.startsWith(this.raiz + sep)) throw new Error(`${caminho}: fora do repositório`)
    }
    return abs
  }

  ler(itens: ItemLer[]): ResultadoFerramenta {
    const partes: string[] = []
    let erro = false
    for (const it of itens) {
      try {
        const abs = this.dentro(it.caminho)
        if (!existsSync(abs)) throw new Error(`${it.caminho}: não existe`)
        if (statSync(abs).isDirectory()) {
          const nomes = readdirSync(abs, { withFileTypes: true })
            .filter((d) => !IGNORAR.test(d.name))
            .map((d) => (d.isDirectory() ? `${d.name}/` : d.name))
            .sort()
          partes.push(`== ${it.caminho}/ ==\n${nomes.join('\n')}`)
          continue
        }
        const linhas = readFileSync(abs, 'utf8').split('\n')
        const de = Math.max(1, it.de ?? 1)
        const ate = Math.min(linhas.length, it.ate ?? de + LIMITE_LINHAS - 1, de + LIMITE_LINHAS - 1)
        let corpo = linhas.slice(de - 1, ate).join('\n')
        if (corpo.length > LIMITE_CARACTERES) corpo = corpo.slice(0, LIMITE_CARACTERES) + '\n[cortado]'
        const faixa = de === 1 && ate === linhas.length ? '' : ` (linhas ${de}-${ate} de ${linhas.length})`
        partes.push(`== ${it.caminho}${faixa} ==\n${corpo}`)
      } catch (e) {
        erro = true
        partes.push(`== ${it.caminho} ==\nerro: ${(e as Error).message}`)
      }
    }
    return { texto: partes.join('\n\n'), erro: erro && partes.length === 1 }
  }

  private arquivos(dir: string, out: string[] = []): string[] {
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      if (IGNORAR.test(d.name)) continue
      const f = join(dir, d.name)
      if (d.isDirectory()) this.arquivos(f, out)
      else if (d.isFile()) out.push(f)
    }
    return out
  }

  /** Todos os arquivos do repositório (caminhos relativos), para o índice do prompt. */
  listar(): string[] {
    return this.arquivos(this.raiz).map((f) => relative(this.raiz, f).split(sep).join('/')).sort()
  }

  buscar(padrao: string, glob?: string | null): ResultadoFerramenta {
    let re: RegExp
    try {
      // `(?i)` do ripgrep e do PCRE: no JavaScript é a flag.
      const semCaixa = /^\(\?i\)/.test(padrao)
      re = new RegExp(semAcento(semCaixa ? padrao.slice(4) : padrao), semCaixa ? 'i' : '')
    } catch (e) {
      return { texto: `padrão inválido: ${(e as Error).message}`, erro: true }
    }
    const filtro = glob ? globParaRegex(glob) : null
    const achados: string[] = []
    let total = 0
    for (const rel of this.listar()) {
      if (filtro && !filtro.test(rel)) continue
      let texto: string
      try {
        const abs = join(this.raiz, rel)
        if (statSync(abs).size > 1_000_000) continue
        texto = readFileSync(abs, 'utf8')
      } catch {
        continue
      }
      if (texto.includes('\u0000')) continue
      const linhas = texto.split('\n')
      for (let i = 0; i < linhas.length; i++) {
        // Sem acento dos dois lados: `EntregaJa` acha "EntregaJá" na prosa das páginas e descrições.
        if (!re.test(semAcento(linhas[i]!))) continue
        total++
        if (achados.length < LIMITE_ACHADOS) achados.push(`${rel}:${i + 1}: ${linhas[i]!.trim().slice(0, 200)}`)
      }
    }
    if (!total) return { texto: 'nenhum achado', erro: false }
    return { texto: achados.join('\n') + (total > achados.length ? `\n[+${total - achados.length} achados; refine o padrão ou o glob]` : ''), erro: false }
  }

  async editar(mudancas: Mudanca[]): Promise<ResultadoFerramenta> {
    // Em memória primeiro: o estado de cada arquivo depois de todas as mudanças do lote, na ordem.
    const estado = new Map<string, string | null>()
    const erros: string[] = []
    for (const [i, m] of mudancas.entries()) {
      try {
        const abs = this.dentro(m.caminho)
        const atual = estado.has(abs) ? estado.get(abs)! : existsSync(abs) ? readFileSync(abs, 'utf8') : null
        if (m.apagar) {
          if (atual === null) throw new Error('não existe')
          estado.set(abs, null)
          continue
        }
        if (m.novo == null) throw new Error('falta `novo`')
        if (m.antigo == null) {
          estado.set(abs, m.novo)
          continue
        }
        if (atual === null) throw new Error('não existe (para criar, mande `antigo: null`)')
        const n = atual.split(m.antigo).length - 1
        if (n !== 1) throw new Error(n === 0 ? '`antigo` não está no arquivo' : `\`antigo\` aparece ${n} vezes; inclua mais contexto`)
        estado.set(abs, atual.replace(m.antigo, () => m.novo!))
      } catch (e) {
        erros.push(`mudança ${i + 1} (${m.caminho}): ${(e as Error).message}`)
      }
    }
    if (this.ganchos.escrever)
      for (const abs of estado.keys()) {
        const motivo = this.ganchos.escrever(this.rel(abs))
        if (motivo) erros.push(`${this.rel(abs)}: ${motivo}`)
      }
    for (const [abs, texto] of estado) {
      if (texto === null || !this.ganchos.validar) continue
      for (const e of this.ganchos.validar(this.rel(abs), texto)) erros.push(`${this.rel(abs)}: ${e}`)
    }
    if (erros.length) return { texto: `Nada gravado (o lote é atômico):\n${erros.join('\n')}`, erro: true }
    for (const [abs, texto] of estado) {
      if (texto === null) rmSync(abs, { force: true })
      else {
        mkdirSync(dirname(abs), { recursive: true })
        writeFileSync(abs, texto)
      }
      this.ganchos.gravou?.(abs, texto)
    }
    const caminhos = [...estado.keys()].map((a) => this.rel(a))
    let texto = `ok: ${caminhos.join(', ')}`
    if (this.ganchos.depois) {
      const extra = await this.ganchos.depois(caminhos)
      if (extra) texto += `\n${extra}`
    }
    return { texto, erro: false }
  }

  private rel(abs: string): string {
    return relative(this.raiz, abs).split(sep).join('/')
  }

  permitido(argv: string[]): boolean {
    return this.permitidos.some((p) => p.length <= argv.length && p.every((x, i) => x === argv[i]))
  }

  async rodar(comando: string, tempoMs = 180_000): Promise<ResultadoFerramenta> {
    if (SHELL.test(comando)) return { texto: 'sem shell: um comando por vez, sem |, &&, ;, > ou $()', erro: true }
    let argv: string[]
    try {
      argv = argumentos(comando)
    } catch (e) {
      return { texto: (e as Error).message, erro: true }
    }
    if (!argv.length || !this.permitido(argv)) {
      return { texto: `não permitido. Comandos que começam por: ${this.permitidos.map((p) => p.join(' ')).join(' | ')}`, erro: true }
    }
    const real = this.apelidos[argv[0]!] ? [...this.apelidos[argv[0]!]!, ...argv.slice(1)] : argv
    return new Promise((ok) => {
      // No Windows sem shell: o cmd.exe partia argumentos com espaço e com & (comando-windows.ts).
      const w = process.platform === 'win32' ? comandoWindows(real, this.ambiente, this.raiz) : null
      const p = spawn(w?.cmd ?? real[0]!, w?.args ?? real.slice(1), { cwd: this.raiz, env: this.ambiente, windowsVerbatimArguments: w?.verbatim ?? false, stdio: ['ignore', 'pipe', 'pipe'] })
      let saida = ''
      const juntar = (d: Buffer) => {
        saida += d.toString()
        if (saida.length > 200_000) saida = saida.slice(-100_000)
      }
      p.stdout.on('data', juntar)
      p.stderr.on('data', juntar)
      const limite = setTimeout(() => p.kill('SIGTERM'), tempoMs)
      p.on('error', (e) => {
        clearTimeout(limite)
        ok({ texto: `não rodou: ${e.message}`, erro: true })
      })
      p.on('close', (code) => {
        clearTimeout(limite)
        // O fim da saída é o que importa (o resumo dos testes, o erro).
        const t = saida.length > 6000 ? `[...]\n${saida.slice(-6000)}` : saida
        ok({ texto: `saída ${code}\n${t.trim()}`, erro: code !== 0 })
      })
    })
  }
}

/** O texto sem diacríticos (NFD sem as marcas combinantes), para buscar sem depender de acento. */
export const semAcento = (t: string): string => t.normalize('NFD').replace(/\p{M}/gu, '')

/** `src/**\/*.ts`, `*.md`, `{a,b}`: o glob como regex sobre o caminho relativo. */
export function globParaRegex(glob: string): RegExp {
  let r = ''
  let chaves = 0
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!
    if (c === '*' && glob[i + 1] === '*') {
      r += glob[i + 2] === '/' ? '(?:.*/)?' : '.*'
      i += glob[i + 2] === '/' ? 2 : 1
    } else if (c === '*') r += '[^/]*'
    else if (c === '?') r += '[^/]'
    else if (c === '{') (r += '(?:'), chaves++
    else if (c === '}' && chaves) (r += ')'), chaves--
    else if (c === ',' && chaves) r += '|'
    else r += c.replace(/[.+^$()|[\]\\]/g, '\\$&')
  }
  // Sem barra, vale em qualquer pasta (como o glob do ripgrep).
  return new RegExp(glob.includes('/') ? `^${r}$` : `(^|/)${r}$`)
}
