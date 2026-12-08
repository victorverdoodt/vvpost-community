// Benchmark de agentes na API RealWorld (célula do v2): as mesmas 3 tarefas nas 6 stacks de repos.mjs, nas duas
// variantes (baseline com docs/openapi.yml; vvpost com o catálogo importado da mesma especificação), com o método de
// ../reais/rodar.mjs: Claude Code headless, transcrição, correção automática, retomável e com o teto de custo.
//
//   npm run build
//   node bench/agentes/realworld/rodar.mjs --stacks gin,aspnet --rodadas 3 [--tarefas rw-busca,...] [--variantes baseline,vvpost]
//                                          [--modelo claude-haiku-5-5] [--paralelo 2] [--saida <pasta>] [--obk] [--agente vvpost|opencode]
//   node bench/agentes/realworld/rodar.mjs --linha-base [--stacks ...]   (só instala, constrói e mede a suíte no original)
//   node bench/agentes/realworld/rodar.mjs --stack gin --preparar <variante> <pasta>   (só monta o repositório)
//
// O que cada stack precisa na máquina (hurl 8, Postgres, JDK 17, SDK do .NET 10, Python 3.10) está em stacks.mjs.
// Cache em ~/.cache/vvpost-bench-realworld (VVPOST_BENCH_CACHE troca).
import '../legado.mjs'
import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BLOQUEADAS, binVvpost, claudeBin, comRefazer, ENV_PASSA, extratoresDaBancada, medir, PERMITIDAS as PERMITIDAS_LOJA, respostaFinal } from '../rodar.mjs'
import { paraJson, paraObk } from '../obk.mjs'
import { ehInfra, podeRodar, pulada, registrar } from '../v2/orcamento.mjs'
import { argumentosAgente, fimAgente, infraAgente } from '../vvpost-agente.mjs'
import { argumentosOpencode, ENV_OPENCODE, infraOpencode, medirOpencode, opencodeBin, respostaFinalOpencode, vigiaSilencio } from '../opencode.mjs'
import { garantirAmbiente } from './ambiente.mjs'
import { construir, contexto, subir, suite } from './app.mjs'
import { semearHomolog } from './api.mjs'
import { corrigir } from './corrigir.mjs'
import { SUITE, STACKS } from './repos.mjs'
import { bancoPg, DEFINICOES } from './stacks.mjs'

const AQUI = dirname(fileURLToPath(import.meta.url))
const RAIZ = resolve(AQUI, '../../..')
const CLI = join(RAIZ, 'out/main/cli.js')
const VARIANTES = ['baseline', 'vvpost']
export const TAREFAS = ['rw-busca', 'rw-stats', 'rw-consultar']
const CONECTOR = 'realworld-conduit-api'

// As regras da Loja sem as de npm (cada stack traz as suas ferramentas de construção).
const PERMITIDAS = PERMITIDAS_LOJA.filter((p) => !/^Bash\((npm|node)/.test(p))

function args() {
  const a = process.argv.slice(2)
  const op = { agente: 'claude', obk: false, stacks: STACKS.map((s) => s.id), rodadas: 1, tarefas: TAREFAS, variantes: VARIANTES, modelo: null, paralelo: 2, saida: null, preparar: null, linhaBase: false }
  for (let i = 0; i < a.length; i++) {
    const v = a[i + 1]
    if (a[i] === '--stacks' || a[i] === '--stack') (op.stacks = v.split(',')), i++
    else if (a[i] === '--rodadas') (op.rodadas = Number(v)), i++
    else if (a[i] === '--tarefas') (op.tarefas = v.split(',')), i++
    else if (a[i] === '--variantes') (op.variantes = v.split(',')), i++
    else if (a[i] === '--modelo') (op.modelo = v), i++
    else if (a[i] === '--paralelo') (op.paralelo = Number(v)), i++
    else if (a[i] === '--saida') (op.saida = resolve(v)), i++
    else if (a[i] === '--obk') op.obk = true
    // O agente próprio do VVPost (../vvpost-agente.mjs) no lugar do Claude Code: sempre sobre o projeto em .obk.
    else if (a[i] === '--agente') (op.agente = v), i++
    else if (a[i] === '--linha-base') op.linhaBase = true
    else if (a[i] === '--preparar') (op.preparar = a.slice(i + 1, i + 3)), (i += 2)
  }
  return op
}

const git = (cwd, ...a) => spawnSync('git', ['-c', 'user.name=bench', '-c', 'user.email=bench@example.com', '-c', 'core.autocrlf=false', ...a], { cwd, encoding: 'utf8' })
const exigirGit = (cwd, ...a) => {
  const r = git(cwd, ...a)
  if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`)
  return r.stdout.trim()
}
const CACHE = () => process.env.VVPOST_BENCH_CACHE ?? join(homedir(), '.cache/vvpost-bench-realworld')

// O que não vai para a cópia do agente: histórico, artefatos de construção e bancos (node_modules vai: o Express
// precisa dele e o agente não tem rede para reinstalar).
const FORA = /[/\\](\.git|\.pronto|\.bench|dist|build|\.gradle|bin[/\\](Debug|Release)|obj|tmp|log|__pycache__|\.nx|[^/\\]*\.sqlite3?(-\w+)?|linha-base\.json|venv|requirements\.txt)$/
// Dentro do node_modules tudo vai (pacotes têm build/, dist/, lib/ de verdade). Um build/ com projeto dentro é código
// (o build/build.csproj do ASP.NET, que o Conduit.slnx lista): sem ele o `dotnet build` e o `dotnet test` da raiz
// falhavam nos dois braços.
const buildDeCodigo = (p) => /[/\\]build$/.test(p) && existsSync(join(p, 'build.csproj'))
export const copiar = (p) => /[/\\]node_modules[/\\]/.test(p) || !FORA.test(p) || buildDeCodigo(p)
const ignorar = (destino) => ['', '# benchmark', '.bench/', '.env*', '*.sqlite', '*.sqlite3*', '.nx/', 'node_modules/', 'dist/', ...(buildDeCodigo(join(destino, 'build')) ? ['build/bin/', 'build/obj/'] : ['build/']), '.gradle/', '__pycache__/', 'obj/', 'bin/Debug/', 'bin/Release/', 'vvpost/.cofre/', ''].join('\n')

/** A suíte hurl oficial e a especificação, no commit fixado. */
function obterSuite() {
  const dir = join(CACHE(), `realworld-${SUITE.commit.slice(0, 7)}`)
  if (!existsSync(join(dir, '.pronto'))) {
    rmSync(dir, { recursive: true, force: true })
    exigirGit(CACHE(), 'clone', '-q', SUITE.url, dir)
    exigirGit(dir, '-c', 'advice.detachedHead=false', 'checkout', '-q', SUITE.commit)
    writeFileSync(join(dir, '.pronto'), SUITE.commit + '\n')
  }
  return { dir, hurl: join(dir, 'specs/api/hurl'), spec: join(dir, 'specs/api/openapi.yml') }
}

/**
 * A stack no commit fixado, com as dependências instaladas, e a linha de base: as requisições da suíte oficial que o
 * código original passa (cada stack parte de onde está; o critério é não perder nenhuma).
 */
export async function obterStack(id, suiteRw) {
  const s = STACKS.find((x) => x.id === id)
  if (!s) throw new Error(`stack desconhecida: ${id} (${STACKS.map((x) => x.id).join(', ')})`)
  const cache = join(CACHE(), `${id}-${s.commit.slice(0, 7)}`)
  const src = join(cache, 'src')
  mkdirSync(cache, { recursive: true })
  if (!existsSync(join(src, '.pronto'))) {
    rmSync(src, { recursive: true, force: true })
    exigirGit(cache, 'clone', '-q', s.url, src)
    exigirGit(src, '-c', 'advice.detachedHead=false', 'checkout', '-q', s.commit)
    DEFINICOES[id].instalar(src, cache)
    writeFileSync(join(src, '.pronto'), s.commit + '\n')
  }
  if (id === 'fastapi') DEFINICOES[id].instalar(src, cache)
  const arqBase = join(cache, 'linha-base.json')
  if (!existsSync(arqBase)) {
    const base = mkdtempSync(join(tmpdir(), `vvpost-rw-base-${id}-`))
    try {
      const dir = join(base, 'app')
      cpSync(src, dir, { recursive: true, filter: copiar })
      const ctx = await contexto(id, base, cache)
      const b = construir(id, dir, ctx)
      if (!b.ok) throw new Error(`${id}: o código original não constrói: ${b.erro}`)
      const app = await subir(id, dir, ctx)
      if (!app.pronto) throw new Error(`${id}: o código original não sobe: ${app.saida().slice(-1500)}`)
      try {
        const r = suite(suiteRw.hurl, app.url, join(base, 'hurl'))
        writeFileSync(arqBase, JSON.stringify({ stack: id, commit: s.commit, suite: SUITE.commit, ...r }, null, 2) + '\n')
      } finally {
        await app.fechar()
      }
    } finally {
      // No Windows, um processo da rodada pode segurar a pasta por um tempo: tenta de novo e, sem conseguir, deixa a pasta
      // no temp em vez de derrubar a célula.
      try {
        rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
      } catch {}
    }
  }
  return { def: s, cache, src, linhaBase: JSON.parse(readFileSync(arqBase, 'utf8')) }
}

/** O catálogo do VVPost importado da especificação RealWorld, como quem adota o VVPost faria. Um só para as 6 stacks. */
function obterCatalogo(suiteRw) {
  const catalogo = join(CACHE(), `catalogo-${SUITE.commit.slice(0, 7)}`)
  if (existsSync(join(catalogo, '.pronto'))) return catalogo
  rmSync(catalogo, { recursive: true, force: true })
  mkdirSync(join(catalogo, 'openapi'), { recursive: true })
  const spec = join(catalogo, 'openapi/realworld.yml')
  cpSync(suiteRw.spec, spec)
  const r = spawnSync(process.execPath, [CLI, 'import', spec, '--workspace', catalogo], { encoding: 'utf8', env: { ...process.env, VVPOST_VAULT_DIR: join(catalogo, '.cofre') } })
  if (r.status !== 0) throw new Error(`vvpost import: ${r.stderr || r.stdout}`)
  rmSync(join(catalogo, '.cofre'), { recursive: true, force: true })
  const base = join(catalogo, 'flows', CONECTOR, `${CONECTOR}.flow.vvpost.json`)
  const flow = JSON.parse(readFileSync(base, 'utf8'))
  flow.defaults.baseUrl = '{{CONDUIT_URL}}'
  flow.defaults.auth = { type: 'apiKey', name: 'Authorization', value: 'Token {{CONDUIT_TOKEN}}', in: 'header' }
  writeFileSync(base, JSON.stringify(flow, null, 2) + '\n')
  mkdirSync(join(catalogo, 'environments'), { recursive: true })
  writeFileSync(
    join(catalogo, 'environments/homolog.env.json'),
    JSON.stringify({
      $schema: 'https://vvpost.dev/schemas/v1/environment.json',
      id: 'homolog',
      name: 'Homologação',
      variables: {
        CONDUIT_URL: { type: 'string', value: 'http://127.0.0.1:__PORTA_HOMOLOG__/api' },
        CONDUIT_TOKEN: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true, description: 'Token da conta de homologação' }
      }
    }, null, 2) + '\n'
  )
  writeFileSync(join(catalogo, 'vvpost.docs.json'), JSON.stringify({ $schema: 'https://vvpost.dev/schemas/v1/docs.json', title: 'Conduit API (RealWorld)', toc: true }, null, 2) + '\n')
  writeFileSync(join(catalogo, '.pronto'), '')
  return catalogo
}

const regraVvpost = () => {
  const t = readFileSync(join(AQUI, '../vvpost/CLAUDE.md'), 'utf8')
  return t.slice(t.indexOf('<!-- vvpost:docs -->'))
}

function claudeMd(variante, s, porta) {
  const d = DEFINICOES[s.id]
  let t = readFileSync(join(AQUI, `CLAUDE.${variante}.md`), 'utf8')
  if (!porta) t = t.slice(0, t.indexOf('## Homologação')).trimEnd() + '\n'
  t = t.split('__LINGUAGEM__').join(s.linguagem).split('__CONSTRUIR__').join(d.comoConstruir).split('__TESTES__').join(d.testes).split('__PORTA_HOMOLOG__').join(String(porta))
  return variante === 'vvpost' ? `${t}\n${regraVvpost()}` : t
}

export function preparar(stk, catalogo, suiteRw, variante, destino, { porta = 0, token, cofre, obk = false } = {}) {
  mkdirSync(destino, { recursive: true })
  cpSync(stk.src, destino, { recursive: true, filter: copiar })
  appendFileSync(join(destino, '.gitignore'), ignorar(destino))
  if (variante === 'baseline') {
    mkdirSync(join(destino, 'docs'), { recursive: true })
    cpSync(suiteRw.spec, join(destino, 'docs/openapi.yml'))
    writeFileSync(join(destino, 'CLAUDE.md'), claudeMd('baseline', stk.def, porta))
    if (token) writeFileSync(join(destino, '.env.homolog'), `CONDUIT_URL=http://127.0.0.1:${porta}/api\nCONDUIT_TOKEN=${token}\n`)
  } else {
    cpSync(catalogo, join(destino, 'vvpost'), { recursive: true, filter: (p) => !p.endsWith('.pronto') })
    const env = join(destino, 'vvpost/environments/homolog.env.json')
    writeFileSync(env, readFileSync(env, 'utf8').split('__PORTA_HOMOLOG__').join(String(porta)))
    writeFileSync(join(destino, 'CLAUDE.md'), claudeMd('vvpost', stk.def, porta))
    if (obk) paraObk(join(destino, 'vvpost'))
    if (token) {
      const r = spawnSync(process.execPath, [CLI, 'secrets', 'set', 'homolog', 'CONDUIT_TOKEN', '--workspace', join(destino, 'vvpost')], { input: token, encoding: 'utf8', env: { ...process.env, VVPOST_VAULT_DIR: cofre } })
      if (r.status !== 0) throw new Error(`vvpost secrets set: ${r.stderr || r.stdout}`)
    }
    const r = spawnSync(process.execPath, [CLI, 'docs', 'skills', '--out', destino], { encoding: 'utf8' })
    if (r.status !== 0) throw new Error(`vvpost docs skills: ${r.stderr || r.stdout}`)
  }
  DEFINICOES[stk.def.id]?.repositorio?.(destino)
  exigirGit(destino, 'init', '-q', '-b', 'main')
  exigirGit(destino, 'add', '-A')
  exigirGit(destino, 'commit', '-qm', 'estado inicial')
  return destino
}

/** A homologação da tarefa de consulta: o código original no ar, com banco novo semeado pela API. */
async function iniciarHomolog(stk, base) {
  const dir = join(base, 'homolog')
  cpSync(stk.src, dir, { recursive: true, filter: copiar })
  const ctx = await contexto(stk.def.id, base, stk.cache)
  const b = construir(stk.def.id, dir, ctx)
  if (!b.ok) throw new Error(`homologação de ${stk.def.id} não constrói: ${b.erro}`)
  const app = await subir(stk.def.id, dir, ctx, { log: join(base, 'homolog.log') })
  if (!app.pronto) throw new Error(`homologação de ${stk.def.id} não sobe: ${app.saida().slice(-1500)}`)
  let sem
  try {
    sem = await semearHomolog(app.url)
  } catch (e) {
    await app.fechar()
    throw e
  }
  return { porta: ctx.porta, token: sem.token, esperado: sem.esperado, fechar: app.fechar }
}

function prompt(tarefa) {
  const texto = readFileSync(join(AQUI, 'tarefas', `${tarefa}.md`), 'utf8').trim()
  return ['Você está no repositório da Conduit API (RealWorld). Faça a tarefa abaixo do começo ao fim, sem perguntar nada.', '', texto].join('\n')
}

function mcpConfig(variante, repo, stats, userData) {
  if (variante !== 'vvpost') return { mcpServers: {} }
  return { mcpServers: { vvpost: { command: process.execPath, args: [join(RAIZ, 'out/main/mcp.js'), '--workspace', join(repo, 'vvpost'), '--repo', repo, '--stats', stats], env: { VVPOST_MCP_HISTORY: '0', VVPOST_USER_DATA: userData } } } }
}

// O PATH do agente: o que a stack precisa para construir (o venv do FastAPI, o JDK do Spring, o dotnet).
function caminhoStack(stk) {
  const extra = []
  if (stk.def.id === 'fastapi') extra.push(join(stk.cache, 'venv', process.platform === 'win32' ? 'Scripts' : 'bin'))
  if (stk.def.id === 'spring' && process.env.RW_JAVA_HOME) extra.push(join(process.env.RW_JAVA_HOME, 'bin'))
  if (stk.def.id === 'aspnet' && process.env.RW_DOTNET) extra.push(dirname(process.env.RW_DOTNET))
  return extra
}

const MARCADOR = 'TOKEN_HOMOLOG_DA_RODADA'
const semToken = (t, token) => (token ? t.split(token).join(MARCADOR) : t)

async function rodada(ctxGlobal, { stack, tarefa, variante, n, modelo, saida, obk, agente = 'claude' }) {
  const { stacks, catalogo, suiteRw, userData } = ctxGlobal
  const stk = stacks[stack]
  const nome = `${agente === 'vvpost' ? 'loop.' : agente === 'opencode' ? 'opencode.' : ''}${stack}.${tarefa}.${variante}.${n}`
  const pasta = join(saida, 'rodadas', nome)
  if (existsSync(join(pasta, 'resultado.json'))) return JSON.parse(readFileSync(join(pasta, 'resultado.json'), 'utf8'))
  if (!podeRodar()) {
    pulada(`realworld.${nome}`)
    console.log(`${nome}: fora, o teto de custo foi atingido`)
    return null
  }
  rmSync(pasta, { recursive: true, force: true })
  mkdirSync(pasta, { recursive: true })
  obk = (obk || agente === 'vvpost') && variante === 'vvpost'
  const base = mkdtempSync(join(tmpdir(), 'vvpost-bench-rw-'))
  let homolog = null
  try {
    if (tarefa === 'rw-consultar') homolog = await iniciarHomolog(stk, base)
  } catch (e) {
    // A homologação não subiu ou não semeou (ECONNRESET no fastapi): é infraestrutura, sem custo de agente. Refaz a
    // rodada em vez de derrubar a célula inteira.
    const motivo = `homologação: ${e.message}${e.cause?.code ? ` (${e.cause.code})` : ''}`.slice(0, 500)
    registrar(`realworld.${nome}`, 0, { infra: motivo })
    writeFileSync(join(pasta, 'infra.json'), JSON.stringify({ rodada: nome, motivo, custoUsd: 0 }, null, 2))
    try {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
    } catch {}
    console.log(`${nome}: infraestrutura (${motivo.slice(0, 120)})`)
    return { infra: true, pasta }
  }
  const repo = preparar(stk, catalogo, suiteRw, variante, join(base, 'conduit'), { porta: homolog?.porta, token: homolog?.token, cofre: join(base, 'cofre'), obk })
  const stats = join(pasta, 'mcp-stats.jsonl')
  const cfg = join(pasta, 'mcp.json')
  writeFileSync(cfg, JSON.stringify(mcpConfig(variante, repo, stats, userData), null, 2))
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => ENV_PASSA.test(k) || (agente === 'opencode' && ENV_OPENCODE.test(k))))
  env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = '1'
  env.VVPOST_VAULT_DIR = join(base, 'cofre')
  env.PYTHONDONTWRITEBYTECODE = '1'
  env.NX_DAEMON = 'false'
  env.NX_NO_CLOUD = 'true'
  if (process.env.RW_JAVA_HOME && stack === 'spring') env.JAVA_HOME = process.env.RW_JAVA_HOME
  if (process.env.DOTNET_ROOT) env.DOTNET_ROOT = process.env.DOTNET_ROOT
  env.PATH = [...caminhoStack(stk), env.PATH ?? env.Path].join(delimiter)
  if (variante === 'vvpost') {
    env.PATH = binVvpost(join(base, 'bin')) + delimiter + env.PATH
    env.VVPOST_USER_DATA = userData
  }
  if (agente === 'vvpost') env.CLAUDE_BIN = claudeBin()
  const bancoAgente = DEFINICOES[stack].bancoDoAgente ? await contexto(stack, base, stk.cache) : null
  if (bancoAgente) Object.assign(env, DEFINICOES[stack].bancoDoAgente(repo, bancoAgente))
  // O OpenCode recebe a configuração da rodada (MCP e permissões) por variável, sem nada gravado no repositório.
  const oc = agente === 'opencode' ? argumentosOpencode({ prompt: prompt(tarefa), modelo, mcp: mcpConfig(variante, repo, stats, userData), configDir: join(base, 'opencode-config') }) : null
  if (oc) Object.assign(env, oc.env)
  const argv = oc ? oc.argv : agente === 'vvpost' ? argumentosAgente({ repo, variante, prompt: prompt(tarefa), modelo, testes: DEFINICOES[stack].testes, permitidas: DEFINICOES[stack].ferramentas, tetoUsd: Number(process.env.BENCH_AGENTE_TETO_USD ?? 0.5), workspace: 'vvpost', base: ['git status', 'git diff', 'curl'] }) : [
    '-p', prompt(tarefa),
    '--output-format', 'stream-json', '--verbose',
    '--model', modelo ?? 'claude-haiku-5-5',
    '--permission-mode', 'acceptEdits',
    '--allowedTools', [...PERMITIDAS, ...DEFINICOES[stack].ferramentas, ...(variante === 'vvpost' ? ['mcp__vvpost'] : [])].join(','),
    '--disallowedTools', BLOQUEADAS.join(','),
    '--setting-sources', 'project',
    '--strict-mcp-config', '--mcp-config', cfg,
    '--max-turns', '80'
  ]
  const inicio = Date.now()
  const { out, err, code } = await new Promise((ok) => {
    const p = spawn(agente === 'vvpost' ? process.execPath : agente === 'opencode' ? opencodeBin() : claudeBin(), argv, { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    const limite = setTimeout(() => p.kill('SIGTERM'), 40 * 60_000)
    // O OpenCode sem cota trava em silêncio: o vigia o encerra antes dos 30 min (vigiaSilencio).
    const vigia = oc ? vigiaSilencio(p) : null
    p.stdout.on('data', (d) => {
      out += d
      vigia?.vivo()
    })
    p.stderr.on('data', (d) => (err += d))
    p.on('close', (code) => {
      clearTimeout(limite)
      vigia?.parar()
      ok({ out, err, code })
    })
  })
  if (homolog) await homolog.fechar()
  if (bancoAgente) {
    try {
      bancoPg(bancoAgente.nomeBanco, { apagar: true })
    } catch {
      // o banco fica; não muda o resultado
    }
  }
  const limpo = (t) => semToken(t, homolog?.token)
  writeFileSync(join(pasta, 'transcricao.jsonl'), limpo(out))
  if (err.trim()) writeFileSync(join(pasta, 'stderr.txt'), limpo(err))
  git(repo, 'add', '-A')
  writeFileSync(join(pasta, 'diff.patch'), limpo(git(repo, 'diff', '--cached', '--no-color', '--', '.', ':!node_modules').stdout))
  git(repo, 'reset', '-q')
  const linhas = out.split('\n').filter(Boolean)
  const infra = agente === 'opencode' ? infraOpencode(linhas, code) : agente === 'vvpost' && infraAgente(linhas).infra ? infraAgente(linhas) : ehInfra(linhas, err, code)
  if (infra.infra) {
    const custo = (agente === 'opencode' ? medirOpencode(linhas) : medir(linhas)).custoUsd ?? 0
    registrar(`realworld.${nome}`, custo, { infra: infra.motivo })
    writeFileSync(join(pasta, 'infra.json'), JSON.stringify({ rodada: nome, saidaCli: code, motivo: limpo(infra.motivo), custoUsd: custo }, null, 2))
    // No Windows, um processo da rodada pode segurar a pasta por um tempo: tenta de novo e, sem conseguir, deixa a pasta
    // no temp em vez de derrubar a célula.
    try {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
    } catch {}
    console.log(`${nome}: infraestrutura (${infra.motivo.slice(0, 120)})`)
    return { infra: true, pasta }
  }
  let voltaJson = null
  try {
    if (obk) voltaJson = paraJson(join(repo, 'vvpost'))
  } catch (e) {
    voltaJson = { ficaram: [{ file: 'vvpost', reason: e.message.slice(0, 300) }] }
  }
  const fimLoop = agente === 'vvpost' ? fimAgente(linhas) : null
  const metricas = oc ? medirOpencode(linhas, { duracaoMs: Date.now() - inicio, modelo: oc.argv[oc.argv.indexOf('-m') + 1] }) : agente === 'vvpost' ? { agente: 'vvpost', laco: fimLoop?.laco ?? null, portaoAgente: fimLoop?.portao ?? null, portaoLiberou: fimLoop?.portao ? fimLoop.portao.some((p) => p.liberou) : null, ...medir(linhas) } : { agente: 'claude', ...medir(linhas) }
  const resposta = oc ? respostaFinalOpencode(linhas) : respostaFinal(linhas)
  let correcao
  try {
    correcao = await corrigir(tarefa, variante, repo, { esperado: homolog?.esperado, resposta, token: homolog?.token, transcricao: out, ambiente: { stack, cache: stk.cache, suiteDir: suiteRw.hurl, linhaBase: stk.linhaBase, base, pasta } })
  } catch (e) {
    correcao = { ok: false, nota: 0, erro: e.message }
  }
  const linha = {
    rodada: nome,
    repo: `realworld-${stack}@${stk.def.commit.slice(0, 7)}`,
    stack,
    tarefa,
    variante,
    n,
    inicio: new Date(inicio).toISOString(),
    saidaCli: code,
    ...(variante === 'vvpost' && { config: { obk: !!obk } }),
    ...(voltaJson?.ficaram.length && { obkInvalido: voltaJson.ficaram }),
    ...metricas,
    ...(homolog && { homolog: { porta: homolog.porta, esperado: homolog.esperado } }),
    linhaBase: stk.linhaBase.passaram.length,
    resposta,
    qualidade: correcao
  }
  const gravar = JSON.parse(limpo(JSON.stringify(linha)))
  writeFileSync(join(pasta, 'resultado.json'), JSON.stringify(gravar, null, 2))
  appendFileSync(join(saida, 'rodadas.jsonl'), JSON.stringify(gravar) + '\n')
  registrar(`realworld.${nome}`, metricas.custoUsd)
  // No Windows, um processo da rodada pode segurar a pasta por um tempo: tenta de novo e, sem conseguir, deixa a pasta
  // no temp em vez de derrubar a célula.
  try {
    rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  } catch {}
  const falhas = Object.fromEntries(Object.entries(correcao.criterios ?? {}).filter(([, c]) => !c.ok).map(([k, c]) => [k, c.falhas]))
  console.log(`${nome}: ${metricas.passos} passos, US$ ${(metricas.custoUsd ?? 0).toFixed(2)}, qualidade ${correcao.nota?.toFixed(2)}${correcao.ok ? ' ✓' : ` ✗ ${JSON.stringify(correcao.erro ?? falhas).slice(0, 600)}`}`)
  return linha
}

async function main() {
  const op = args()
  if (!existsSync(join(RAIZ, 'out/main/mcp.js'))) throw new Error('rode npm run build antes')
  mkdirSync(CACHE(), { recursive: true })
  // hurl 8+ e, com o Spring, um JDK 17: acha ou baixa para o cache; sem conseguir, para aqui dizendo o que falta.
  const ferramentas = await garantirAmbiente(op.stacks, CACHE())
  console.log(`ferramentas: ${Object.entries(ferramentas).map(([k, v]) => `${k}=${v}`).join(', ')}`)
  const suiteRw = obterSuite()
  const stacks = {}
  for (const id of op.stacks) {
    stacks[id] = await obterStack(id, suiteRw)
    console.log(`${id}: linha de base ${stacks[id].linhaBase.passaram.length}/${stacks[id].linhaBase.total} requisições da suíte oficial`)
  }
  if (op.linhaBase) return
  const catalogo = obterCatalogo(suiteRw)
  if (op.preparar) {
    const [variante, pasta] = op.preparar
    console.log(preparar(stacks[op.stacks[0]], catalogo, suiteRw, variante, resolve(pasta), { obk: op.obk }))
    return
  }
  const userData = op.variantes.includes('vvpost') ? extratoresDaBancada() : null
  const saida = op.saida ?? join(AQUI, '../resultados', `${new Date().toISOString().slice(0, 10)}-realworld`)
  mkdirSync(saida, { recursive: true })
  writeFileSync(join(saida, 'linhas-base.json'), JSON.stringify(Object.fromEntries(Object.entries(stacks).map(([k, v]) => [k, { commit: v.def.commit, passaram: v.linhaBase.passaram.length, total: v.linhaBase.total }])), null, 2) + '\n')
  // Ordem intercalada (rodada, stack, tarefa, variante), para que a hora não favoreça uma variante.
  const fila = []
  for (let n = 1; n <= op.rodadas; n++) for (const stack of op.stacks) for (const tarefa of op.tarefas) for (const variante of op.variantes) fila.push({ stack, tarefa, variante, n, modelo: op.modelo, saida, obk: op.obk, agente: op.agente })
  const ctxGlobal = { stacks, catalogo, suiteRw, userData }
  const ativos = new Set()
  for (const item of fila) {
    while (ativos.size >= op.paralelo) await Promise.race(ativos)
    const p = comRefazer((x) => rodada(ctxGlobal, x), item).finally(() => ativos.delete(p))
    ativos.add(p)
  }
  await Promise.all(ativos)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e)
    process.exit(1)
  })
}
