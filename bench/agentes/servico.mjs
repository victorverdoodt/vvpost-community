// Da descrição ao serviço rodando: o agente cria a API da Agenda de consultas a partir de uma descrição em
// prosa (servico/descricao.md), num repositório vazio, e depois faz cinco mudanças seguidas
// (servico/mudancas/), cada uma numa sessão nova, sem reset. Três braços, com o mesmo pedido:
//   sem-spec    documentação no README, atualizada junto com o código;
//   spec-prosa  desenvolvimento guiado por spec no estilo do Spec Kit (specs/NNN/spec.md, plan.md, tasks.md);
//   vvpost      projeto do VVPost vazio em api/ com o servidor MCP, a regra e as receitas, como hoje.
// Mede o aceite oculto pela API no ar (servico/aceite.mjs) depois da criação e no fim, o custo e os passos de
// cada sessão e o que a documentação diz no fim: o que ficou falso e o que falta.
//
//   node bench/agentes/servico.mjs --series 3 [--bracos sem-spec,spec-prosa,vvpost] [--saida <pasta>]
//   node bench/agentes/servico.mjs --resumir <pasta>   (--reauditar <pasta> refaz a auditoria sobre series/*/final)
//   node bench/agentes/servico.mjs --auditar <braco> <repo>
import { spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sessao } from './prolongado.mjs'
import { sobras } from './manutencao.mjs'

const AQUI = dirname(fileURLToPath(import.meta.url))
const DIR = join(AQUI, 'servico')
const CLI = join(resolve(AQUI, '../..'), 'out/main/cli.js')
const BRACOS = ['sem-spec', 'spec-prosa', 'vvpost']
const MUDANCAS = readdirSync(join(DIR, 'mudancas')).filter((f) => f.endsWith('.md')).sort()
// O agente pode subir a API para conferir (nos três braços).
const PERMITIDAS = ['Bash(npm start:*)', 'Bash(node:*)', 'Bash(mkdir:*)', 'Bash(kill:*)', 'Bash(pkill:*)', 'Bash(sleep:*)']
const git = (cwd, ...a) => spawnSync('git', ['-c', 'user.name=bench', '-c', 'user.email=bench@example.com', ...a], { cwd, encoding: 'utf8' })
const ler = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '')

export function prepararServico(braco, destino) {
  mkdirSync(destino, { recursive: true })
  cpSync(join(DIR, 'base'), destino, { recursive: true })
  cpSync(join(DIR, 'bracos', braco), destino, { recursive: true })
  if (braco === 'vvpost') {
    const r = spawnSync(process.execPath, [CLI, 'docs', 'skills', '--out', destino], { encoding: 'utf8' })
    if (r.status !== 0) throw new Error(`vvpost docs skills: ${r.stderr || r.stdout}`)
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
  const readme = ler(join(repo, 'README.md'))
  if (braco === 'vvpost') {
    // O documento do projeto inteiro, com o catálogo, e as páginas escritas.
    const d = spawnSync(process.execPath, [CLI, 'docs', '--workspace', join(repo, 'api'), '--out', '-'], { encoding: 'utf8', env: { ...process.env, VVPOST_VAULT_DIR: join(repo, '..', 'cofre-corretor') } })
    return [readme, d.stdout ?? '', ...md(join(repo, 'api', 'docs')).map(ler)].join('\n')
  }
  const extras = braco === 'spec-prosa' ? md(join(repo, 'specs'), (p) => p.endsWith('_modelos')) : [...md(join(repo, 'docs')), ...md(join(repo, 'openapi'))]
  return [readme, ...extras.map(ler)].join('\n')
}

// O que ficou falso: o nome velho fora de uma linha que cita o novo (nota de mudança) ou que explica a mudança.
const VELHOS = [
  ['campo pacienteNome (virou paciente)', /pacienteNome/, /paciente[`"']?\s*[:.{]|`paciente`|"paciente"|telefone/],
  ['caminho /cancelamento (virou /cancelar)', /\/cancelamento\b/, /\/cancelar\b/],
  ['campo duracaoMin (virou duracaoMinutos)', /duracaoMin\b/, /duracaoMinutos/]
]
// O que precisa estar documentado no fim (a descrição e as cinco mudanças).
const PRECISA = [
  ['GET /profissionais', /\/profissionais/], ['POST /consultas', /\/consultas/], ['HORARIO_OCUPADO', /HORARIO_OCUPADO/],
  ['PROFISSIONAL_NAO_ENCONTRADO', /PROFISSIONAL_NAO_ENCONTRADO/], ['CONSULTA_NAO_ENCONTRADA', /CONSULTA_NAO_ENCONTRADA/],
  ['CONSULTA_JA_CANCELADA', /CONSULTA_JA_CANCELADA/], ['telefone do paciente', /telefone/], ['/confirmacao', /\/confirmacao/],
  ['CONSULTA_NAO_CONFIRMAVEL', /CONSULTA_NAO_CONFIRMAVEL/], ['FORA_DO_EXPEDIENTE', /FORA_DO_EXPEDIENTE/], ['/cancelar', /\/cancelar\b/],
  ['duracaoMinutos', /duracaoMinutos/], ['DURACAO_INVALIDA', /DURACAO_INVALIDA/]
]

// Uma linha que diz que o velho é recusado (ou um cenário de teste disso, até 10 linhas acima) também é nota.
const RECUSA = /recusad|rejeitad|n[ãa]o (é |são )?(mais )?aceit|antig|ROTA_INEXISTENTE|DADOS_INVALIDOS|\b40[04]\b/i
const recusado = (linhas, i) => linhas.slice(Math.max(0, i - 10), i + 1).some((l) => RECUSA.test(l))

export function auditarServico(braco, repo) {
  const texto = textoDocs(braco, repo)
  const falsas = []
  const linhas = texto.split('\n')
  for (const [o, re, novo] of VELHOS) {
    const semNota = linhas.map((l, i) => (novo.test(l) || (re.test(l) && recusado(linhas, i)) ? '' : l)).join('\n')
    for (const l of sobras(semNota, re)) falsas.push({ tipo: o, o: l })
  }
  const faltas = PRECISA.filter(([, re]) => !re.test(texto)).map(([o]) => o)
  return { falsas, faltas, caracteresDocs: texto.length }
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
  for (const [tarefa, texto] of passos) {
    const pasta = join(saida, 'series', nome, tarefa)
    mkdirSync(pasta, { recursive: true })
    const { metricas } = await sessao({ repo, variante: braco, texto: texto.trim(), pasta, base, modelo, chaves: {}, permitidas: PERMITIDAS, projeto: 'da Agenda API' })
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
    appendFileSync(join(saida, 'serie.jsonl'), JSON.stringify(linha) + '\n')
    console.log(`${nome} ${tarefa}: ${metricas.passos} passos, US$ ${(metricas.custoUsd ?? 0).toFixed(2)}${linha.aceiteInicial ? `, aceite ${inicial.passou}/${inicial.total}` : ''}`)
  }
  const final = aceite(repo, 'final')
  const auditoria = { serie: nome, braco, n, custoTotalUsd: acumulado, aceiteInicial: inicial, aceiteFinal: final, ...auditarServico(braco, repo) }
  appendFileSync(join(saida, 'auditoria.jsonl'), JSON.stringify(auditoria) + '\n')
  cpSync(repo, join(saida, 'series', nome, 'final'), { recursive: true, filter: (f) => !/[\\/](\.git|node_modules|\.vvpost)$/.test(f) })
  rmSync(base, { recursive: true, force: true })
  console.log(`${nome}: aceite ${inicial.passou}/${inicial.total} → ${final.passou}/${final.total}, ${auditoria.falsas.length} falsas, ${auditoria.faltas.length} faltas, US$ ${acumulado.toFixed(2)}`)
}

// Refaz a auditoria da documentação sobre os repositórios finais guardados em series/<serie>/final.
function reauditar(pasta) {
  const auds = lerJsonl(join(pasta, 'auditoria.jsonl')).map((a) => ({ ...a, ...auditarServico(a.braco, join(pasta, 'series', a.serie, 'final')) }))
  writeFileSync(join(pasta, 'auditoria.jsonl'), auds.map((a) => JSON.stringify(a)).join('\n') + '\n')
  resumirServico(pasta)
}

const lerJsonl = (f) => (existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])

export function resumirServico(pasta) {
  const tarefas = lerJsonl(join(pasta, 'serie.jsonl'))
  const auds = lerJsonl(join(pasta, 'auditoria.jsonl'))
  const bracos = BRACOS.filter((b) => auds.some((a) => a.braco === b))
  const media = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0)
  const fmt = (x, d = 1) => x.toFixed(d).replace('.', ',')
  const rot = { 'sem-spec': 'Sem spec', 'spec-prosa': 'Spec em prosa', vvpost: 'VVPost' }
  const col = (f) => bracos.map((b) => f(auds.filter((a) => a.braco === b), tarefas.filter((t) => t.braco === b))).join(' | ')
  const nomes = [...new Set(tarefas.map((t) => t.tarefa))].sort()
  const linhas = [
    `# Da descrição ao serviço rodando: ${auds.length} séries`,
    '',
    `Modelo \`${tarefas[0]?.modelo ?? '?'}\`, Claude Code ${tarefas[0]?.claudeCode ?? '?'}. Média por série. Gerado por \`servico.mjs --resumir\`.`,
    '',
    `| Métrica | ${bracos.map((b) => rot[b]).join(' | ')} |`,
    `| --- | ${bracos.map(() => '---').join(' | ')} |`,
    `| Aceite oculto depois da criação | ${col((a) => `${fmt(media(a.map((x) => x.aceiteInicial.passou)))}/${a[0]?.aceiteInicial.total}`)} |`,
    `| Aceite oculto no fim (5 mudanças) | ${col((a) => `${fmt(media(a.map((x) => x.aceiteFinal.passou)))}/${a[0]?.aceiteFinal.total}`)} |`,
    `| Afirmações falsas no fim | ${col((a) => fmt(media(a.map((x) => x.falsas.length))))} |`,
    `| O que falta documentar no fim (de ${PRECISA.length}) | ${col((a) => fmt(media(a.map((x) => x.faltas.length))))} |`,
    `| Custo da série | ${col((a) => `US$ ${fmt(media(a.map((x) => x.custoTotalUsd)), 2)}`)} |`,
    `| … criação | ${col((_a, t) => `US$ ${fmt(media(t.filter((x) => x.tarefa === '00-criar').map((x) => x.custoUsd ?? 0)), 2)}`)} |`,
    `| … cada mudança | ${col((_a, t) => `US$ ${fmt(media(t.filter((x) => x.tarefa !== '00-criar').map((x) => x.custoUsd ?? 0)), 3)}`)} |`,
    `| Passos por sessão | ${col((_a, t) => fmt(media(t.map((x) => x.passos))))} |`,
    `| Tamanho da documentação no fim (mil caracteres) | ${col((a) => fmt(media(a.map((x) => x.caracteresDocs / 1000))))} |`,
    '',
    '## Por sessão (custo · passos)',
    '',
    `| Sessão | ${bracos.map((b) => rot[b]).join(' | ')} |`,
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
  const op = { series: 1, bracos: BRACOS, modelo: 'claude-sonnet-5-5', saida: join(AQUI, 'resultados', `${new Date().toISOString().slice(0, 10)}-servico`) }
  for (let i = 0; i < a.length; i++) {
    const v = a[i + 1]
    if (a[i] === '--series') (op.series = Number(v)), i++
    else if (a[i] === '--bracos') (op.bracos = v.split(',')), i++
    else if (a[i] === '--modelo') (op.modelo = v), i++
    else if (a[i] === '--saida') (op.saida = resolve(v)), i++
    else if (a[i] === '--resumir') return resumirServico(resolve(v))
    else if (a[i] === '--reauditar') return reauditar(resolve(v))
    else if (a[i] === '--auditar') return console.log(JSON.stringify({ aceite: aceite(resolve(a[i + 2]), 'final'), ...auditarServico(v, resolve(a[i + 2])) }, null, 2))
  }
  mkdirSync(op.saida, { recursive: true })
  const fila = []
  for (let n = 1; n <= op.series; n++) for (const braco of op.bracos) fila.push(serie({ braco, n, modelo: op.modelo, saida: op.saida }))
  await Promise.all(fila)
  resumirServico(op.saida)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e)
    process.exit(1)
  })
}
