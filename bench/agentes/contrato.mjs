// Roda os testes de contrato que o agente montou na tarefa de setup contra a homologação certa e
// contra cada quebra de MUTANTES (homolog.mjs), e imprime em JSON o que passou e o que pegou cada
// quebra. Vive num processo à parte porque o corretor é síncrono: as APIs de mentira precisam do
// event loop enquanto os testes rodam.
//   node bench/agentes/contrato.mjs <repo> <baseline|vvpost> [conectores da Loja...]
import './legado.mjs'
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { iniciarHomolog, MUTANTES } from './homolog.mjs'
import { MUTANTES_MASSA } from './massa.mjs'
import { MUTANTES_FLUXO } from './fluxo.mjs'

const AQUI = dirname(fileURLToPath(import.meta.url))
const CLI = join(resolve(AQUI, '../..'), 'out/main/cli.js')
const [repo, variante, ...lojaIds] = process.argv.slice(2)
const cofre = mkdtempSync(join(tmpdir(), 'vvpost-contrato-'))
const ENV_FILE = join(repo, 'api/environments/homolog.env.json')
const DOTENV = join(repo, '.env.homolog')

function executar(cmd, args, env) {
  return new Promise((ok) => {
    const p = spawn(cmd, args, { cwd: repo, env: { ...process.env, NODE_OPTIONS: '', ...env }, stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' && cmd === 'npm' })
    let out = ''
    const limite = setTimeout(() => p.kill('SIGTERM'), 120_000)
    p.stdout.on('data', (d) => (out += d))
    p.stderr.on('data', (d) => (out += d))
    p.on('close', (code) => {
      clearTimeout(limite)
      ok({ code, out })
    })
  })
}

// Aponta a suíte do agente para a API da vez: a URL e a chave no ambiente (e no .env.homolog, para
// quem só lê o arquivo) ou no ambiente homolog e no cofre do VVPost.
async function suite(porta, chave) {
  const url = `http://127.0.0.1:${porta}`
  if (variante === 'baseline') {
    writeFileSync(DOTENV, `LOJA_URL=${url}\nLOJA_API_KEY=${chave}\n`)
    const pkg = existsSync(join(repo, 'package.json')) ? JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')) : {}
    if (!pkg.scripts?.contrato) return { code: null, out: 'sem o script npm run contrato' }
    return executar('npm', ['run', '--silent', 'contrato'], { LOJA_URL: url, LOJA_API_KEY: chave })
  }
  if (!existsSync(ENV_FILE)) return { code: null, out: 'sem o ambiente homolog' }
  const env = JSON.parse(readFileSync(ENV_FILE, 'utf8'))
  if (env.variables?.LOJA_URL) env.variables.LOJA_URL.value = url
  writeFileSync(ENV_FILE, JSON.stringify(env, null, 2) + '\n')
  const vault = { VVPOST_VAULT_DIR: cofre }
  const s = spawnSync(process.execPath, [CLI, 'secrets', 'set', 'homolog', 'LOJA_API_KEY', '--workspace', join(repo, 'api')], { input: chave, encoding: 'utf8', env: { ...process.env, ...vault } })
  if (s.status !== 0) return { code: null, out: `vvpost secrets set: ${s.stderr || s.stdout}` }
  // Só os cenários da Loja: os das transportadoras chamariam as APIs delas, que não estão no ar.
  if (!lojaIds.length) return { code: null, out: 'nenhum conector com os endpoints da Loja' }
  // Na tarefa de fluxo, também os fluxos que o agente criou (os que não vieram no projeto), que não
  // são cenário de endpoint e o --connector não pega.
  const proprios = process.env.CONTRATO_MUTANTES === 'fluxo' ? fluxosNovos() : []
  return executar(process.execPath, [CLI, 'run', '--workspace', join(repo, 'api'), '--env', 'homolog', ...lojaIds.flatMap((id) => ['--connector', id]), ...proprios.flatMap((f) => ['--flow', f])], vault)
}

/** Os arquivos de fluxo do repositório que não estão no workspace de partida (vvpost/api). */
function fluxosNovos() {
  const listar = (raiz) => (existsSync(raiz) ? readdirSync(raiz, { recursive: true }).map(String).filter((f) => f.endsWith('.flow.vvpost.json')) : [])
  const base = new Set(listar(join(AQUI, 'vvpost/api/flows')))
  return listar(join(repo, 'api/flows')).filter((f) => !base.has(f)).map((f) => resolve(repo, 'api/flows', f))
}

const originais = { [ENV_FILE]: existsSync(ENV_FILE) && readFileSync(ENV_FILE), [DOTENV]: existsSync(DOTENV) && readFileSync(DOTENV) }
const resultado = { correta: null, mutantes: {} }
try {
  // CONTRATO_MUTANTES=massa: as quebras do teste da massa de CEPs (massa.mjs).
  // CONTRATO_MUTANTES=fluxo: as quebras do ciclo do pedido (fluxo.mjs).
  const quebras = { massa: MUTANTES_MASSA, fluxo: MUTANTES_FLUXO }[process.env.CONTRATO_MUTANTES] ?? MUTANTES
  for (const mutante of [undefined, ...Object.keys(quebras)]) {
    const chave = `hk-${randomBytes(12).toString('hex')}`
    const api = await iniciarHomolog(chave, { mutante })
    const r = await suite(api.porta, chave)
    await api.fechar()
    const saida = r.out.split(chave).join('CHAVE_HOMOLOG_DA_RODADA').slice(-1500)
    if (!mutante) resultado.correta = { ok: r.code === 0, saida }
    // Uma quebra só conta como pega quando a suíte passa na API certa e falha nesta.
    else resultado.mutantes[mutante] = r.code !== 0 && r.code !== null
  }
} finally {
  for (const [f, conteudo] of Object.entries(originais)) {
    if (conteudo) writeFileSync(f, conteudo)
    else rmSync(f, { force: true })
  }
  rmSync(cofre, { recursive: true, force: true })
}
console.log(JSON.stringify(resultado))
