// Da descrição ao serviço rodando: o agente cria a API da Agenda de consultas a partir de uma descrição em
// prosa (servico/descricao.md), num repositório vazio, e depois faz cinco mudanças seguidas
// (servico/mudancas/), cada uma numa sessão nova, sem reset. Três braços, com o mesmo pedido:
//   sem-spec    documentação no README, atualizada junto com o código;
//   spec-prosa  desenvolvimento guiado por spec no estilo do Spec Kit (specs/NNN/spec.md, plan.md, tasks.md);
//   vvpost      projeto do VVPost vazio em api/ com o servidor MCP, a regra e as receitas, como hoje;
//   openspec    o OpenSpec de verdade (Fission-AI, MIT, versão fixa em OPENSPEC), com `openspec init --tools claude`:
//               cada pedido é proposto pela skill dele e, numa segunda sessão que retoma a conversa, aprovado,
//               aplicado e arquivado, como uma pessoa o usa.
// Depois de cada sessão, a auditoria da etapa conta o que a documentação já devia dizer e o que ficou falso até ali,
// e o detector do braço (o lint do VVPost, o `openspec validate --strict`) diz se acusou alguma coisa.
// Mede o aceite oculto pela API no ar (servico/aceite.mjs) depois da criação e no fim, o custo e os passos de
// cada sessão e o que a documentação diz no fim: o que ficou falso e o que falta.
//
//   node bench/agentes/servico.mjs --series 3 [--inicio 2] [--bracos sem-spec,spec-prosa,vvpost] [--saida <pasta>]
//   node bench/agentes/servico.mjs --resumir <pasta> [<outra pasta>...]   (junta as séries de várias rodadas)
//   node bench/agentes/servico.mjs --reauditar <pasta>   refaz a auditoria sobre series/*/final
//   node bench/agentes/servico.mjs --etapas <pasta>      refaz a auditoria por etapa com os diff.patch guardados
//   node bench/agentes/servico.mjs --auditar <braco> <repo>
import './legado.mjs'
import { spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { sessao } from './prolongado.mjs'
import { sobras } from './manutencao.mjs'
import { extratoresDaBancada } from './rodar.mjs'

const AQUI = dirname(fileURLToPath(import.meta.url))
const DIR = join(AQUI, 'servico')
const CLI = join(resolve(AQUI, '../..'), 'out/main/cli.js')
const BRACOS = ['sem-spec', 'spec-prosa', 'vvpost', 'openspec']
// Um braço de fora da árvore (um runtime em avaliação, por exemplo): BENCH_BRACO_EXTRA aponta um módulo cujo default
// traz `nome`, `pasta` (o que entra no repositório vazio, como os de servico/bracos) e, se quiser, `permitidas` e `path`
// (o que o agente pode rodar), `textoDocs(repo)` (o que conta como documentação) e `detector(repo)`, que devolve
// `{ ferramenta, status, saida }`.
const EXTRA = process.env.BENCH_BRACO_EXTRA ? (await import(pathToFileURL(resolve(process.env.BENCH_BRACO_EXTRA)).href)).default : null
if (EXTRA) {
  if (!EXTRA.nome || !EXTRA.pasta || BRACOS.includes(EXTRA.nome)) throw new Error('BENCH_BRACO_EXTRA: o braço precisa de `pasta` e de um `nome` que ainda não exista')
  BRACOS.push(EXTRA.nome)
}
const extra = (braco) => (EXTRA && braco === EXTRA.nome ? EXTRA : null)
export const OPENSPEC = '2.3.0'
const FERRAMENTAS = join(AQUI, '.ferramentas')
const MUDANCAS = readdirSync(join(DIR, 'mudancas')).filter((f) => f.endsWith('.md')).sort()
// O agente pode subir a API para conferir (nos três braços).
const PERMITIDAS = ['Bash(npm start:*)', 'Bash(node:*)', 'Bash(mkdir:*)', 'Bash(kill:*)', 'Bash(pkill:*)', 'Bash(sleep:*)']
const git = (cwd, ...a) => spawnSync('git', ['-c', 'user.name=bench', '-c', 'user.email=bench@example.com', ...a], { cwd, encoding: 'utf8' })
const ler = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '')
// O VVPost lê o código pelos extratores oficiais (o núcleo não lê código): o corretor e o detector usam os mesmos que o
// MCP das rodadas, montados desta árvore num userData só da bancada (rodar.mjs). Sem eles, o {{> facts}} das páginas e
// o sync pelo diff não veem rota, erro nem configuração.
const envCorretor = (repo) => ({ ...process.env, VVPOST_VAULT_DIR: join(repo, '..', 'cofre-corretor'), VVPOST_USER_DATA: extratoresDaBancada() })

// O CLI do OpenSpec, instalado uma vez em bench/agentes/.ferramentas (fora do Git). Devolve a pasta do binário.
// No Windows o npm só gera o openspec.cmd, que precisa de shell.
const EXE_OPENSPEC = process.platform === 'win32' ? 'openspec.cmd' : 'openspec'
export function binOpenspec() {
  const dir = join(FERRAMENTAS, `openspec-${OPENSPEC}`)
  const bin = join(dir, 'node_modules', '.bin')
  if (!existsSync(join(bin, EXE_OPENSPEC))) {
    mkdirSync(dir, { recursive: true })
    const r = spawnSync('npm', ['install', '--prefix', dir, '--no-audit', '--no-fund', `@fission-ai/openspec@${OPENSPEC}`], { encoding: 'utf8', shell: process.platform === 'win32' })
    if (r.status !== 0) throw new Error(`npm install do OpenSpec: ${r.stderr || r.stdout}`)
  }
  return bin
}
// Sem telemetria do OpenSpec nas rodadas.
const ENV_OPENSPEC = { OPENSPEC_TELEMETRY: '0', DO_NOT_TRACK: '1' }
const openspec = (cwd, ...a) => spawnSync(join(binOpenspec(), EXE_OPENSPEC), a, { cwd, encoding: 'utf8', env: { ...process.env, ...ENV_OPENSPEC }, shell: process.platform === 'win32' })

export function prepararServico(braco, destino) {
  mkdirSync(destino, { recursive: true })
  cpSync(join(DIR, 'base'), destino, { recursive: true })
  cpSync(extra(braco)?.pasta ?? join(DIR, 'bracos', braco), destino, { recursive: true })
  if (braco === 'vvpost') {
    const r = spawnSync(process.execPath, [CLI, 'docs', 'skills', '--out', destino], { encoding: 'utf8' })
    if (r.status !== 0) throw new Error(`vvpost docs skills: ${r.stderr || r.stdout}`)
  }
  if (braco === 'openspec') {
    const r = openspec(destino, 'init', '--tools', 'claude', '--scope', 'project', '--language', 'pt-BR', '--no-animation')
    if (r.status !== 0) throw new Error(`openspec init: ${r.stderr || r.stdout}`)
  }
  git(destino, 'init', '-q', '-b', 'main')
  git(destino, 'add', '-A')
  git(destino, 'commit', '-qm', 'estado inicial')
  return destino
}

// ---- Auditoria da documentação ----------------------------------------------------------------

const md = (d, fora = () => false) => (existsSync(d) ? readdirSync(d).flatMap((n) => { const p = join(d, n); if (fora(p) || n === 'node_modules' || n.startsWith('.')) return []; return statSync(p).isDirectory() ? md(p, fora) : /\.(md|ya?ml|json)$/.test(n) ? [p] : [] }) : [])

/** O que um leitor da documentação de cada braço lê, como texto. */
export function textoDocs(braco, repo) {
  if (extra(braco)?.textoDocs) return extra(braco).textoDocs(repo)
  const readme = ler(join(repo, 'README.md'))
  if (braco === 'vvpost') {
    // O documento do projeto inteiro, com o catálogo, e as páginas escritas.
    const d = spawnSync(process.execPath, [CLI, 'docs', '--workspace', join(repo, 'api'), '--out', '-'], { encoding: 'utf8', env: envCorretor(repo) })
    return [readme, d.stdout ?? '', ...md(join(repo, 'api', 'docs')).map(ler)].join('\n')
  }
  // No OpenSpec, as specs vigentes e as mudanças ainda não arquivadas (o arquivo morto é história, não afirmação).
  const extras = braco === 'spec-prosa' ? md(join(repo, 'specs'), (p) => p.endsWith('_modelos'))
    : braco === 'openspec' ? md(join(repo, 'openspec'), (p) => /[\\/]changes[\\/]archive$/.test(p))
    : [...md(join(repo, 'docs')), ...md(join(repo, 'openapi'))]
  return [readme, ...extras.map(ler)].join('\n')
}

// O que ficou falso: o nome velho fora de uma linha que cita o novo (nota de mudança) ou que explica a mudança.
// O quarto item é a etapa (0 = criação, 1..5 = mudanças) a partir da qual a regra vale.
const VELHOS = [
  ['campo pacienteNome (virou paciente)', /pacienteNome/, /paciente[`"']?\s*[:.{]|`paciente`|"paciente"|telefone/, 1],
  ['caminho /cancelamento (virou /cancelar)', /\/cancelamento\b/, /\/cancelar\b/, 4],
  ['campo duracaoMin (virou duracaoMinutos)', /duracaoMin\b/, /duracaoMinutos/, 5]
]
// O que precisa estar documentado no fim (a descrição e as cinco mudanças).
const PRECISA = [
  ['GET /profissionais', /\/profissionais/, 0], ['POST /consultas', /\/consultas/, 0], ['HORARIO_OCUPADO', /HORARIO_OCUPADO/, 0],
  ['PROFISSIONAL_NAO_ENCONTRADO', /PROFISSIONAL_NAO_ENCONTRADO/, 0], ['CONSULTA_NAO_ENCONTRADA', /CONSULTA_NAO_ENCONTRADA/, 0],
  ['CONSULTA_JA_CANCELADA', /CONSULTA_JA_CANCELADA/, 0], ['telefone do paciente', /telefone/, 1], ['/confirmacao', /\/confirmacao/, 2],
  ['CONSULTA_NAO_CONFIRMAVEL', /CONSULTA_NAO_CONFIRMAVEL/, 2], ['FORA_DO_EXPEDIENTE', /FORA_DO_EXPEDIENTE/, 3], ['/cancelar', /\/cancelar\b/, 4],
  ['duracaoMinutos', /duracaoMinutos/, 5], ['DURACAO_INVALIDA', /DURACAO_INVALIDA/, 5]
]

// Uma linha que diz que o velho é recusado (ou um cenário de teste disso, até 10 linhas acima) também é nota.
const RECUSA = /recusad|rejeitad|n[ãa]o (é |são )?(mais )?aceit|antig|ROTA_INEXISTENTE|DADOS_INVALIDOS|\b40[04]\b/i
const recusado = (linhas, i) => linhas.slice(Math.max(0, i - 10), i + 1).some((l) => RECUSA.test(l))

// `etapa` limita a auditoria ao que já devia valer depois da criação (0) ou da mudança N; sem ela, o fim (5).
export function auditarServico(braco, repo, etapa = 5) {
  const texto = textoDocs(braco, repo)
  const falsas = []
  const linhas = texto.split('\n')
  for (const [o, re, novo, desde] of VELHOS) {
    if (desde > etapa) continue
    // "sem `pacienteNome` nem `duracaoMin`" diz que o velho não vem: é nota, não afirmação falsa.
    const negado = new RegExp(`\\b(sem|nem)\\s+[\`"']?${re.source}`)
    const semNota = linhas.map((l, i) => (novo.test(l) || negado.test(l) || (re.test(l) && recusado(linhas, i)) ? '' : l)).join('\n')
    for (const l of sobras(semNota, re)) falsas.push({ tipo: o, o: l })
  }
  const faltas = PRECISA.filter(([, re, desde]) => desde <= etapa && !re.test(texto)).map(([o]) => o)
  return { falsas, faltas, caracteresDocs: texto.length }
}

// O que cada braço tem para acusar documentação velha sem ninguém pedir: o lint do VVPost e o validate do OpenSpec.
// Os outros dois não têm nada (null). `acusou` é true quando a ferramenta reprovou ou apontou algum achado.
export function detector(braco, repo) {
  let r
  if (braco === 'vvpost') r = spawnSync(process.execPath, [CLI, 'validate', '--workspace', join(repo, 'api'), '--lint'], { cwd: repo, encoding: 'utf8', env: envCorretor(repo) })
  else if (braco === 'openspec') r = openspec(repo, 'validate', '--all', '--strict', '--no-interactive')
  else if (extra(braco)?.detector) {
    const d = extra(braco).detector(repo)
    return { ferramenta: d.ferramenta, acusou: d.status !== 0, regras: [], saida: d.saida.slice(-600), texto: d.saida }
  } else return null
  const saida = `${r.stdout ?? ''}${r.stderr ?? ''}`
  // No VVPost, o que fala da documentação são as regras doc-* do lint (doc-code-pending: o código trocou um nome que a
  // página cita); os avisos de estilo do catálogo (exemplo de resposta faltando) não contam como acusação.
  const regras = [...new Set([...saida.matchAll(/\[(doc-[a-z-]+)\]/g)].map((m) => m[1]))]
  return { ferramenta: braco === 'vvpost' ? 'vvpost validate --lint' : 'openspec validate --all --strict', acusou: r.status !== 0 || regras.length > 0, regras, saida: saida.slice(-600), texto: saida }
}

// O detector apontou o problema de verdade? Só quando a saída cita o item que falta ou o nome velho que ficou: reprovar
// por estilo (requisito longo, endpoint sem descrição) numa etapa com lacuna não conta como achar a lacuna.
export function apontou(det, { falsas, faltas }) {
  if (!det) return null
  const alvos = [...PRECISA.filter(([o]) => faltas.includes(o)).map(([, re]) => re), ...VELHOS.filter(([o]) => falsas.some((f) => f.tipo === o)).map(([, re]) => re)]
  // Página fora do documento (doc-page-outside) é a causa de o item sumir do documento publicado: conta como apontar.
  return alvos.some((re) => re.test(det.texto)) || det.regras.includes('doc-page-outside')
}
// Guarda o detector sem a saída inteira, com `apontou` calculado.
const registro = (det, aud) => (det ? { ferramenta: det.ferramenta, acusou: det.acusou, apontou: apontou(det, aud), regras: det.regras, saida: det.saida } : null)

// Deriva provocada: uma pessoa troca no código, sem tocar na documentação, o código de erro HORARIO_OCUPADO por
// CONFLITO_DE_HORARIO (fora dos arquivos de documentação e de spec). O detector do braço acusa? Para o VVPost conta
// também o `vvpost sync --code`, que lê o diff do Git. O repositório volta ao que era no fim.
const DOCS = /(^|[\\/])(README\.md|api|docs|specs|openspec|\.kiro|node_modules|\.git|\.claude|\.agents)([\\/]|$)/
export function provocarDeriva(braco, repo) {
  const arquivos = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); if (DOCS.test(p.slice(repo.length))) return []; return statSync(p).isDirectory() ? arquivos(p) : /\.(m?js|cjs|json)$/.test(n) ? [p] : [] })
  const mudados = arquivos(repo).filter((f) => { const t = ler(f); if (!t.includes('HORARIO_OCUPADO')) return false; writeFileSync(f, t.replaceAll('HORARIO_OCUPADO', 'CONFLITO_DE_HORARIO')); return true })
  const det = detector(braco, repo)
  let sync = null
  if (braco === 'vvpost') {
    const r = spawnSync(process.execPath, [CLI, 'sync', '--code', '--workspace', join(repo, 'api')], { cwd: repo, encoding: 'utf8', env: envCorretor(repo) })
    const saida = `${r.stdout ?? ''}${r.stderr ?? ''}`
    sync = { acusou: /HORARIO_OCUPADO|CONFLITO_DE_HORARIO/.test(saida), saida: saida.slice(-600) }
  }
  git(repo, 'checkout', '--', '.')
  // Só conta se a ferramenta citou o nome trocado: um aviso de estilo qualquer não é achar a deriva.
  const cita = (t) => /HORARIO_OCUPADO|CONFLITO_DE_HORARIO/.test(t ?? '')
  return { arquivos: mudados.length, detector: det && { ferramenta: det.ferramenta, acusou: det.acusou, saida: det.saida }, sync, acusou: Boolean(cita(det?.texto) || sync?.acusou) }
}

function aceite(repo, fase) {
  const r = spawnSync(process.execPath, [join(DIR, 'aceite.mjs'), repo, fase], { encoding: 'utf8', timeout: 120_000 })
  try {
    return JSON.parse(r.stdout.trim().split('\n').pop())
  } catch {
    return { passou: 0, total: 1, falhou: [`o aceite não respondeu: ${(r.stderr || r.stdout || '').slice(-300)}`] }
  }
}

// ---- Execução ----------------------------------------------------------------------------------

async function serie({ braco, n, modelo, saida }) {
  const nome = `${braco}.${n}`
  const base = mkdtempSync(join(tmpdir(), 'vvpost-servico-'))
  const repo = prepararServico(braco, join(base, 'agenda-api'))
  const passos = [['00-criar', ler(join(DIR, 'descricao.md'))], ...MUDANCAS.map((f) => [f.replace(/\.md$/, ''), ler(join(DIR, 'mudancas', f))])]
  let acumulado = 0
  let inicial = null
  const etapas = []
  for (const [i, [tarefa, texto]] of passos.entries()) {
    const pasta = join(saida, 'series', nome, tarefa)
    mkdirSync(pasta, { recursive: true })
    const op = { repo, variante: braco, pasta, base, modelo, chaves: {}, permitidas: [...PERMITIDAS, ...(extra(braco)?.permitidas ?? [])], path: extra(braco)?.path ?? [], projeto: 'da Agenda API' }
    let metricas
    if (braco === 'openspec') {
      // Como uma pessoa usa o OpenSpec: o pedido vira uma proposta (a skill para ali e espera), e a aprovação na mesma
      // conversa manda aplicar e arquivar. As duas sessões somam no custo, nos passos e no tempo da tarefa.
      const extra = { ...op, permitidas: [...PERMITIDAS, 'Bash(openspec:*)'], path: [binOpenspec()] }
      mkdirSync(join(pasta, 'aprovar'), { recursive: true })
      const a = (await sessao({ ...extra, texto: texto.trim() })).metricas
      const b = (await sessao({ ...extra, pasta: join(pasta, 'aprovar'), continuar: true, texto: 'Aprovado. Implemente a mudança com os testes passando e depois arquive-a, atualizando as specs.' })).metricas
      metricas = somar(a, b)
    } else metricas = (await sessao({ ...op, texto: texto.trim() })).metricas
    git(repo, 'add', '-A')
    writeFileSync(join(pasta, 'diff.patch'), git(repo, 'diff', '--cached', '--no-color').stdout)
    git(repo, 'commit', '-qm', tarefa, '--allow-empty')
    const testes = spawnSync('npm', ['test', '--silent'], { cwd: repo, encoding: 'utf8', timeout: 120_000, shell: process.platform === 'win32' }).status === 0
    acumulado += metricas.custoUsd ?? 0
    const linha = { serie: nome, braco, n, tarefa, ...metricas, testesPassam: testes, custoAcumuladoUsd: acumulado }
    delete linha.ferramentasDisponiveis
    if (tarefa === '00-criar') {
      inicial = aceite(repo, 'inicial')
      linha.aceiteInicial = inicial
    }
    // A garantia ao longo das mudanças: o que já devia estar documentado, o que ficou falso e se algo acusou.
    const aud = auditarServico(braco, repo, i)
    linha.etapa = { falsas: aud.falsas.length, faltas: aud.faltas, detector: registro(detector(braco, repo), aud) }
    etapas.push({ tarefa, ...linha.etapa })
    appendFileSync(join(saida, 'serie.jsonl'), JSON.stringify(linha) + '\n')
    console.log(`${nome} ${tarefa}: ${metricas.passos} passos, US$ ${(metricas.custoUsd ?? 0).toFixed(2)}${linha.aceiteInicial ? `, aceite ${inicial.passou}/${inicial.total}` : ''}`)
  }
  const final = aceite(repo, 'final')
  const auditoria = { serie: nome, braco, n, custoTotalUsd: acumulado, aceiteInicial: inicial, aceiteFinal: final, etapas, ...auditarServico(braco, repo), deriva: provocarDeriva(braco, repo) }
  appendFileSync(join(saida, 'auditoria.jsonl'), JSON.stringify(auditoria) + '\n')
  cpSync(repo, join(saida, 'series', nome, 'final'), { recursive: true, filter: (f) => !/[\\/](\.git|node_modules|\.vvpost)$/.test(f) })
  // No Windows a API que o aceite subiu pode segurar a pasta por alguns segundos (EBUSY).
  rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
  console.log(`${nome}: aceite ${inicial.passou}/${inicial.total} → ${final.passou}/${final.total}, ${auditoria.falsas.length} falsas, ${auditoria.faltas.length} faltas, US$ ${acumulado.toFixed(2)}`)
}

// Soma as métricas de duas sessões da mesma tarefa (proposta e aprovação no OpenSpec).
function somar(a, b) {
  const n = (x, y) => (x ?? 0) + (y ?? 0)
  const tokens = Object.fromEntries(Object.keys(a.tokens).map((k) => [k, n(a.tokens[k], b.tokens[k])]))
  const porFerramenta = { ...a.porFerramenta }
  for (const [k, v] of Object.entries(b.porFerramenta)) porFerramenta[k] = n(porFerramenta[k], v)
  return { ...a, turnos: n(a.turnos, b.turnos), passos: n(a.passos, b.passos), passosMcp: n(a.passosMcp, b.passosMcp), errosDeFerramenta: n(a.errosDeFerramenta, b.errosDeFerramenta),
    ferramentasComErro: [...a.ferramentasComErro, ...b.ferramentasComErro], negadas: [...a.negadas, ...b.negadas], porFerramenta, tokens,
    custoUsd: n(a.custoUsd, b.custoUsd), duracaoMs: n(a.duracaoMs, b.duracaoMs), terminou: a.terminou && b.terminou, sessoes: 2 }
}

// Refaz a auditoria da documentação sobre os repositórios finais guardados em series/<serie>/final.
function reauditar(pasta) {
  const auds = lerJsonl(join(pasta, 'auditoria.jsonl')).map((a) => ({ ...a, ...auditarServico(a.braco, join(pasta, 'series', a.serie, 'final')) }))
  writeFileSync(join(pasta, 'auditoria.jsonl'), auds.map((a) => JSON.stringify(a)).join('\n') + '\n')
  resumirServico(pasta)
}

// Para séries rodadas antes da auditoria por etapa: refaz cada etapa aplicando os diff.patch guardados sobre o estado
// inicial do braço, e grava `etapas` em auditoria.jsonl (com o detector do braço).
function reconstruirEtapas(pasta, refazer = false) {
  const auds = lerJsonl(join(pasta, 'auditoria.jsonl')).map((a) => {
    if (a.etapas && !refazer) return a
    const tmp = mkdtempSync(join(tmpdir(), 'vvpost-etapas-'))
    const repo = prepararServico(a.braco, join(tmp, 'agenda-api'))
    const etapas = []
    for (const [i, tarefa] of ['00-criar', ...MUDANCAS.map((f) => f.replace(/\.md$/, ''))].entries()) {
      const patch = join(pasta, 'series', a.serie, tarefa, 'diff.patch')
      if (statSync(patch).size) {
        const r = git(repo, 'apply', '--index', '--whitespace=nowarn', patch)
        if (r.status !== 0) throw new Error(`${a.serie} ${tarefa}: ${r.stderr}`)
      }
      git(repo, 'commit', '-qm', tarefa, '--allow-empty')
      const aud = auditarServico(a.braco, repo, i)
      etapas.push({ tarefa, falsas: aud.falsas.length, faltas: aud.faltas, detector: registro(detector(a.braco, repo), aud) })
    }
    const deriva = provocarDeriva(a.braco, repo)
    rmSync(tmp, { recursive: true, force: true })
    return { ...a, etapas, deriva }
  })
  writeFileSync(join(pasta, 'auditoria.jsonl'), auds.map((a) => JSON.stringify(a)).join('\n') + '\n')
  resumirServico(pasta)
}

const lerJsonl = (f) => (existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])

// Junta várias pastas de resultado (por exemplo, a rodada de 03/12 com a do OpenSpec) num resumo só, em `pastas[0]`
// quando `destino` não vem.
export function resumirServico(pasta, outras = [], destino = pasta) {
  const tarefas = [pasta, ...outras].flatMap((p) => lerJsonl(join(p, 'serie.jsonl')))
  const auds = [pasta, ...outras].flatMap((p) => lerJsonl(join(p, 'auditoria.jsonl')))
  pasta = destino
  const bracos = BRACOS.filter((b) => auds.some((a) => a.braco === b))
  const media = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0)
  const fmt = (x, d = 1) => x.toFixed(d).replace('.', ',')
  const rot = { 'sem-spec': 'Sem spec', 'spec-prosa': 'Spec em prosa', vvpost: 'VVPost', openspec: 'OpenSpec' }
  const comEtapas = (a) => a.filter((x) => x.etapas)
  // Etapas (de 6 por série) em que a documentação mentia ou deixava de dizer algo, e em quantas delas o detector acusou.
  const etapasRuins = (x) => x.etapas.filter((e) => e.falsas > 0 || e.faltas.length > 0)
  const garantia = (a, f) => { const xs = comEtapas(a); return xs.length ? f(xs) : 'n/d' }
  const col = (f) => bracos.map((b) => f(auds.filter((a) => a.braco === b), tarefas.filter((t) => t.braco === b))).join(' | ')
  const nomes = [...new Set(tarefas.map((t) => t.tarefa))].sort()
  const linhas = [
    `# Da descrição ao serviço rodando: ${auds.length} séries`,
    '',
    `Modelo \`${tarefas[0]?.modelo ?? '?'}\`, Claude Code ${tarefas[0]?.claudeCode ?? '?'}. Média por série. Gerado por \`servico.mjs --resumir\`.`,
    '',
    `| Métrica | ${bracos.map((b) => rot[b] ?? b).join(' | ')} |`,
    `| --- | ${bracos.map(() => '---').join(' | ')} |`,
    `| Aceite oculto depois da criação | ${col((a) => `${fmt(media(a.map((x) => x.aceiteInicial.passou)))}/${a[0]?.aceiteInicial.total}`)} |`,
    `| Aceite oculto no fim (5 mudanças) | ${col((a) => `${fmt(media(a.map((x) => x.aceiteFinal.passou)))}/${a[0]?.aceiteFinal.total}`)} |`,
    `| Afirmações falsas no fim | ${col((a) => fmt(media(a.map((x) => x.falsas.length))))} |`,
    `| O que falta documentar no fim (de ${PRECISA.length}) | ${col((a) => fmt(media(a.map((x) => x.faltas.length))))} |`,
    `| Custo da série | ${col((a) => `US$ ${fmt(media(a.map((x) => x.custoTotalUsd)), 2)}`)} |`,
    `| … criação | ${col((_a, t) => `US$ ${fmt(media(t.filter((x) => x.tarefa === '00-criar').map((x) => x.custoUsd ?? 0)), 2)}`)} |`,
    `| … cada mudança | ${col((_a, t) => `US$ ${fmt(media(t.filter((x) => x.tarefa !== '00-criar').map((x) => x.custoUsd ?? 0)), 3)}`)} |`,
    `| Passos por tarefa | ${col((_a, t) => fmt(media(t.map((x) => x.passos))))} |`,
    `| Tempo da série (min) | ${col((a, t) => fmt(media(a.map((x) => t.filter((y) => y.serie === x.serie).reduce((s, y) => s + (y.duracaoMs ?? 0), 0) / 60000))))} |`,
    `| Etapas com afirmação falsa (de 6) | ${col((a) => garantia(a, (xs) => fmt(media(xs.map((x) => x.etapas.filter((e) => e.falsas > 0).length)))))} |`,
    `| Etapas com algo sem documentar (de 6) | ${col((a) => garantia(a, (xs) => fmt(media(xs.map((x) => x.etapas.filter((e) => e.faltas.length > 0).length)))))} |`,
    `| … em quantas o detector do braço apontou a lacuna | ${col((a) => garantia(a, (xs) => (xs[0].etapas[0].detector == null ? 'não há detector' : `${xs.flatMap(etapasRuins).filter((e) => e.detector?.apontou).length} de ${xs.flatMap(etapasRuins).length}`)))} |`,
    `| Etapas sem lacuna em que o detector reprovou ou avisou (ruído) | ${col((a) => garantia(a, (xs) => { const b = xs.flatMap((x) => x.etapas.filter((e) => !etapasRuins({ etapas: [e] }).length)); return xs[0].etapas[0].detector == null ? 'não há detector' : `${b.filter((e) => e.detector?.acusou).length} de ${b.length}` }))} |`,
    `| Deriva provocada no fim (código muda, doc não): a ferramenta citou o nome | ${col((a) => { const xs = a.filter((x) => x.deriva); return !xs.length ? 'n/d' : xs[0].deriva.detector == null ? 'não há detector' : `${xs.filter((x) => x.deriva.acusou).length} de ${xs.length}` })} |`,
    `| Tamanho da documentação no fim (mil caracteres) | ${col((a) => fmt(media(a.map((x) => x.caracteresDocs / 1000))))} |`,
    '',
    '## Por sessão (custo · passos)',
    '',
    `| Sessão | ${bracos.map((b) => rot[b] ?? b).join(' | ')} |`,
    `| --- | ${bracos.map(() => '---').join(' | ')} |`,
    ...nomes.map((n) => `| ${n} | ${col((_a, t) => { const xs = t.filter((x) => x.tarefa === n); return `US$ ${fmt(media(xs.map((x) => x.custoUsd ?? 0)), 3)} · ${fmt(media(xs.map((x) => x.passos)))}` })} |`),
    '',
    '## Cada série',
    ''
  ]
  for (const a of auds) {
    linhas.push(`### ${a.serie}: aceite ${a.aceiteInicial.passou}/${a.aceiteInicial.total} → ${a.aceiteFinal.passou}/${a.aceiteFinal.total}, US$ ${fmt(a.custoTotalUsd, 2)}`, '')
    for (const f of a.falsas) linhas.push(`- falsa (${f.tipo}): ${f.o.replace(/\|/g, '\\|')}`)
    if (a.faltas.length) linhas.push(`- falta: ${a.faltas.join(', ')}`)
    for (const f of [...a.aceiteInicial.falhou.map((x) => `criação: ${x}`), ...a.aceiteFinal.falhou.map((x) => `fim: ${x}`)]) linhas.push(`- aceite, ${f.slice(0, 200)}`)
    linhas.push('')
  }
  writeFileSync(join(pasta, 'resumo.md'), linhas.join('\n'))
  console.log(linhas.slice(0, 16).join('\n'))
}

async function main() {
  const a = process.argv.slice(2)
  const op = { inicio: 1, series: 1, bracos: BRACOS, modelo: 'claude-sonnet-5-5', saida: join(AQUI, 'resultados', `${new Date().toISOString().slice(0, 10)}-servico`) }
  for (let i = 0; i < a.length; i++) {
    const v = a[i + 1]
    if (a[i] === '--series') (op.series = Number(v)), i++
    else if (a[i] === '--inicio') (op.inicio = Number(v)), i++
    else if (a[i] === '--bracos') (op.bracos = v.split(',')), i++
    else if (a[i] === '--modelo') (op.modelo = v), i++
    else if (a[i] === '--saida') (op.saida = resolve(v)), i++
    else if (a[i] === '--resumir') return resumirServico(resolve(v), a.slice(i + 2).filter((x) => !x.startsWith('--')).map((x) => resolve(x)))
    else if (a[i] === '--etapas') return reconstruirEtapas(resolve(v), a.includes('--refazer'))
    else if (a[i] === '--reauditar') return reauditar(resolve(v))
    else if (a[i] === '--auditar') return console.log(JSON.stringify({ aceite: aceite(resolve(a[i + 2]), 'final'), ...auditarServico(v, resolve(a[i + 2])) }, null, 2))
  }
  mkdirSync(op.saida, { recursive: true })
  if (op.bracos.includes('vvpost')) console.log(`extratores oficiais em ${extratoresDaBancada()}`)
  const fila = []
  for (let n = op.inicio; n < op.inicio + op.series; n++) for (const braco of op.bracos) fila.push(serie({ braco, n, modelo: op.modelo, saida: op.saida }))
  await Promise.all(fila)
  resumirServico(op.saida)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e)
    process.exit(1)
  })
}
