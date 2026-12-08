// Benchmark de agentes em repositórios reais de terceiros: o mesmo método de ../rodar.mjs (as duas variantes,
// Claude Code headless, transcrição e correção automática), num repositório público fixado num commit, em vez da
// Loja de exemplo. Metodologia em docs/benchmark-agentes.md, seção "Repositórios reais".
//
//   npm run build
//   node bench/agentes/reais/rodar.mjs --repo microblog --rodadas 5 [--tarefas mb-filtro,...] [--variantes baseline,vvpost]
//                                      [--modelo claude-sonnet-5-5] [--paralelo 3] [--saida <pasta>] [--agente claude|opencode]
//   node bench/agentes/reais/rodar.mjs --repo microblog --preparar <variante> <pasta>   (só monta o repositório)
//   --obk: o projeto do VVPost em .obk (benchmark v2). Retomável e com o teto de custo, como o ../rodar.mjs.
//
// Precisa de git, python3 (com venv) e acesso ao GitHub e ao PyPI: o repositório e as dependências dele
// ficam em cache em ~/.cache/vvpost-bench-reais.
import '../legado.mjs'
import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { claudeBin, comRefazer, medir, respostaFinal } from '../rodar.mjs'
import { paraJson, paraObk } from '../obk.mjs'
import { ehInfra, podeRodar, pulada, registrar } from '../v2/orcamento.mjs'
import { REPOS } from './repos.mjs'
import { argumentosOpencode, ENV_OPENCODE, infraOpencode, medirOpencode, opencodeBin, respostaFinalOpencode, vigiaSilencio } from '../opencode.mjs'
import { corrigir } from './corrigir.mjs'

// No Windows o venv guarda os executáveis em Scripts\ e o Python é python.exe.
export const venvBin = (venv) => join(venv, process.platform === 'win32' ? 'Scripts' : 'bin')
export const venvPython = (venv) => join(venvBin(venv), process.platform === 'win32' ? 'python.exe' : 'python')
const AQUI = dirname(fileURLToPath(import.meta.url))
const RAIZ = resolve(AQUI, '../../..')
const CLI = join(RAIZ, 'out/main/cli.js')
const VARIANTES = ['baseline', 'vvpost']

// As mesmas regras do benchmark da Loja, com o Python no lugar do npm. Web e subagentes ficam fora.
const PERMITIDAS = [
  'Read', 'Edit', 'Write', 'Glob', 'Grep', 'TodoWrite',
  'Bash(python:*)', 'Bash(python3:*)', 'Bash(pytest:*)', 'Bash(flask:*)', 'Bash(git status:*)', 'Bash(git diff:*)',
  'Bash(git rm:*)', 'Bash(git mv:*)', 'Bash(ls:*)', 'Bash(grep:*)', 'Bash(cat:*)', 'Bash(head:*)', 'Bash(tail:*)',
  'Bash(find:*)', 'Bash(wc:*)', 'Bash(sed:*)', 'Bash(curl:*)', 'Bash(vvpost:*)', 'Skill'
]
const BLOQUEADAS = ['WebSearch', 'WebFetch', 'Agent', 'Task', 'PowerShell']
const ENV_PASSA = /^(PATH|HOME|DISPLAY|XAUTHORITY|LANG|LC_ALL|TERM|TMPDIR|USER|SHELL|https?_proxy|HTTPS?_PROXY|no_proxy|NO_PROXY|GLOBAL_AGENT_.*|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE|REQUESTS_CA_BUNDLE|ANTHROPIC_.*|CLAUDE_SESSION_INGRESS_TOKEN_FILE|CLAUDE_CODE_OAUTH_TOKEN)$/

function args() {
  const a = process.argv.slice(2)
  const op = { obk: false, repo: 'microblog', rodadas: 1, tarefas: null, variantes: VARIANTES, modelo: null, paralelo: 3, saida: null, preparar: null, agente: 'claude' }
  for (let i = 0; i < a.length; i++) {
    const v = a[i + 1]
    if (a[i] === '--repo') (op.repo = v), i++
    else if (a[i] === '--rodadas') (op.rodadas = Number(v)), i++
    else if (a[i] === '--tarefas') (op.tarefas = v.split(',')), i++
    else if (a[i] === '--variantes') (op.variantes = v.split(',')), i++
    else if (a[i] === '--modelo') (op.modelo = v), i++
    else if (a[i] === '--paralelo') (op.paralelo = Number(v)), i++
    else if (a[i] === '--saida') (op.saida = resolve(v)), i++
    else if (a[i] === '--obk') op.obk = true
    // O OpenCode (../opencode.mjs) no lugar do Claude Code, com o mesmo pedido e o mesmo MCP.
    else if (a[i] === '--agente') (op.agente = v), i++
    else if (a[i] === '--preparar') (op.preparar = a.slice(i + 1, i + 3)), (i += 2)
  }
  return op
}

const rodar = (cmd, argv, opts = {}) => {
  const r = spawnSync(cmd, argv, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts })
  if (r.status !== 0) throw new Error(`${cmd} ${argv.join(' ')}: ${(r.stderr || r.stdout || '').slice(-2000)}`)
  return r.stdout
}
const git = (cwd, ...a) => spawnSync('git', ['-c', 'user.name=bench', '-c', 'user.email=bench@example.com', ...a], { cwd, encoding: 'utf8' })

/**
 * O repositório no commit fixado, o ambiente virtual com as dependências dele e o catálogo do VVPost importado
 * da descrição OpenAPI que o código gera. Tudo em cache: a primeira chamada clona, instala e importa.
 */
export function obterRepo(def) {
  const cache = join(process.env.VVPOST_BENCH_CACHE ?? join(homedir(), '.cache/vvpost-bench-reais'), `${def.nome}-${def.commit.slice(0, 7)}`)
  const src = join(cache, 'src')
  const venv = join(cache, 'venv')
  if (!existsSync(join(src, '.pronto'))) {
    rmSync(src, { recursive: true, force: true })
    rodar('git', ['clone', '-q', def.url, src])
    rodar('git', ['-c', 'advice.detachedHead=false', 'checkout', '-q', def.commit], { cwd: src })
    writeFileSync(join(src, '.pronto'), def.commit + '\n')
  }
  if (!existsSync(join(venv, '.pronto'))) {
    rmSync(venv, { recursive: true, force: true })
    rodar('python3', ['-m', 'venv', venv])
    // Os requirements fixados, com as trocas que o Python de hoje pede (repos.mjs diz quais e por quê).
    const reqs = def.requirements.map((f) => {
      let t = readFileSync(join(src, f), 'utf8')
      for (const [de, para] of Object.entries(def.trocasRequirements ?? {})) t = t.replace(new RegExp(`^${de}==.*$`, 'm'), `${de}==${para}`)
      const destino = join(cache, f.replace(/\//g, '_'))
      writeFileSync(destino, t)
      return destino
    })
    rodar(venvPython(venv), ['-m', 'pip', 'install', '-q', ...reqs.flatMap((r) => ['-r', r])])
    writeFileSync(join(venv, '.pronto'), '')
  }
  const catalogo = join(cache, 'catalogo')
  if (!existsSync(join(catalogo, '.pronto'))) gerarCatalogo(def, src, venv, catalogo)
  return { cache, src, venv, catalogo }
}

// A descrição OpenAPI que o código gera, importada pelo importador do VVPost, como quem adota o VVPost faria.
function gerarCatalogo(def, src, venv, catalogo) {
  rmSync(catalogo, { recursive: true, force: true })
  mkdirSync(join(catalogo, 'openapi'), { recursive: true })
  const spec = join(catalogo, 'openapi', def.spec)
  cpSync(join(AQUI, def.nome, 'exportar_spec.py'), join(src, '.exportar_spec.py'))
  rodar(venvPython(venv), ['.exportar_spec.py', spec], { cwd: src })
  rmSync(join(src, '.exportar_spec.py'))
  rodar(process.execPath, [CLI, 'import', spec, '--workspace', catalogo], { env: { ...process.env, VVPOST_VAULT_DIR: join(catalogo, '.cofre') } })
  rmSync(join(catalogo, '.cofre'), { recursive: true, force: true })
  // O conector base aponta para o ambiente e fica ligado à spec do código (o `sync_openapi` relê dali).
  const base = join(catalogo, 'flows', def.conector, `${def.conector}.flow.vvpost.json`)
  const flow = JSON.parse(readFileSync(base, 'utf8'))
  flow.defaults.baseUrl = `{{${def.varUrl}}}`
  flow.defaults.auth.token = `{{${def.varToken}}}`
  flow.source.location = `openapi/${def.spec}`
  writeFileSync(base, JSON.stringify(flow, null, 2) + '\n')
  mkdirSync(join(catalogo, 'environments'), { recursive: true })
  writeFileSync(
    join(catalogo, 'environments/homolog.env.json'),
    JSON.stringify({
      $schema: 'https://vvpost.dev/schemas/v1/environment.json',
      id: 'homolog',
      name: 'Homologação',
      variables: {
        [def.varUrl]: { type: 'string', value: 'http://127.0.0.1:__PORTA_HOMOLOG__' },
        [def.varToken]: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true, description: 'Token de acesso na homologação' }
      }
    }, null, 2) + '\n'
  )
  writeFileSync(join(catalogo, 'vvpost.docs.json'), JSON.stringify({ $schema: 'https://vvpost.dev/schemas/v1/docs.json', title: def.titulo, toc: true }, null, 2) + '\n')
  writeFileSync(join(catalogo, '.pronto'), '')
}

function trocar(arquivo, trocas) {
  let t = readFileSync(arquivo, 'utf8')
  for (const [de, para] of Object.entries(trocas)) t = t.split(de).join(String(para))
  writeFileSync(arquivo, t)
}

// A regra do VVPost no CLAUDE.md, a mesma do benchmark da Loja (o que o `vvpost connect` escreve).
const regraVvpost = () => {
  const t = readFileSync(join(AQUI, '../vvpost/CLAUDE.md'), 'utf8')
  return t.slice(t.indexOf('<!-- vvpost:docs -->'))
}

export function preparar(def, repo, variante, destino, { porta = 0, token, cofre, obk = false } = {}) {
  mkdirSync(destino, { recursive: true })
  cpSync(repo.src, destino, { recursive: true, filter: (s) => !/[/\\](\.git|\.pronto|__pycache__)$/.test(s) })
  const dir = join(AQUI, def.nome)
  cpSync(join(dir, 'exportar_spec.py'), join(destino, 'exportar_spec.py'))
  appendFileSync(join(destino, '.gitignore'), '\n# benchmark\n.env*\n*.sqlite\n')
  if (variante === 'baseline') {
    mkdirSync(join(destino, 'docs'), { recursive: true })
    cpSync(join(repo.catalogo, 'openapi', def.spec), join(destino, 'docs/openapi.json'))
    writeFileSync(join(destino, 'CLAUDE.md'), readFileSync(join(dir, 'CLAUDE.baseline.md'), 'utf8').split('__PORTA_HOMOLOG__').join(String(porta)))
    if (token) writeFileSync(join(destino, '.env.homolog'), `${def.varUrl}=http://127.0.0.1:${porta}\n${def.varToken}=${token}\n`)
  } else {
    cpSync(repo.catalogo, join(destino, 'vvpost'), { recursive: true, filter: (s) => !s.endsWith('.pronto') })
    trocar(join(destino, 'vvpost/environments/homolog.env.json'), { __PORTA_HOMOLOG__: porta })
    // O comando que regenera a spec, no vínculo do conector: o `sync_code` (e o `vvpost sync`) roda antes de aplicar.
    const base = join(destino, 'vvpost/flows', def.conector, `${def.conector}.flow.vvpost.json`)
    const flow = JSON.parse(readFileSync(base, 'utf8'))
    flow.source.command = `python exportar_spec.py vvpost/openapi/${def.spec}`
    writeFileSync(base, JSON.stringify(flow, null, 2) + '\n')
    writeFileSync(join(destino, 'CLAUDE.md'), readFileSync(join(dir, 'CLAUDE.vvpost.md'), 'utf8') + '\n' + regraVvpost())
    if (obk) paraObk(join(destino, 'vvpost'))
    if (token) {
      const r = spawnSync(process.execPath, [CLI, 'secrets', 'set', 'homolog', def.varToken, '--workspace', join(destino, 'vvpost')], { input: token, encoding: 'utf8', env: { ...process.env, VVPOST_VAULT_DIR: cofre } })
      if (r.status !== 0) throw new Error(`vvpost secrets set: ${r.stderr || r.stdout}`)
    }
    // As receitas do VVPost em .claude/skills, como o install_agent_rules deixa o repositório.
    rodar(process.execPath, [CLI, 'docs', 'skills', '--out', destino])
  }
  git(destino, 'init', '-q', '-b', 'main')
  git(destino, 'add', '-A')
  git(destino, 'commit', '-qm', 'estado inicial')
  return destino
}

const portaLivre = () =>
  new Promise((ok, erro) => {
    const s = createServer()
    s.once('error', erro)
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address()
      s.close(() => ok(port))
    })
  })

/** A homologação: o código do commit fixado no ar, com um banco semeado só da rodada e um token novo. */
async function iniciarHomolog(def, repo, base) {
  const porta = await portaLivre()
  const env = { ...process.env, DATABASE_URL: `sqlite:///${join(base, 'homolog.sqlite')}`, SECRET_KEY: randomBytes(16).toString('hex'), ACCESS_TOKEN_MINUTES: '1440', PYTHONDONTWRITEBYTECODE: '1' }
  const sem = JSON.parse(rodar(venvPython(repo.venv), [join(AQUI, def.nome, 'semear.py')], { cwd: repo.src, env }))
  const p = spawn(venvPython(repo.venv), ['-m', 'flask', '--app', def.appFlask, 'run', '--port', String(porta), '--no-reload'], { cwd: repo.src, env, stdio: 'ignore' })
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${porta}${def.saude}`, { headers: { Authorization: `Bearer ${sem.token}` } })
      if (r.ok) break
    } catch {
      // ainda subindo
    }
    await new Promise((ok) => setTimeout(ok, 200))
  }
  return { porta, token: sem.token, esperado: sem.esperado, fechar: () => new Promise((ok) => (p.exitCode !== null ? ok() : (p.once('exit', ok), p.kill('SIGTERM')))) }
}

function prompt(def, tarefa) {
  const texto = readFileSync(join(AQUI, def.nome, 'tarefas', `${tarefa}.md`), 'utf8').trim()
  return [`Você está no repositório da ${def.titulo}. Faça a tarefa abaixo do começo ao fim, sem perguntar nada.`, '', texto].join('\n')
}

function mcpConfig(variante, repo, stats) {
  if (variante !== 'vvpost') return { mcpServers: {} }
  return { mcpServers: { vvpost: { command: process.execPath, args: [join(RAIZ, 'out/main/mcp.js'), '--workspace', join(repo, 'vvpost'), '--repo', repo, '--stats', stats], env: { VVPOST_MCP_HISTORY: '0' } } } }
}

function binVvpost(dir) {
  mkdirSync(dir, { recursive: true })
  const f = join(dir, 'vvpost')
  writeFileSync(f, `#!/bin/sh\nexec "${process.execPath}" "${CLI}" "$@"\n`)
  chmodSync(f, 0o755)
  return dir
}

// O token é de mentira e só da rodada, mas nos dados gravados vira um marcador fixo.
const MARCADOR = 'TOKEN_HOMOLOG_DA_RODADA'
const semToken = (t, token) => (token ? t.split(token).join(MARCADOR) : t)

async function rodada(def, repoCache, { tarefa, variante, n, modelo, saida, obk, agente = 'claude' }) {
  const nome = `${agente === 'opencode' ? 'opencode.' : ''}${tarefa}.${variante}.${n}`
  const pasta = join(saida, 'rodadas', nome)
  if (existsSync(join(pasta, 'resultado.json'))) return JSON.parse(readFileSync(join(pasta, 'resultado.json'), 'utf8'))
  if (!podeRodar()) {
    pulada(`${def.nome}.${nome}`)
    console.log(`${nome}: fora, o teto de custo foi atingido`)
    return null
  }
  rmSync(pasta, { recursive: true, force: true })
  mkdirSync(pasta, { recursive: true })
  obk = obk && variante === 'vvpost'
  const base = mkdtempSync(join(tmpdir(), 'vvpost-bench-reais-'))
  const homolog = await iniciarHomolog(def, repoCache, base)
  const repo = preparar(def, repoCache, variante, join(base, def.nome), { porta: homolog.porta, token: homolog.token, cofre: join(base, 'cofre'), obk })
  const stats = join(pasta, 'mcp-stats.jsonl')
  const cfg = join(pasta, 'mcp.json')
  writeFileSync(cfg, JSON.stringify(mcpConfig(variante, repo, stats), null, 2))
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => ENV_PASSA.test(k) || (agente === 'opencode' && ENV_OPENCODE.test(k))))
  env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = '1'
  env.VVPOST_VAULT_DIR = join(base, 'cofre')
  env.PYTHONDONTWRITEBYTECODE = '1'
  // O ambiente virtual do repositório no PATH: `python` e `pytest` são os dele, nas duas variantes.
  env.PATH = venvBin(repoCache.venv) + delimiter + env.PATH
  if (variante === 'vvpost') env.PATH = binVvpost(join(base, 'bin')) + delimiter + env.PATH
  const oc = agente === 'opencode' ? argumentosOpencode({ prompt: prompt(def, tarefa), modelo, mcp: mcpConfig(variante, repo, stats), configDir: join(base, 'opencode-config') }) : null
  if (oc) Object.assign(env, oc.env)
  const argv = oc ? oc.argv : [
    '-p', prompt(def, tarefa),
    '--output-format', 'stream-json', '--verbose',
    '--model', modelo ?? 'claude-sonnet-5-5',
    '--permission-mode', 'acceptEdits',
    '--allowedTools', [...PERMITIDAS, ...(variante === 'vvpost' ? ['mcp__vvpost'] : [])].join(','),
    '--disallowedTools', BLOQUEADAS.join(','),
    '--setting-sources', 'project',
    '--strict-mcp-config', '--mcp-config', cfg,
    '--max-turns', '80'
  ]
  const inicio = Date.now()
  return new Promise((ok) => {
    const p = spawn(oc ? opencodeBin() : claudeBin(), argv, { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    const limite = setTimeout(() => p.kill('SIGTERM'), 30 * 60_000)
    // O OpenCode sem cota trava em silêncio: o vigia o encerra antes dos 30 min (vigiaSilencio).
    const vigia = oc ? vigiaSilencio(p) : null
    p.stdout.on('data', (d) => {
      out += d
      vigia?.vivo()
    })
    p.stderr.on('data', (d) => (err += d))
    p.on('close', async (code) => {
      clearTimeout(limite)
      vigia?.parar()
      await homolog.fechar()
      const limpo = (t) => semToken(t, homolog.token)
      writeFileSync(join(pasta, 'transcricao.jsonl'), limpo(out))
      if (err.trim()) writeFileSync(join(pasta, 'stderr.txt'), limpo(err))
      git(repo, 'add', '-A')
      writeFileSync(join(pasta, 'diff.patch'), limpo(git(repo, 'diff', '--cached', '--no-color').stdout))
      const linhas = out.split('\n').filter(Boolean)
      const infra = oc ? infraOpencode(linhas, code) : ehInfra(linhas, err, code)
      if (infra.infra) {
        const custo = (oc ? medirOpencode(linhas) : medir(linhas)).custoUsd ?? 0
        registrar(`${def.nome}.${nome}`, custo, { infra: infra.motivo })
        writeFileSync(join(pasta, 'infra.json'), JSON.stringify({ rodada: nome, saidaCli: code, motivo: limpo(infra.motivo), custoUsd: custo }, null, 2))
        // No Windows, um processo da rodada (daemon do Gradle, servidor que o agente subiu) pode segurar a pasta por um
        // tempo: tenta de novo e, sem conseguir, deixa a pasta no temp em vez de derrubar a célula.
        try {
          rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
        } catch {}
        console.log(`${nome}: infraestrutura (${infra.motivo.slice(0, 120)})`)
        return ok({ infra: true, pasta })
      }
      let voltaJson = null
      try {
        if (obk) voltaJson = paraJson(join(repo, 'vvpost'))
      } catch (e) {
        voltaJson = { ficaram: [{ file: 'vvpost', reason: e.message.slice(0, 300) }] }
      }
      const metricas = oc ? medirOpencode(linhas, { duracaoMs: Date.now() - inicio, modelo: oc.argv[oc.argv.indexOf('-m') + 1] }) : { agente: 'claude', ...medir(linhas) }
      const resposta = oc ? respostaFinalOpencode(linhas) : respostaFinal(linhas)
      let correcao
      try {
        correcao = corrigir(def, tarefa, variante, repo, { esperado: homolog.esperado, resposta, token: homolog.token, transcricao: out, python: venvPython(repoCache.venv) })
      } catch (e) {
        correcao = { ok: false, nota: 0, erro: e.message }
      }
      const linha = { rodada: nome, repo: `${def.nome}@${def.commit.slice(0, 7)}`, tarefa, variante, n, inicio: new Date(inicio).toISOString(), saidaCli: code, ...(variante === 'vvpost' && { config: { obk: !!obk } }), ...(voltaJson?.ficaram.length && { obkInvalido: voltaJson.ficaram }), ...metricas, homolog: { porta: homolog.porta, esperado: homolog.esperado }, resposta, qualidade: correcao }
      const gravar = JSON.parse(limpo(JSON.stringify(linha)))
      writeFileSync(join(pasta, 'resultado.json'), JSON.stringify(gravar, null, 2))
      appendFileSync(join(saida, 'rodadas.jsonl'), JSON.stringify(gravar) + '\n')
      registrar(`${def.nome}.${nome}`, metricas.custoUsd)
      // No Windows, um processo da rodada (daemon do Gradle, servidor que o agente subiu) pode segurar a pasta por um
      // tempo: tenta de novo e, sem conseguir, deixa a pasta no temp em vez de derrubar a célula.
      try {
        rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
      } catch {}
      console.log(`${nome}: ${metricas.passos} passos, US$ ${(metricas.custoUsd ?? 0).toFixed(2)}, qualidade ${correcao.nota?.toFixed(2)}${correcao.ok ? ' ✓' : ` ✗ ${JSON.stringify(Object.fromEntries(Object.entries(correcao.criterios ?? {}).filter(([, c]) => !c.ok).map(([k, c]) => [k, c.falhas])))}`}`)
      ok(linha)
    })
  })
}

async function main() {
  const op = args()
  const def = REPOS[op.repo]
  if (!def) throw new Error(`repositório desconhecido: ${op.repo} (${Object.keys(REPOS).join(', ')})`)
  if (!existsSync(join(RAIZ, 'out/main/mcp.js'))) throw new Error('rode npm run build antes')
  const repo = obterRepo(def)
  if (op.preparar) {
    const [variante, pasta] = op.preparar
    console.log(preparar(def, repo, variante, resolve(pasta)))
    return
  }
  const tarefas = op.tarefas ?? readdirSync(join(AQUI, def.nome, 'tarefas')).map((f) => f.replace(/\.md$/, ''))
  const saida = op.saida ?? join(AQUI, '../resultados', `${new Date().toISOString().slice(0, 10)}-reais-${def.nome}`)
  mkdirSync(saida, { recursive: true })
  // Ordem intercalada (rodada, tarefa, variante), para que a hora não favoreça uma variante.
  const fila = []
  for (let n = 1; n <= op.rodadas; n++) for (const tarefa of tarefas) for (const variante of op.variantes) fila.push({ tarefa, variante, n, modelo: op.modelo, saida, obk: op.obk, agente: op.agente })
  const ativos = new Set()
  for (const item of fila) {
    while (ativos.size >= op.paralelo) await Promise.race(ativos)
    const p = comRefazer((x) => rodada(def, repo, x), item).finally(() => ativos.delete(p))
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
