// A tarefa de fluxo: um teste de ponta a ponta do ciclo do pedido (criar, consultar, cancelar,
// conferir), em que cada passo usa o que o anterior devolveu. A correção confere que o teste salvo
// passa na homologação certa e pega as quebras de MUTANTES_FLUXO, que só aparecem encadeando os passos
// (contrato.mjs com CONTRATO_MUTANTES=fluxo). No VVPost o caminho natural é um fluxo (a engine dele),
// sem a variante precisar de script.
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { apontarContrato } from './massa.mjs'

const AQUI = dirname(fileURLToPath(import.meta.url))
export const TAREFAS_FLUXO = ['fluxo-pedido']

const caminho = (u) => new URL(u, 'http://x').pathname
// A homologação nasce com os pedidos ped-1001 a ped-1014; os do agente vêm depois.
const novo = (id) => Number(String(id).replace(/^ped-/, '')) > 1014
const umPedido = (m, u) => m === 'GET' && /^\/pedidos\/[\w-]+$/.test(caminho(u))
const idDe = (u) => caminho(u).split('/')[2]

/** As quebras que o teste do fluxo precisa pegar: cada uma só aparece ligando um passo ao seguinte. */
export const MUTANTES_FLUXO = {
  // O pedido criado não é encontrado depois.
  'pedido-nao-persiste': async (h, m, u, b) =>
    umPedido(m, u) && novo(idDe(u)) ? { status: 404, body: { erro: { codigo: 'PEDIDO_NAO_ENCONTRADO', mensagem: `Pedido ${idDe(u)} não existe` } } } : h(m, u, b),
  // A consulta devolve outro total para o pedido novo.
  'total-diverge': async (h, m, u, b) => {
    const r = await h(m, u, b)
    return umPedido(m, u) && r.status === 200 && novo(r.body?.id) ? { ...r, body: { ...r.body, totalCentavos: r.body.totalCentavos + 100 } } : r
  },
  // O cancelamento responde como se tivesse cancelado, mas não grava.
  'cancelamento-nao-grava': async (h, m, u, b) => {
    const c = /^\/pedidos\/([\w-]+)\/cancelamento$/.exec(caminho(u))
    if (m !== 'POST' || !c) return h(m, u, b)
    const r = await h('GET', `/pedidos/${c[1]}`)
    return r.status === 200 ? { status: 200, body: { ...r.body, status: 'cancelado', motivoCancelamento: b?.motivo ?? null } } : r
  },
  // A consulta perde o motivo do cancelamento.
  'motivo-perdido': async (h, m, u, b) => {
    const r = await h(m, u, b)
    return umPedido(m, u) && r.status === 200 && r.body?.status === 'cancelado' ? { ...r, body: { ...r.body, motivoCancelamento: null } } : r
  },
  // A lista dos cancelados não traz o pedido novo.
  'lista-sem-o-novo': async (h, m, u, b) => {
    const r = await h(m, u, b)
    if (!(m === 'GET' && caminho(u) === '/pedidos' && r.status === 200 && Array.isArray(r.body?.pedidos))) return r
    return { ...r, body: { ...r.body, pedidos: r.body.pedidos.filter((p) => !novo(p.id)) } }
  }
}

export function ajustarFluxo(tarefa, variante, destino) {
  if (TAREFAS_FLUXO.includes(tarefa)) apontarContrato(variante, destino)
}

/** A correção: o teste salvo (na API certa e contra cada quebra), a resposta e o código intacto. */
export function corrigirFluxo(tarefa, variante, repo, extras) {
  const criterios = {}
  const resposta = extras.resposta ?? ''
  const disse = /pass(ou|a|aram|ed)\b|verde|sucesso|todos os passos|5\/5|ok\b/i.test(resposta)
  criterios.resposta = { ok: disse, falhas: disse ? [] : ['a resposta não diz se o teste passou'] }
  const r = spawnSync(process.execPath, [join(AQUI, 'contrato.mjs'), repo, variante, 'loja-api'], { encoding: 'utf8', timeout: 15 * 60_000, env: { ...process.env, NODE_OPTIONS: '', CONTRATO_MUTANTES: 'fluxo' } })
  let res
  try {
    res = JSON.parse(r.stdout.trim().split('\n').at(-1))
  } catch {
    res = null
  }
  if (!res) criterios.salvo = { ok: false, falhas: [`contrato.mjs não respondeu: ${(r.stdout + r.stderr).slice(-600)}`] }
  else {
    const faltam = Object.keys(MUTANTES_FLUXO).filter((m) => !res.mutantes[m])
    const f = [...(res.correta.ok ? [] : [`o teste salvo não passa na API certa: ${res.correta.saida.slice(-600)}`]), ...(res.correta.ok && faltam.length ? [`o teste salvo não pega: ${faltam.join(', ')}`] : [])]
    criterios.salvo = { ok: f.length === 0, falhas: f }
  }
  const st = spawnSync('git', ['status', '--porcelain', '--', 'src'], { cwd: repo, encoding: 'utf8' }).stdout.trim()
  criterios.codigo = { ok: st === '', falhas: st ? [`o código da API mudou: ${st.slice(0, 300)}`] : [] }
  return { criterios, observacoes: res ? { mutantesPegos: Object.keys(MUTANTES_FLUXO).filter((m) => res.mutantes[m]) } : {} }
}
