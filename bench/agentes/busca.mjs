// Busca na documentação: perguntas sobre o manual do VVPost (as 29 páginas de docs/*.pt-BR.md, 670 KB) num
// workspace, respondidas de três jeitos.
//   offline  sem modelo: quanto texto cada jeito devolve até o trecho que responde, e se o devolve
//            (grep com as palavras da pergunta, grep com a melhor palavra, o find_references e o search_docs);
//   agentes  o Claude Code respondendo as perguntas: sem o VVPost (grep), com o VVPost sem o search_docs (o de antes)
//            e com ele. Custo, passos e acertos.
//   node bench/agentes/busca.mjs [--offline] [--agentes --rodadas 2 --variantes grep,antes,busca --modelo <m>] [--saida <pasta>]
//   loja     as mesmas medidas sobre o backend da Loja (código com migrations, fila, jobs, permissões e configuração,
//            e as páginas que os descrevem): perguntas que o código responde, para medir os fatos do código na busca.
//   gitlab   o mesmo num repositório grande de referência (o clone do GitLab, ver PERGUNTAS_GITLAB).
//   node bench/agentes/busca.mjs --loja [--agentes ...]
//   node bench/agentes/busca.mjs --gitlab <clone> [--agentes ...]
//   node bench/agentes/busca.mjs --repo <cópia> --ws <pasta das páginas> --perguntas-json <arquivo> --nome <x> [--agentes ...]
//            um repositório privado: as perguntas e os resultados ficam fora do repositório do VVPost.
//   --sentido  com a busca por sentido instalada (vvpost search --install-semantic): a coluna dela no offline; nos
//            agentes, a variante `sentido` (as outras rodam com VVPOST_SEMANTIC=0).
//   node bench/agentes/busca.mjs --resumir <pasta>
import './legado.mjs'
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TAREFAS_BACKEND, ajustarBackend } from './backend.mjs'
import { BLOQUEADAS, ENV_PASSA, PERMITIDAS, medir, preparar, respostaFinal } from './rodar.mjs'

const AQUI = dirname(fileURLToPath(import.meta.url))
const RAIZ = resolve(AQUI, '../..')
const CLI = join(RAIZ, 'out/main/cli.js')
const MCP = join(RAIZ, 'out/main/mcp.js')
const CARACTERES_POR_TOKEN = 2.3

// Cada pergunta diz o que perguntar (com outras palavras que as do manual), o trecho do manual que responde e como
// conferir a resposta do agente.
export const PERGUNTAS = [
  { id: 'mcp-so-leitura', pergunta: 'Qual opção do servidor MCP impede que qualquer coisa seja enviada para as APIs ou gravada no projeto?', trecho: '| `--read-only` | Nada é enviado', certo: /--read-only/ },
  { id: 'ruleset', pergunta: 'Em que arquivo fica, por padrão, o conjunto de regras do time que o lint usa?', trecho: '`.vvpost/ruleset.yaml`', certo: /\.vvpost\/ruleset\.yaml/ },
  { id: 'pre-commit', pergunta: 'Como instalar o hook de pre-commit que impede commitar segredos?', trecho: '`--install` instala o hook de pre-commit', certo: /guard[^\n]{0,40}--install/ },
  { id: 'mock-404', pergunta: 'No mock server, como pedir a resposta de erro 404 de um endpoint sem mudar o caminho da URL?', trecho: '`Prefer: code=404`', certo: /Prefer: code=404|X-VVPost-Status|__status/ },
  { id: 'cold-start', pergunta: 'Qual é a meta de tempo de abertura do app (do processo até a primeira tela)?', trecho: 'Cold start (spawn até o primeiro paint)', certo: /800/ },
  { id: 'obsoletos', pergunta: 'Que diretiva da documentação lista os endpoints obsoletos com o dia em que cada um sai do ar?', trecho: '| `{{> deprecations}}` |', certo: /\{\{>\s*deprecations\s*\}\}/ },
  { id: 'segredo-ci', pergunta: 'No CI, sem cofre, como o vvpost run recebe o valor de uma variável secreta?', trecho: '`VVPOST_SECRET_<VAR>`', certo: /VVPOST_SECRET_/ },
  { id: 'webhooks-memoria', pergunta: 'Quantos eventos recebidos o servidor de webhooks guarda?', trecho: 'Os eventos ficam só em memória (os últimos 200)', certo: /\b200\b/ },
  { id: 'plugin-assinatura', pergunta: 'Que algoritmo de assinatura o VVPost confere antes de instalar um plugin?', trecho: 'assinatura Ed25519 conferida antes de instalar', certo: /Ed25519/i },
  { id: 'mock-conector', pergunta: 'No mock, como escolher o conector quando dois servem o mesmo caminho?', trecho: 'header `X-VVPost-Connector: <id>`', certo: /X-VVPost-Connector/ },
  { id: 'traducao-velha', pergunta: 'Que regra do lint avisa que a tradução de uma página ficou para trás?', trecho: '| `doc-translation-stale` |', certo: /doc-translation-stale/ },
  { id: 'csv-excel', pergunta: 'Ao exportar o resultado de uma consulta ao banco em CSV para o Excel, qual separador é usado?', trecho: '**CSV para o Excel** usa ponto e vírgula', certo: /ponto e v[ií]rgula|`;`/ }
]

const STOP = new Set('qual quais como para pelo pela pelos pelas cada quando onde sem com que uma umas uns dos das nos nas ao aos que por de do da em no na um os as se ou ele ela sua seu isso este esta esse essa antes depois mesmo outro outra'.split(' '))
const palavras = (p) => [...new Set(p.normalize('NFC').split(/[^\p{L}\p{N}_.-]+/u).map((w) => w.replace(/^[.-]+|[.-]+$/g, '')).filter((w) => w.length >= 4 && !STOP.has(w.toLowerCase())))]

// ---- O workspace: o manual em docs/ e o catálogo do exemplo ------------------------------------------

export function montar(destino) {
  mkdirSync(join(destino, 'docs'), { recursive: true })
  for (const f of readdirSync(join(RAIZ, 'docs')).filter((f) => f.endsWith('.pt-BR.md'))) {
    cpSync(join(RAIZ, 'docs', f), join(destino, 'docs', f.replace('.pt-BR.md', '.md')))
  }
  for (const d of ['flows', 'environments']) cpSync(join(RAIZ, 'examples/demo-workspace', d), join(destino, d), { recursive: true })
  return destino
}

// ---- A Loja com o backend: as perguntas que o código responde -----------------------------------------
// esperado: os ids que respondem (o fato do código ou a seção da página); trecho: a linha que o grep precisa achar.

export const PERGUNTAS_LOJA = [
  { id: 'tabela-itens', pergunta: 'Qual tabela do banco guarda os itens de cada pedido?', esperado: ['table:itens_pedido', 'docs/dados.md#itens_pedido'], trecho: 'CREATE TABLE itens_pedido', certo: /itens_pedido/ },
  { id: 'migration-itens', pergunta: 'Em que arquivo está a migration que cria a tabela dos itens do pedido?', esperado: ['migration:0002_criar_itens_pedido', 'table:itens_pedido'], trecho: 'CREATE TABLE itens_pedido', certo: /0002_criar_itens_pedido/ },
  { id: 'job-intervalo', pergunta: 'De quanto em quanto tempo roda o job que expira os pedidos não pagos?', esperado: ['job:expirar-pedidos', 'docs/jobs.md#jobs-agendados'], trecho: "cron: '0 * * * *'", certo: /a cada hora|de hora em hora|0 \* \* \* \*/i },
  { id: 'prazo-expirar', pergunta: 'Depois de quantas horas sem pagamento um pedido é cancelado, e que variável muda isso?', esperado: ['config:EXPIRAR_PEDIDOS_HORAS', 'docs/jobs.md#jobs-agendados', 'docs/configuracao.md#configuração'], trecho: 'EXPIRAR_PEDIDOS_HORAS ?? 48', certo: /48[\s\S]*EXPIRAR_PEDIDOS_HORAS|EXPIRAR_PEDIDOS_HORAS[\s\S]*48/ },
  { id: 'quem-cancela', pergunta: 'Que papéis do backoffice podem cancelar um pedido?', esperado: ['docs/permissoes.md#permissões'], trecho: "atendente: ['pedido:ver', 'pedido:cancelar']", certo: /atendente[\s\S]*admin|admin[\s\S]*atendente/i },
  { id: 'evento-pagamento', pergunta: 'Qual evento da fila a Loja consome quando o pagamento é confirmado?', esperado: ['docs/eventos.md#eventos'], trecho: "'pagamento.confirmado'", certo: /pagamento\.confirmado/ },
  { id: 'token-sms', pergunta: 'Que variável de ambiente guarda o token do serviço de SMS?', esperado: ['config:AVISAJA_TOKEN', 'docs/configuracao.md#configuração'], trecho: 'env.AVISAJA_TOKEN', certo: /AVISAJA_TOKEN/ },
  { id: 'pagina-pedidos', pergunta: 'Que página da documentação descreve as colunas da tabela pedidos?', esperado: ['docs/dados.md#pedidos', 'table:pedidos'], trecho: '## pedidos', certo: /dados/i }
]

/** A Loja com o backend no formato do VVPost (workspace em api/), num repositório git (os fatos vêm do git). */
export function montarLoja(destino) {
  preparar('vvpost', destino)
  ajustarBackend(TAREFAS_BACKEND[0], 'vvpost', destino)
  spawnSync('git', ['init', '-q'], { cwd: destino })
  spawnSync('git', ['add', '-A'], { cwd: destino })
  return destino
}

// ---- O GitLab: um repositório grande de referência ----------------------------------------------------
// 121 mil arquivos, 3.158 páginas em doc/ e 33 mil arquivos de código (Rails). O workspace é doc/; os fatos vêm do
// repositório inteiro. O clone fica fora do repositório do VVPost:
//   git clone --depth 1 https://gitlab.com/gitlab-org/gitlab.git && git -C gitlab checkout b3e4c1ec (o commit medido)
// esperado: os ids que respondem (fatos); trechos: o texto que a seção certa da documentação tem.

export const GITLAB_COMMIT = 'b3e4c1ecd93cce453ec25d688a2622fee97fd7d9'
export const PERGUNTAS_GITLAB = [
  { id: 'tabela-builds', pergunta: 'Which database table holds the CI jobs of every pipeline?', esperado: ['table:p_ci_builds'], trechos: ['p_ci_builds'], certo: /p_ci_builds/ },
  { id: 'worker-build', pergunta: 'Which Sidekiq worker runs the side effects after a CI job finishes?', esperado: ['job:BuildFinishedWorker'], trechos: ['BuildFinishedWorker'], certo: /BuildFinishedWorker/ },
  { id: 'worker-nota', pergunta: 'Which background worker handles a newly posted comment (a note)?', esperado: ['job:NewNoteWorker'], trechos: ['NewNoteWorker'], certo: /NewNoteWorker/ },
  { id: 'watchdog', pergunta: 'Which environment variable turns the memory watchdog on or off?', esperado: ['config:GITLAB_MEMORY_WATCHDOG_ENABLED'], trechos: ['GITLAB_MEMORY_WATCHDOG_ENABLED'], certo: /GITLAB_MEMORY_WATCHDOG_ENABLED/ },
  { id: 'migration', pergunta: 'In which migration file is the ci_project_metrics table created?', esperado: ['migration:20260403120000_create_ci_project_metrics', 'table:ci_project_metrics'], trechos: [], certo: /20260403120000/ },
  { id: 'sidekiq-grupos', pergunta: 'On a Linux package install, how do I start several Sidekiq processes, each listening to its own set of queues?', esperado: [], trechos: ["sidekiq['queue_groups']"], certo: /queue_groups/ },
  { id: 'artefatos-prazo', pergunta: 'By default, after how long do job artifacts expire?', esperado: [], trechos: ['Artifacts expire after 30 days by default', 'default expiration time for job artifacts'], certo: /30 days|30 dias/i },
  { id: 'uploads-check', pergunta: 'Which Rake task verifies the integrity of uploaded files?', esperado: [], trechos: ['gitlab:uploads:check'], certo: /gitlab:uploads:check/ },
  { id: 'indice-concorrente', pergunta: 'How should a migration add an index to a large, busy table without locking it?', esperado: [], trechos: ['add_concurrent_index'], certo: /add_concurrent_index/ }
]

/** O git grep do repositório (só o que o git rastreia), ou o mesmo sem índice fora de um repositório. */
function gitGrep(cwd, args) {
  const opts = { cwd, encoding: 'utf8', maxBuffer: 1024 * 1024 * 1024 }
  const r = spawnSync('git', ['grep', ...args], opts)
  return r.status === 0 || r.status === 1 ? (r.stdout ?? '') : (spawnSync('git', ['grep', '--no-index', '--exclude-standard', ...args], opts).stdout ?? '')
}

/** As seções das páginas do workspace que têm um dos trechos: o arquivo (relativo ao workspace) e a linha do título. */
function alvosRepo(ws, trechos) {
  if (!trechos.length) return []
  const out = []
  for (const f of gitGrep(ws, ['-lF', ...trechos.flatMap((t) => ['-e', t]), '--', '*.md']).split('\n').filter(Boolean)) {
    let titulo = 1
    let cerca = false
    readFileSync(join(ws, f), 'utf8').split('\n').forEach((l, i) => {
      if (/^\s{0,3}(```|~~~)/.test(l)) cerca = !cerca
      if (!cerca && /^#{1,6}\s/.test(l)) titulo = i + 1
      if (trechos.some((t) => l.includes(t))) out.push({ file: f.replace(/\\/g, '/'), titulo })
    })
  }
  return out
}

/**
 * As medidas sem modelo num repositório qualquer: `raiz` é o repositório, `ws` o workspace do VVPost dentro dele (a
 * pasta das páginas), `perguntas` como PERGUNTAS_GITLAB. O resultado vai em offline-<nome>.json.
 */
export async function offlineRepo(saida, { raiz, ws, perguntas, nome }) {
  const mcp = clienteMcp(ws)
  await mcp.pronto
  const t0 = performance.now()
  // A primeira busca espera o índice (que o servidor começa a montar ao conectar).
  await mcp.chamar('search_docs', { query: 'banco' })
  const montagem = Math.round(performance.now() - t0)
  const linhas = []
  for (const q of perguntas) {
    const alvo = alvosRepo(ws, q.trechos ?? [])
    const termos = palavras(q.pergunta)
    const todas = gitGrep(raiz, ['-nIiE', termos.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), '--', '.', ':!doc-locale'])
    const busca = async (kinds) => {
      const t = performance.now()
      const texto = await mcp.chamar('search_docs', { query: q.pergunta, ...(kinds && { kinds }) })
      const ms = performance.now() - t
      const hits = JSON.parse(texto).hits ?? []
      const certo = (h) => (q.esperado ?? []).includes(h.id) || alvo.some((a) => h.id.startsWith(`${a.file}`) && (h.line ?? 1) === a.titulo)
      return { caracteres: texto.length, posicao: hits.findIndex(certo) + 1, ms: Math.round(ms), primeiro: hits[0]?.id }
    }
    linhas.push({
      id: q.id,
      grepPalavras: { termos, caracteres: todas.length, achou: [...(q.trechos ?? []), ...(q.esperado ?? []).map((e) => e.split(':').slice(1).join(':'))].some((t) => todas.includes(t)) },
      semFatos: await busca(['section', 'endpoint', 'schema', 'connector', 'flow']),
      searchDocs: await busca()
    })
  }
  mcp.fechar()
  writeFileSync(join(saida, `offline-${nome}.json`), JSON.stringify({ montagem, linhas }, null, 2))
  return linhas
}

/** As perguntas de um arquivo JSON (fora do repositório do VVPost, para repositórios privados): `certo` é um regex em texto. */
export function lerPerguntas(arquivo) {
  return JSON.parse(readFileSync(arquivo, 'utf8')).map((q) => ({ ...q, certo: new RegExp(q.certo, 'i') }))
}

/** O arquivo, a linha do trecho e a linha do título da seção onde ele está, em cada página que o tem. */
function alvos(dir, trecho) {
  const out = []
  for (const f of readdirSync(join(dir, 'docs')).filter((f) => f.endsWith('.md'))) {
    const linhas = readFileSync(join(dir, 'docs', f), 'utf8').split('\n')
    let titulo = 1
    let cerca = false
    linhas.forEach((l, i) => {
      if (/^\s{0,3}(```|~~~)/.test(l)) cerca = !cerca
      if (!cerca && /^#{1,6}\s/.test(l)) titulo = i + 1
      if (l.includes(trecho)) out.push({ file: `docs/${f}`, linha: i + 1, titulo })
    })
  }
  return out
}

// ---- Offline ---------------------------------------------------------------------------------------

function grep(dir, termos) {
  const r = spawnSync('grep', ['-rniE', termos.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'docs'], { cwd: dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return r.stdout ?? ''
}
const achouNoGrep = (saida, alvo) => alvo.some((a) => saida.includes(`${a.file}:${a.linha}:`))

// A busca por sentido (vvpost search --install-semantic): desligada por padrão aqui, para a medição não depender do que
// está instalado na máquina; a variante `sentido` (e a coluna dela no offline) liga, com os vetores montados antes.
const semSentido = { VVPOST_SEMANTIC: '0' }
const sentidoInstalado = () => process.argv.includes('--sentido')

/** Monta o índice com os vetores da busca por sentido antes da primeira busca (no MCP, ela indexaria em segundo plano). */
function indexar(ws) {
  const r = spawnSync(process.execPath, [CLI, 'search', '--index', '--workspace', ws], { cwd: ws, encoding: 'utf8', env: { ...process.env } })
  if (r.status !== 0) throw new Error(`vvpost search --index: ${r.stdout}${r.stderr}`)
}

/** Um cliente MCP mínimo por stdio: initialize e chamadas de ferramenta, uma por vez. */
function clienteMcp(dir, extra = [], { sentido = false } = {}) {
  const p = spawn(process.execPath, [MCP, '--workspace', dir, ...extra], { cwd: dir, env: { ...process.env, VVPOST_MCP_HISTORY: '0', ...(!sentido && semSentido) }, stdio: ['pipe', 'pipe', 'ignore'] })
  let buf = ''
  const esperando = new Map()
  p.stdout.on('data', (d) => {
    buf += d
    let i
    while ((i = buf.indexOf('\n')) >= 0) {
      const linha = buf.slice(0, i)
      buf = buf.slice(i + 1)
      try {
        const m = JSON.parse(linha)
        esperando.get(m.id)?.(m)
      } catch {}
    }
  })
  let n = 0
  const rpc = (method, params) =>
    new Promise((ok) => {
      const id = ++n
      esperando.set(id, ok)
      p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
    })
  return {
    pronto: rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'bench', version: '1' } }),
    chamar: async (name, args) => {
      const r = await rpc('tools/call', { name, arguments: args })
      return r.result?.content?.[0]?.text ?? ''
    },
    fechar: () => p.kill()
  }
}

export async function offline(saida) {
  const dir = montar(mkdtempSync(join(tmpdir(), 'vvpost-busca-')))
  const mcp = clienteMcp(dir)
  await mcp.pronto
  const sentido = sentidoInstalado()
  if (sentido) indexar(dir)
  const mcpS = sentido ? clienteMcp(dir, [], { sentido: true }) : null
  if (mcpS) await mcpS.pronto
  const linhas = []
  for (const q of PERGUNTAS) {
    const alvo = alvos(dir, q.trecho)
    if (!alvo.length) throw new Error(`${q.id}: o trecho não está no manual`)
    const termos = palavras(q.pergunta)
    // grep com as palavras da pergunta (o que o agente faz sem saber a palavra do manual).
    const todas = grep(dir, termos)
    // A melhor palavra só: a que acha o trecho com menos texto (um limite inferior do grep, que o agente não sabe).
    const porPalavra = termos.map((t) => ({ t, s: grep(dir, [t]) })).filter((x) => achouNoGrep(x.s, alvo)).sort((a, b) => a.s.length - b.s.length)
    let t0 = performance.now()
    const refs = await mcp.chamar('find_references', { terms: termos.slice(0, 10) })
    const msRefs = performance.now() - t0
    const refsAchou = alvo.some((a) => refs.includes(`"file":"${a.file}","line":${a.linha}`) || new RegExp(`"file":"${a.file.replace(/[.]/g, '\\.')}","at":\\[[^\\]]*\\b${a.linha}\\b`).test(refs))
    t0 = performance.now()
    const busca = await mcp.chamar('search_docs', { query: q.pergunta })
    const msBusca = performance.now() - t0
    const hits = (JSON.parse(busca).hits ?? []).map((h) => h.id)
    const posicaoEm = (texto) => {
      const hs = JSON.parse(texto).hits ?? []
      return hs.findIndex((h) => alvo.some((a) => h.id.startsWith(`${a.file}`) && (h.line ?? 1) === a.titulo)) + 1
    }
    const posicao = posicaoEm(busca)
    let sentidoDocs
    if (mcpS) {
      const t1 = performance.now()
      const texto = await mcpS.chamar('search_docs', { query: q.pergunta })
      sentidoDocs = { caracteres: texto.length, posicao: posicaoEm(texto), ms: Math.round(performance.now() - t1) }
    }
    // Ler a seção achada (o passo seguinte do agente), para comparar com abrir a página inteira.
    const secao = posicao ? await mcp.chamar('get_source', { kind: 'page', id: hits[posicao - 1] }) : ''
    const pagina = readFileSync(join(dir, alvo[0].file), 'utf8')
    linhas.push({
      id: q.id,
      grepPalavras: { termos, caracteres: todas.length, achou: achouNoGrep(todas, alvo) },
      grepMelhor: porPalavra[0] ? { termo: porPalavra[0].t, caracteres: porPalavra[0].s.length, achou: true } : { achou: false },
      findReferences: { caracteres: refs.length, achou: refsAchou, ms: Math.round(msRefs) },
      searchDocs: { caracteres: busca.length, posicao, ms: Math.round(msBusca) },
      ...(sentidoDocs && { sentido: sentidoDocs }),
      leitura: { secao: secao.length, pagina: pagina.length }
    })
  }
  mcp.fechar()
  mcpS?.fechar()
  writeFileSync(join(saida, 'offline.json'), JSON.stringify(linhas, null, 2))
  return linhas
}

export async function offlineLoja(saida) {
  const dir = montarLoja(mkdtempSync(join(tmpdir(), 'vvpost-busca-loja-')))
  const mcp = clienteMcp(join(dir, 'api'))
  await mcp.pronto
  const sentido = sentidoInstalado()
  if (sentido) indexar(join(dir, 'api'))
  const mcpS = sentido ? clienteMcp(join(dir, 'api'), [], { sentido: true }) : null
  if (mcpS) await mcpS.pronto
  const linhas = []
  for (const q of PERGUNTAS_LOJA) {
    const termos = palavras(q.pergunta)
    const r = spawnSync('grep', ['-rnIiE', termos.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), '--exclude-dir=.git', '--exclude-dir=node_modules', '.'], { cwd: dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    const todas = r.stdout ?? ''
    const comFatos = async (kinds, cliente = mcp) => {
      const t0 = performance.now()
      const texto = await cliente.chamar('search_docs', { query: q.pergunta, ...(kinds && { kinds }) })
      const ms = performance.now() - t0
      const ids = (JSON.parse(texto).hits ?? []).map((h) => h.id)
      return { caracteres: texto.length, posicao: ids.findIndex((id) => q.esperado.includes(id)) + 1, ms: Math.round(ms), primeiro: ids[0] }
    }
    linhas.push({
      id: q.id,
      grepPalavras: { termos, caracteres: todas.length, achou: todas.includes(q.trecho) },
      semFatos: await comFatos(['section', 'endpoint', 'schema', 'connector', 'flow']),
      searchDocs: await comFatos(),
      ...(mcpS && { sentido: await comFatos(undefined, mcpS) })
    })
  }
  mcp.fechar()
  mcpS?.fechar()
  writeFileSync(join(saida, 'offline-loja.json'), JSON.stringify(linhas, null, 2))
  return linhas
}

function tabelaLoja(linhas) {
  const k = (c) => (c / 1000).toFixed(1).replace('.', ',')
  const media = (f) => linhas.reduce((a, l) => a + f(l), 0) / linhas.length
  const pos = (x) => (x.posicao ? `${x.posicao}º` : '✗')
  const s = linhas.some((l) => l.sentido)
  const out = [`| Pergunta | grep (palavras da pergunta) | search_docs sem os fatos | search_docs com os fatos |${s ? ' com os fatos e o sentido |' : ''} 1º resultado |`, `| --- | --- | --- | --- |${s ? ' --- |' : ''} --- |`]
  for (const l of linhas) out.push(`| \`${l.id}\` | ${k(l.grepPalavras.caracteres)} mil car. ${l.grepPalavras.achou ? '✓' : '✗'} | ${pos(l.semFatos)} | ${pos(l.searchDocs)} |${s ? ` ${l.sentido ? pos(l.sentido) : '—'} |` : ''} \`${l.searchDocs.primeiro}\` |`)
  const no = (x, n) => linhas.filter((l) => l[x].posicao && l[x].posicao <= n).length
  out.push(
    '',
    `Média de caracteres: grep ${k(media((l) => l.grepPalavras.caracteres))} mil (acha ${linhas.filter((l) => l.grepPalavras.achou).length}/${linhas.length}), ` +
      `search_docs ${k(media((l) => l.searchDocs.caracteres))} mil. Resposta em 1º: ${no('semFatos', 1)}/${linhas.length} sem os fatos, ${no('searchDocs', 1)}/${linhas.length} com eles; ` +
      `entre as 3 primeiras: ${no('semFatos', 3)} e ${no('searchDocs', 3)}. Tempo: ${Math.round(media((l) => l.searchDocs.ms))} ms em média.` +
      (s ? ` Com o sentido: ${no('sentido', 1)}/${linhas.length} em 1º, ${no('sentido', 3)} entre as 3 primeiras, ${Math.round(media((l) => l.sentido?.ms ?? 0))} ms em média.` : '')
  )
  return out.join('\n')
}

function tabelaOffline(linhas) {
  const k = (c) => (c / 1000).toFixed(1).replace('.', ',')
  const media = (f) => linhas.reduce((a, l) => a + f(l), 0) / linhas.length
  const out = [
    `| Pergunta | grep (palavras da pergunta) | grep (a melhor palavra) | find_references | search_docs |${linhas.some((l) => l.sentido) ? ' search_docs com o sentido |' : ''} Ler a seção × a página |`,
    `| --- | --- | --- | --- | --- |${linhas.some((l) => l.sentido) ? ' --- |' : ''} --- |`
  ]
  const s = linhas.some((l) => l.sentido)
  const lugar = (x) => (x?.posicao ? `${x.posicao}º` : '✗')
  for (const l of linhas) {
    out.push(
      `| \`${l.id}\` | ${k(l.grepPalavras.caracteres)} mil car. ${l.grepPalavras.achou ? '✓' : '✗'} | ${l.grepMelhor.achou ? `${k(l.grepMelhor.caracteres)} mil (\`${l.grepMelhor.termo}\`)` : '✗'} | ${k(l.findReferences.caracteres)} mil ${l.findReferences.achou ? '✓' : '✗'} | ${k(l.searchDocs.caracteres)} mil, ${lugar(l.searchDocs)} |${s ? ` ${l.sentido ? `${k(l.sentido.caracteres)} mil, ${lugar(l.sentido)}` : '—'} |` : ''} ${k(l.leitura.secao)} × ${k(l.leitura.pagina)} mil |`
    )
  }
  const no = (n) => linhas.filter((l) => l.searchDocs.posicao && l.searchDocs.posicao <= n).length
  out.push(
    '',
    `Média de caracteres: grep com as palavras ${k(media((l) => l.grepPalavras.caracteres))} mil (acha ${linhas.filter((l) => l.grepPalavras.achou).length}/${linhas.length}), ` +
      `find_references ${k(media((l) => l.findReferences.caracteres))} mil (acha ${linhas.filter((l) => l.findReferences.achou).length}/${linhas.length}), ` +
      `search_docs ${k(media((l) => l.searchDocs.caracteres))} mil (a seção certa em 1º: ${no(1)}/${linhas.length}, entre as 3 primeiras: ${no(3)}/${linhas.length}, entre as 8: ${no(8)}/${linhas.length}). ` +
      `Ler a seção: ${k(media((l) => l.leitura.secao))} mil; a página inteira: ${k(media((l) => l.leitura.pagina))} mil. ` +
      `Tempo do search_docs: ${Math.round(media((l) => l.searchDocs.ms))} ms em média (${CARACTERES_POR_TOKEN} caracteres por token).` +
      (s ? ` Com o sentido: a seção certa em 1º em ${linhas.filter((l) => l.sentido?.posicao === 1).length}/${linhas.length}, entre as 3 primeiras em ${linhas.filter((l) => l.sentido?.posicao && l.sentido.posicao <= 3).length}/${linhas.length}, ${Math.round(media((l) => l.sentido?.ms ?? 0))} ms em média.` : '')
  )
  return out.join('\n')
}

// ---- Agentes ---------------------------------------------------------------------------------------

const VARIANTES = ['grep', 'antes', 'busca', 'sentido']
const VARIANTES_PADRAO = ['grep', 'antes', 'busca']
const SEM_BUSCA = 'list_projects,get_api_catalog,get_source,find_references,get_docs_project,get_schema'

function sessaoBusca({ dir, ws = dir, variante, pergunta, pasta, modelo, sobre = 'o manual do VVPost' }) {
  const cfg = join(pasta, 'mcp.json')
  const mcp = variante === 'grep' ? {} : { vvpost: { command: process.execPath, args: [MCP, '--workspace', ws, '--stats', join(pasta, 'mcp-stats.jsonl'), ...(variante === 'antes' ? ['--tools', SEM_BUSCA] : ['--tools', `${SEM_BUSCA},search_docs`])], env: { VVPOST_MCP_HISTORY: '0', ...(variante !== 'sentido' && semSentido), ...(variante === 'sentido' && process.env.VVPOST_SEMANTIC_DIR && { VVPOST_SEMANTIC_DIR: process.env.VVPOST_SEMANTIC_DIR }) } } }
  writeFileSync(cfg, JSON.stringify({ mcpServers: mcp }, null, 2))
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => ENV_PASSA.test(k)))
  env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = '1'
  const prompt = `Responda com base na documentação deste repositório (${sobre}), sem perguntar nada: ${pergunta}\nResponda em uma ou duas frases e diga em que página ou arquivo está.`
  const argv = ['-p', prompt, '--output-format', 'stream-json', '--verbose', '--model', modelo, '--permission-mode', 'acceptEdits',
    '--allowedTools', [...PERMITIDAS, ...(variante === 'grep' ? [] : ['mcp__vvpost'])].join(','), '--disallowedTools', BLOQUEADAS.join(','),
    '--setting-sources', 'project', '--strict-mcp-config', '--mcp-config', cfg, '--max-turns', '30']
  return new Promise((ok) => {
    // CLAUDE_BIN: o executável do Claude Code (no Windows, o claude.exe do instalador; o .cmd do npm não abre sem shell).
    const p = spawn(process.env.CLAUDE_BIN || 'claude', argv, { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    p.stdout.on('data', (d) => (out += d))
    p.stderr.on('data', () => {})
    p.on('close', () => {
      writeFileSync(join(pasta, 'transcricao.jsonl'), out)
      const linhas = out.split('\n').filter(Boolean)
      ok({ metricas: medir(linhas), resposta: respostaFinal(linhas) })
    })
  })
}

/** A regra do VVPost no CLAUDE.md da variante: a do `vvpost connect` (com a linha da busca só na variante busca). */
function regra(dir, variante, ws = dir) {
  if (variante === 'grep') {
    // A Loja vem com o CLAUDE.md da variante VVPost; sem o VVPost, sem a regra dele.
    if (ws !== dir) writeFileSync(join(dir, 'CLAUDE.md'), '')
    return
  }
  const r = spawnSync(process.execPath, [CLI, 'docs', 'agents', '--workspace', ws], { cwd: dir, encoding: 'utf8' })
  let texto = r.stdout || ''
  if (variante === 'antes') texto = texto.replace(/^- Achar algo na documentação[^\n]*\n(?: {2}[^\n]*\n)*/m, '')
  writeFileSync(join(dir, 'CLAUDE.md'), texto)
}

export async function agentes(saida, { rodadas = 2, variantes = VARIANTES_PADRAO, modelo = 'claude-sonnet-5-5', perguntas = PERGUNTAS, loja = false, repo = null } = {}) {
  // Um repositório de fora (o GitLab, um privado) é uma cópia só, que o agente só lê: a regra da variante entra no
  // CLAUDE.md dele e sai no fim (o arquivo volta como estava, ou some se não existia).
  const claudeMd = repo ? join(repo.raiz, 'CLAUDE.md') : ''
  const existia = repo ? existsSync(claudeMd) : false
  const original = existia ? readFileSync(claudeMd, 'utf8') : ''
  try {
  for (let r = 1; r <= rodadas; r++) {
    for (const q of perguntas) {
      for (const variante of variantes) {
        const pasta = join(saida, 'rodadas', `${q.id}.${variante}.${r}`)
        if (existsSync(join(pasta, 'resultado.json'))) continue
        mkdirSync(pasta, { recursive: true })
        let dir
        let ws
        if (repo) {
          ;[dir, ws] = [repo.raiz, repo.ws]
          writeFileSync(claudeMd, original)
          if (variante !== 'grep') {
            const r = spawnSync(process.execPath, [CLI, 'docs', 'agents', '--workspace', ws], { cwd: dir, encoding: 'utf8' })
            let texto = r.stdout || ''
            if (variante === 'antes') texto = texto.replace(/^- Achar algo na documentação[^\n]*\n(?: {2}[^\n]*\n)*/m, '')
            writeFileSync(claudeMd, `${original}\n${texto}`)
          }
        } else {
          const tmp = mkdtempSync(join(tmpdir(), `vvpost-busca-${variante}-`))
          dir = loja ? montarLoja(tmp) : montar(tmp)
          if (!loja) spawnSync('git', ['init', '-q'], { cwd: dir })
          ws = loja ? join(dir, 'api') : dir
          regra(dir, variante, ws)
        }
        if (variante === 'sentido') indexar(ws)
        const sobre = repo ? repo.sobre : loja ? 'a Loja: o código e as páginas em api/docs' : undefined
        const { metricas, resposta } = await sessaoBusca({ dir, ws, variante, pergunta: q.pergunta, pasta, modelo, ...(sobre && { sobre }) })
        const ok = q.certo.test(resposta)
        writeFileSync(join(pasta, 'resultado.json'), JSON.stringify({ pergunta: q.id, variante, rodada: r, ok, resposta, metricas }, null, 2))
        console.log(`${q.id} ${variante} ${r}: ${ok ? 'certa' : 'ERRADA'} US$ ${metricas.custoUsd?.toFixed(3)} ${metricas.passos} passos`)
      }
    }
  }
  } finally {
    if (repo && existia) writeFileSync(claudeMd, original)
    else if (repo) rmSync(claudeMd, { force: true })
  }
}

export function resumir(saida, extras = []) {
  const partes = []
  for (const f of readdirSync(saida).filter((f) => /^offline-.+\.json$/.test(f) && f !== 'offline-loja.json')) {
    const { montagem, linhas } = JSON.parse(readFileSync(join(saida, f), 'utf8'))
    const nome = f.slice('offline-'.length, -'.json'.length)
    partes.push(`## Sem modelo, em ${nome === 'gitlab' ? 'o GitLab' : nome}`, '', tabelaLoja(linhas), '', `Primeira busca (o índice montado ao conectar): ${(montagem / 1000).toFixed(1).replace('.', ',')} s.`, '')
  }
  if (existsSync(join(saida, 'offline-loja.json'))) partes.push('## Sem modelo, no backend da Loja', '', tabelaLoja(JSON.parse(readFileSync(join(saida, 'offline-loja.json'), 'utf8'))), '')
  if (existsSync(join(saida, 'offline.json'))) partes.push('## Sem modelo', '', tabelaOffline(JSON.parse(readFileSync(join(saida, 'offline.json'), 'utf8'))), '')
  const pasta = join(saida, 'rodadas')
  if (existsSync(pasta)) {
    const rs = readdirSync(pasta).map((d) => join(pasta, d, 'resultado.json')).filter(existsSync).map((f) => JSON.parse(readFileSync(f, 'utf8')))
    const nomes = { grep: 'Sem o VVPost (grep)', antes: 'VVPost sem o search_docs', busca: 'VVPost com o search_docs', sentido: 'VVPost com o search_docs e o sentido' }
    const fmt = (xs) => {
      const m = (f) => xs.reduce((a, x) => a + f(x), 0) / xs.length
      return `US$ ${m((x) => x.metricas.custoUsd ?? 0).toFixed(3).replace('.', ',')} · ${m((x) => x.metricas.passos).toFixed(1).replace('.', ',')} passos · ${m((x) => x.metricas.tokens.total / 1000).toFixed(0)} mil tokens · ${xs.filter((x) => x.ok).length}/${xs.length}`
    }
    const vs = VARIANTES.filter((v) => rs.some((x) => x.variante === v))
    partes.push('## Agentes', '', `| Pergunta | ${vs.map((v) => nomes[v]).join(' | ')} |`, `| --- | ${vs.map(() => '---').join(' | ')} |`)
    for (const q of [...PERGUNTAS, ...PERGUNTAS_LOJA, ...PERGUNTAS_GITLAB, ...extras].filter((q) => rs.some((x) => x.pergunta === q.id))) {
      partes.push(`| \`${q.id}\` | ${vs.map((v) => { const xs = rs.filter((x) => x.pergunta === q.id && x.variante === v); return xs.length ? fmt(xs) : '—' }).join(' | ')} |`)
    }
    partes.push(`| **Todas** | ${vs.map((v) => fmt(rs.filter((x) => x.variante === v))).join(' | ')} |`, '')
    const modelo = rs.find((x) => x.metricas.modelo)?.metricas.modelo
    if (modelo) partes.push(`Modelo \`${modelo}\`, ${rs.length} rodadas.`, '')
  }
  const texto = [`# Busca na documentação`, '', 'Gerado por `busca.mjs --resumir`.', '', ...partes].join('\n')
  writeFileSync(join(saida, 'resumo.md'), texto)
  return texto
}

if (process.argv[1] && basename(process.argv[1]) === 'busca.mjs') {
  const arg = (n, padrao) => {
    const i = process.argv.indexOf(`--${n}`)
    return i >= 0 ? process.argv[i + 1] : padrao
  }
  if (process.argv.includes('--resumir')) {
    console.log(resumir(resolve(arg('resumir'))))
  } else {
    if (!existsSync(CLI)) throw new Error('rode npm run build antes')
    const saida = resolve(arg('saida', join(AQUI, 'resultados', `${new Date().toISOString().slice(0, 10)}-busca`)))
    mkdirSync(saida, { recursive: true })
    const loja = process.argv.includes('--loja')
    const gitlab = arg('gitlab') ? resolve(arg('gitlab')) : null
    // --repo <pasta> --ws <pasta das páginas, relativa> --perguntas-json <arquivo> [--nome x]: um repositório privado.
    const repo = gitlab
      ? { raiz: gitlab, ws: join(gitlab, 'doc'), sobre: 'o GitLab: o código e as páginas em doc/', nome: 'gitlab', perguntas: PERGUNTAS_GITLAB }
      : arg('repo')
        ? { raiz: resolve(arg('repo')), ws: resolve(arg('repo'), arg('ws', '.')), sobre: `este repositório: o código e as páginas em ${arg('ws', '.')}`, nome: arg('nome', 'repo'), perguntas: lerPerguntas(resolve(arg('perguntas-json'))) }
        : null
    const lista = repo ? repo.perguntas : loja ? PERGUNTAS_LOJA : PERGUNTAS
    if (!process.argv.includes('--agentes') || process.argv.includes('--offline')) await (repo ? offlineRepo(saida, repo) : loja ? offlineLoja(saida) : offline(saida))
    if (process.argv.includes('--agentes')) {
      await agentes(saida, {
        loja,
        repo,
        perguntas: lista,
        rodadas: Number(arg('rodadas', 2)),
        variantes: arg('variantes', VARIANTES_PADRAO.join(',')).split(','),
        modelo: arg('modelo', 'claude-sonnet-5-5'),
        ...(arg('perguntas') && { perguntas: lista.filter((q) => arg('perguntas').split(',').includes(q.id)) })
      })
    }
    console.log(resumir(saida, repo?.perguntas ?? []))
  }
}
