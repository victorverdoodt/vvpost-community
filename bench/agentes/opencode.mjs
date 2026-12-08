// O OpenCode como agente do benchmark (--agente opencode): o mesmo pedido, o mesmo repositório e o mesmo MCP do VVPost,
// em `opencode run --format json`. O que muda em relação ao Claude Code, e que o benchmark quer medir: o OpenCode manda
// a definição de toda ferramenta do MCP em todo pedido (não há busca de ferramentas), lê o CLAUDE.md e as receitas de
// .claude/skills pela compatibilidade com o Claude Code e roda com qualquer provedor (os modelos grátis do OpenCode Zen
// rodam sem login nem chave).
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'

/** Variáveis que o OpenCode pode precisar de quem roda o benchmark: as chaves dos provedores e o executável. */
export const ENV_OPENCODE = /^(OPENCODE_API_KEY|OPENCODE_BIN|OPENROUTER_API_KEY|OPENAI_API_KEY|GEMINI_API_KEY|GOOGLE_GENERATIVE_AI_API_KEY|DEEPSEEK_API_KEY|GROQ_API_KEY|MISTRAL_API_KEY|CEREBRAS_API_KEY|NVIDIA_API_KEY|XDG_DATA_HOME)$/

/** O modelo quando a bancada não diz outro: grátis, sem login. */
export const MODELO_OPENCODE = 'opencode/deepseek-v4.1-flash-free'

// As ferramentas nativas do OpenCode com o nome das do Claude Code, para o resumo comparar as duas transcrições.
const NOMES = { bash: 'Bash', read: 'Read', edit: 'Edit', write: 'Write', patch: 'Edit', multiedit: 'Edit', apply_patch: 'Edit', glob: 'Glob', grep: 'Grep', list: 'LS', todowrite: 'TodoWrite', todoread: 'TodoRead', skill: 'Skill', webfetch: 'WebFetch', websearch: 'WebSearch', task: 'Agent' }

/** O nome da ferramenta na forma do Claude Code; a do MCP vem como `<servidor>_<ferramenta>`. */
export function nomeFerramenta(tool, servidores = ['vvpost']) {
  for (const s of servidores) if (tool.startsWith(`${s}_`)) return `mcp__${s}__${tool.slice(s.length + 1)}`
  return NOMES[tool] ?? tool
}

/**
 * O executável. No Windows o `opencode` global do npm é um .cmd, que o spawn sem shell não acha (ENOENT): vale o
 * opencode.exe do pacote da plataforma ao lado dele. OPENCODE_BIN escolhe outro.
 */
export function opencodeBin() {
  if (process.env.OPENCODE_BIN) return process.env.OPENCODE_BIN
  if (process.platform !== 'win32') return 'opencode'
  const onde = spawnSync('where', ['opencode'], { encoding: 'utf8' }).stdout ?? ''
  for (const achado of onde.split(/\r?\n/).filter(Boolean)) {
    if (/\.exe$/i.test(achado)) return achado
    for (const pacote of ['opencode-windows-x64', 'opencode-windows-x64-baseline', 'opencode-windows-arm64']) {
      for (const raiz of [join(dirname(achado), 'node_modules'), join(dirname(achado), 'node_modules', 'opencode-ai', 'node_modules')]) {
        const exe = join(raiz, pacote, 'bin', 'opencode.exe')
        if (existsSync(exe)) return exe
      }
    }
  }
  return 'opencode'
}

/**
 * A configuração da rodada, em OPENCODE_CONFIG_CONTENT (nada gravado no repositório do agente). Edita e roda comandos
 * sem pedir aprovação, como o Claude Code em acceptEdits com a lista de comandos; web e subagentes ficam fora, como lá.
 * O MCP do VVPost entra só na variante vvpost, com o mesmo comando e variáveis do Claude Code, mais o --nucleo.
 */
export function configOpencode({ mcp }) {
  const cfg = {
    $schema: 'https://opencode.ai/config.json',
    autoupdate: false,
    share: 'disabled',
    permission: { edit: 'allow', bash: 'allow', webfetch: 'deny', websearch: 'deny', task: 'deny', external_directory: 'deny', doom_loop: 'allow' },
    mcp: {}
  }
  for (const [nome, s] of Object.entries(mcp?.mcpServers ?? {})) {
    // Como o `vvpost connect` liga o OpenCode (src/main/mcp/connect.ts): com o núcleo, porque ele manda a definição de
    // toda ferramenta em todo pedido. Sem o núcleo, o prefixo fixo era 25 mil tokens contra 10 mil sem o VVPost.
    const args = nome === 'vvpost' && !(s.args ?? []).includes('--nucleo') ? [...(s.args ?? []), '--nucleo'] : (s.args ?? [])
    cfg.mcp[nome] = { type: 'local', command: [s.command, ...args], enabled: true, ...(s.env && { environment: s.env }), timeout: 120_000 }
  }
  return cfg
}

/** Os argumentos do `opencode run` e as variáveis que levam a configuração. */
export function argumentosOpencode({ prompt, modelo, mcp, configDir }) {
  const argv = ['run', '--format', 'json', '--pure', '-m', modelo ?? MODELO_OPENCODE, prompt]
  const env = {
    OPENCODE_CONFIG_CONTENT: JSON.stringify(configOpencode({ mcp })),
    OPENCODE_DISABLE_AUTOUPDATE: '1',
    OPENCODE_DISABLE_MODELS_FETCH: '0',
    // Sem o config global de quem roda (~/.config/opencode): só a da rodada.
    ...(configDir && { XDG_CONFIG_HOME: configDir })
  }
  return { argv, env }
}

const eventos = (linhas) => linhas.map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)

/** O erro que é do provedor (cota grátis, limite, rede), não do agente: a rodada não mediu nada e é refeita. */
export function infraOpencode(linhas, code = 0) {
  const ev = eventos(linhas)
  const erro = ev.find((e) => e.type === 'error')
  const msg = erro ? (erro.error?.data?.message ?? erro.error?.message ?? erro.error?.name ?? '') : ''
  const passos = ev.filter((e) => e.type === 'tool_use').length
  if (erro && /free usage limit|rate limit|quota|overloaded|429|5\d\d|ECONN|ETIMEDOUT|fetch failed|network/i.test(msg)) return { infra: true, motivo: `opencode: ${msg}` }
  if (!ev.length && code !== 0) return { infra: true, motivo: `opencode saiu com ${code} sem eventos` }
  if (erro && passos === 0 && !ev.some((e) => e.type === 'step_finish')) return { infra: true, motivo: `opencode: ${msg || 'erro antes do primeiro passo'}` }
  return { infra: false }
}

/**
 * Métricas de uma transcrição do `opencode run --format json`, na mesma forma do medir() do Claude Code.
 * Cada step_finish é uma requisição ao modelo, com o custo e os tokens dela.
 * @param {string[]} linhas
 * @param {{ duracaoMs?: number | null, modelo?: string | null }} [opcoes]
 */
export function medirOpencode(linhas, { duracaoMs = null, modelo = null } = {}) {
  const ev = eventos(linhas)
  const usos = []
  const erros = []
  /** @type {Record<string, number>} */
  const caracteres = {}
  for (const e of ev.filter((e) => e.type === 'tool_use')) {
    const nome = nomeFerramenta(e.part?.tool ?? '?')
    usos.push(nome)
    const st = e.part?.state ?? {}
    if (st.status === 'error' || st.error) erros.push(nome)
    const saida = typeof st.output === 'string' ? st.output : st.error ? String(st.error) : ''
    caracteres[nome] = (caracteres[nome] ?? 0) + saida.length
  }
  /** @type {Record<string, number>} */
  const porFerramenta = {}
  for (const n of usos) porFerramenta[n] = (porFerramenta[n] ?? 0) + 1
  const fins = ev.filter((e) => e.type === 'step_finish').map((e) => e.part ?? {})
  const t = { entrada: 0, escritaCache: 0, leituraCache: 0, saida: 0 }
  let custo = 0
  for (const f of fins) {
    const k = f.tokens ?? {}
    t.entrada += k.input ?? 0
    t.escritaCache += k.cache?.write ?? 0
    t.leituraCache += k.cache?.read ?? 0
    t.saida += (k.output ?? 0) + (k.reasoning ?? 0)
    custo += f.cost ?? 0
  }
  const primeiro = fins[0]?.tokens
  return {
    agente: 'opencode',
    claudeCode: null,
    modelo,
    ferramentasDisponiveis: [],
    mcp: [],
    turnos: fins.length,
    passos: usos.length,
    passosMcp: usos.filter((n) => n.startsWith('mcp__')).length,
    errosDeFerramenta: erros.length,
    ferramentasComErro: erros,
    negadas: [],
    porFerramenta,
    caracteresPorFerramenta: caracteres,
    ferramentasCarregadas: [],
    tokens: { ...t, total: t.entrada + t.escritaCache + t.leituraCache + t.saida },
    requisicoes: fins.length,
    contexto1: primeiro ? (primeiro.input ?? 0) + (primeiro.cache?.read ?? 0) + (primeiro.cache?.write ?? 0) : null,
    escritaCache1: primeiro?.cache?.write ?? null,
    // O preço que o OpenCode registra para o modelo: 0 nos grátis do Zen.
    custoUsd: fins.length ? custo : null,
    custoPorModelo: modelo && fins.length ? { [modelo]: custo } : {},
    duracaoMs,
    terminou: fins.at(-1)?.reason === 'stop' && !ev.some((e) => e.type === 'error')
  }
}

/** O texto final do agente: o texto da última requisição que escreveu algo. */
export function respostaFinalOpencode(linhas) {
  const ev = eventos(linhas)
  let atual = []
  let ultimo = []
  for (const e of ev) {
    if (e.type === 'step_start') atual = []
    else if (e.type === 'text' && e.part?.text) {
      atual.push(e.part.text)
      ultimo = atual
    }
  }
  return ultimo.join('\n').trim()
}

/**
 * Com a cota grátis no fim, o OpenCode fica tentando de novo sem escrever nada e só sai pelo tempo da rodada (30 min).
 * Este vigia encerra o processo depois de `ms` sem nenhuma linha na saída; a rodada cai como infraestrutura (sem
 * eventos) e é refeita. Chame `vivo()` a cada dado recebido e `parar()` no fim.
 * @param {import('node:child_process').ChildProcess} p
 */
export function vigiaSilencio(p, ms = Number(process.env.BENCH_OPENCODE_SILENCIO_MS ?? 10 * 60_000)) {
  let t = setTimeout(() => p.kill('SIGTERM'), ms)
  return {
    vivo() {
      clearTimeout(t)
      t = setTimeout(() => p.kill('SIGTERM'), ms)
    },
    parar: () => clearTimeout(t)
  }
}
