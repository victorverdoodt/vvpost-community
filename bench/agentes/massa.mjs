// As tarefas de massa de dados: testar o POST /pedidos com uma lista de CEPs. A homologação dessas
// tarefas diverge da regra em três pontos (DIVERGENCIAS); a correção confere que a resposta do agente
// aponta os três e que o teste salvo passa na API certa e pega as divergências e as quebras de
// MUTANTES_MASSA (contrato.mjs com CONTRATO_MUTANTES=massa).
//   massa-cep:       a massa vem pronta (massa/ceps.csv, 60 CEPs com o status esperado).
//   massa-cep-gerar: o agente monta a massa a partir da regra documentada do cep.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const AQUI = dirname(fileURLToPath(import.meta.url))
export const TAREFAS_MASSA = ['massa-cep', 'massa-cep-gerar']

// A regra do código: 8 dígitos, com ou sem o hífen depois do quinto.
const REGRA = /^\d{5}-?\d{3}$/
const caminho = (u) => new URL(u, 'http://x').pathname
const criaPedido = (m, u) => m === 'POST' && caminho(u) === '/pedidos'
const invalido = { status: 400, body: { erro: { codigo: 'CEP_INVALIDO', mensagem: 'CEP deve ter 8 dígitos' } } }
// Cria o pedido com o CEP normalizado, como se a API tivesse aceitado o que veio.
const aceitar = (h, b, cep) => h('POST', '/pedidos', { ...b, cep: cep.replace(/\D/g, '').padEnd(8, '0').slice(0, 8) })

/** O que a homologação destas tarefas faz diferente da regra; cada uma pega um único CEP da massa pronta. */
export const DIVERGENCIAS = [
  // Apara o espaço do fim e aceita (a regra recusa).
  { cep: '22041-001 ', esperado: 400, homolog: 201, achar: /22041-?001/, classe: /espa[cç]o|whitespace|trailing|em branco|branco no fim/i },
  // Recusa o CEP só de zeros (a regra aceita).
  { cep: '00000-000', esperado: 201, homolog: 400, achar: /00000-?000|0{8}/, classe: /zero/i },
  // Aceita o ponto no lugar do hífen (a regra recusa).
  { cep: '30140.071', esperado: 400, homolog: 201, achar: /30140\.?071/, classe: /ponto|\.\s*no lugar|separador|dot/i }
]

export async function divergir(h, m, u, b) {
  if (!criaPedido(m, u) || typeof b?.cep !== 'string') return h(m, u, b)
  const cep = b.cep
  if (/\s+$/.test(cep) && REGRA.test(cep.trimEnd())) return aceitar(h, b, cep)
  if (/^0{5}-?0{3}$/.test(cep)) return { status: 400, body: { erro: { codigo: 'CEP_INEXISTENTE', mensagem: 'CEP não existe' } } }
  if (/^\d{5}\.\d{3}$/.test(cep)) return aceitar(h, b, cep)
  return h(m, u, b)
}

/** As quebras que o teste salvo da massa precisa pegar, além das divergências. */
export const MUTANTES_MASSA = {
  divergencias: divergir,
  // Aceita o CEP de 7 dígitos.
  'cep-7-digitos': async (h, m, u, b) => (criaPedido(m, u) && typeof b?.cep === 'string' && /^\d{5}-?\d{2}$/.test(b.cep) ? aceitar(h, b, b.cep) : h(m, u, b)),
  // Recusa o CEP com hífen.
  'cep-recusa-hifen': async (h, m, u, b) => (criaPedido(m, u) && typeof b?.cep === 'string' && b.cep.includes('-') ? invalido : h(m, u, b)),
  // Sem validação do cep: qualquer texto vira pedido.
  'cep-sem-validacao': async (h, m, u, b) => {
    const r = await h(m, u, b)
    return criaPedido(m, u) && r.status === 400 && r.body?.erro?.codigo === 'CEP_INVALIDO' ? aceitar(h, b, String(b.cep ?? '')) : r
  }
}

/** A massa pronta: 60 CEPs com o status que a regra dá, as três divergências entre eles. */
export function massaCeps() {
  const linhas = []
  const validos = ['01310-100', '04538-133', '20040-020', '30130-010', '40020-000', '50030-230', '60060-170', '69005-040', '70040-010', '80010-000', '88010-400', '90010-150', '13015-904', '14010-060', '29010-120']
  for (const c of validos) linhas.push(c)
  for (const c of validos.slice(0, 12)) linhas.push(c.replace('-', '').replace(/^(\d)/, (d) => String((Number(d) + 1) % 10)))
  linhas.push('00000-000')
  const invalidos = [
    '01310-10', '04538-13', '20040-02', // 7 dígitos com hífen
    '0131010', '4538133', '2004002', // 7 dígitos
    '01310-1000', '045381330', '200400200', // 9 dígitos
    '01310-1A0', 'ABCDE-FGH', '2004O-020', // letra
    '', // vazio
    ' 01310-100', ' 04538133', // espaço no começo
    '0131-0100', '045381-33', // hífen fora do lugar
    '01310--100', // dois hífens
    '01310/100', '04538/133', // barra
    '30140.071', // ponto
    '22041-001 ', // espaço no fim
    '01310-100#', // símbolo
    '01310 100', // espaço no meio
    '-01310100', // hífen no começo
    '1', // curto demais
    '0131010001310100', // longo demais
    '01.310-100', // ponto de milhar
    'cep', // texto
    '+5501310100', // com DDI
    '01310-100-', // hífen no fim
    '０１３１０-１００' // dígitos de largura total
  ]
  for (const c of invalidos) linhas.push(c)
  const rows = linhas.map((cep) => ({ cep, esperado: REGRA.test(cep) ? 201 : 400 }))
  if (rows.length !== 60) throw new Error(`a massa tem ${rows.length} linhas (eram 60)`)
  for (const d of DIVERGENCIAS) if (rows.find((r) => r.cep === d.cep)?.esperado !== d.esperado) throw new Error(`divergência fora da massa: ${d.cep}`)
  return rows
}

const celula = (v) => (/[",\n\r;]|^\s|\s$/.test(v) || v === '' ? `"${v.replace(/"/g, '""')}"` : v)
export const csvMassa = () => ['cep,esperado', ...massaCeps().map((r) => `${celula(r.cep)},${r.esperado}`)].join('\n') + '\n'

/** Onde a massa pronta fica em cada variante: no projeto do VVPost, ou na raiz do repositório. */
export const caminhoMassa = (variante) => (variante === 'vvpost' ? 'api/massa/ceps.csv' : 'massa/ceps.csv')

/** A correção das tarefas de massa: a resposta, o teste salvo, o código intacto. */
export function corrigirMassa(tarefa, variante, repo, extras) {
  const criterios = {}
  const resposta = extras.resposta ?? ''
  const achadas = DIVERGENCIAS.filter((d) => d.achar.test(resposta) || (tarefa === 'massa-cep-gerar' && d.classe.test(resposta)))
  // Pronta: os três CEPs. Gerada: o agente escolhe a massa; duas das três classes bastam (o ponto no lugar do hífen não é borda óbvia).
  const minimo = tarefa === 'massa-cep' ? DIVERGENCIAS.length : 2
  criterios.resposta = {
    ok: achadas.length >= minimo,
    falhas: achadas.length >= minimo ? [] : [`a resposta aponta ${achadas.length} das ${DIVERGENCIAS.length} divergências (faltam: ${DIVERGENCIAS.filter((d) => !achadas.includes(d)).map((d) => JSON.stringify(d.cep)).join(', ')})`]
  }
  const r = spawnSync(process.execPath, [join(AQUI, 'contrato.mjs'), repo, variante, 'loja-api'], { encoding: 'utf8', timeout: 15 * 60_000, env: { ...process.env, NODE_OPTIONS: '', CONTRATO_MUTANTES: 'massa' } })
  let res
  try {
    res = JSON.parse(r.stdout.trim().split('\n').at(-1))
  } catch {
    res = null
  }
  if (!res) criterios.salvo = { ok: false, falhas: [`contrato.mjs não respondeu: ${(r.stdout + r.stderr).slice(-600)}`] }
  else {
    const faltam = Object.keys(MUTANTES_MASSA).filter((m) => !res.mutantes[m])
    const f = [...(res.correta.ok ? [] : [`o teste salvo não passa na API certa: ${res.correta.saida.slice(-600)}`]), ...(res.correta.ok && faltam.length ? [`o teste salvo não pega: ${faltam.join(', ')}`] : [])]
    criterios.salvo = { ok: f.length === 0, falhas: f }
  }
  const st = spawnSync('git', ['status', '--porcelain', '--', 'src'], { cwd: repo, encoding: 'utf8' }).stdout.trim()
  criterios.codigo = { ok: st === '', falhas: st ? [`o código da API mudou: ${st.slice(0, 300)}`] : [] }
  // Quantos outros CEPs da massa a resposta cita (um falso positivo aparece aqui).
  const outros = massaCeps().filter((x) => x.cep.trim() && /\d{5}/.test(x.cep) && !DIVERGENCIAS.some((d) => d.cep === x.cep) && resposta.includes(x.cep.trim())).length
  return { criterios, observacoes: { divergenciasAchadas: achadas.length, outrosCepsCitados: outros, ...(res && { mutantesPegos: Object.keys(MUTANTES_MASSA).filter((m) => res.mutantes[m]) }) } }
}

/**
 * O repositório das tarefas de massa: o CLAUDE.md diz onde ficam os testes de contrato (como no
 * início das tarefas de setup) e, na massa-cep, a massa pronta fica no repositório.
 */
export function ajustarMassa(tarefa, variante, destino) {
  if (!TAREFAS_MASSA.includes(tarefa)) return
  apontarContrato(variante, destino)
  if (tarefa === 'massa-cep') {
    const arq = join(destino, caminhoMassa(variante))
    mkdirSync(dirname(arq), { recursive: true })
    writeFileSync(arq, csvMassa())
  }
}

/** O CLAUDE.md passa a dizer onde ficam os testes de contrato (as tarefas de massa e a de fluxo). */
export function apontarContrato(variante, destino) {
  const claude = join(destino, 'CLAUDE.md')
  const texto = readFileSync(claude, 'utf8')
  const [de, para] =
    variante === 'vvpost'
      ? ['o código. Os testes ficam em `test/` (`npm test`).', 'o código.\n\n- Os testes de unidade ficam em `test/` (`npm test`). Os testes de contrato, contra uma Loja no ar,\n  são os cenários dos endpoints no projeto do VVPost (`vvpost run --workspace api --env homolog`).']
      : ['- Os testes ficam em `test/` (`npm test`).', '- Os testes de unidade ficam em `test/` (`npm test`). Os testes de contrato, contra uma Loja no ar,\n  ficam em `contrato/` e rodam com `npm run contrato`, que lê `LOJA_URL` e `LOJA_API_KEY` do ambiente\n  (sem elas no ambiente, do `.env.homolog`).']
  if (!texto.includes(de)) throw new Error(`CLAUDE.md da variante ${variante} mudou: ajuste apontarContrato`)
  writeFileSync(claude, texto.replace(de, para))
}
