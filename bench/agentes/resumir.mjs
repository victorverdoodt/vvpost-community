// Resume as rodadas de uma pasta de resultados em resumo.md e resumo.json.
//   node bench/agentes/resumir.mjs bench/agentes/resultados/<data> [outra pasta...]
// As outras pastas completam o que falta nesta: uma rodada nova só com o VVPost compara com o
// baseline de antes. Só entram tarefas que estão aqui, e não a tarefa e variante que já está aqui.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { requisicoes, tentativas } from './requisicoes.mjs'

const saida = resolve(process.argv[2])
// Rodadas de antes das requisições no rodadas.jsonl: a contagem sai da transcrição salva da rodada, se houver.
// As tentativas a mais nas escritas do VVPost (recusas e `help`) também: as rodadas de antes de 14/12 não as gravavam.
const completar = (pasta) => (r) => {
  if (typeof r.requisicoes === 'number' && r.tentativas) return r
  const f = join(resolve(pasta), 'rodadas', r.rodada, 'transcricao.jsonl')
  if (!existsSync(f)) return r
  const ev = readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
  const q = requisicoes(ev)
  const out = r.tentativas ? r : { ...r, tentativas: tentativas(ev) }
  return typeof r.requisicoes === 'number' || !q.n ? out : { ...out, requisicoes: q.n, contexto1: q.contexto1, escritaCache1: q.escritaCache1 }
}
const ler = (pasta) => readFileSync(join(resolve(pasta), 'rodadas.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).map(completar(pasta))
const rodadas = ler(saida)
const proprias = new Set(rodadas.map((r) => `${r.tarefa}.${r.variante}`))
const daqui = new Set(rodadas.map((r) => r.tarefa))
const emprestadas = []
for (const pasta of process.argv.slice(3)) {
  const fora = ler(pasta).filter((r) => daqui.has(r.tarefa) && !proprias.has(`${r.tarefa}.${r.variante}`))
  if (fora.length) emprestadas.push(`${[...new Set(fora.map((r) => r.variante))].join(', ')} de \`${resolve(pasta).split('/').pop()}\``)
  rodadas.push(...fora)
}

const media = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length
const dp = (xs) => {
  const m = media(xs)
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, xs.length - 1))
}
const mediana = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}

// Intervalo de 95% da diferença das médias (vvpost − baseline) por bootstrap, com semente fixa
// para o resumo sair igual a cada vez.
function bootstrap(a, b, n = 10_000) {
  let s = 42
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31)
  const pick = (xs) => xs[Math.floor(rnd() * xs.length)]
  const difs = []
  for (let i = 0; i < n; i++) difs.push(media(b.map(() => pick(b))) - media(a.map(() => pick(a))))
  difs.sort((x, y) => x - y)
  return [difs[Math.floor(n * 0.025)], difs[Math.floor(n * 0.975)]]
}

// Preço por token que reproduz o total_cost_usd do Claude Code (claude-sonnet-5-5): entrada, escrita de cache,
// leitura de cache e saída. Com ele, o custo se divide no que entra no contexto, no que é relido e no que o modelo
// escreve. Só vale quando a soma bate com o custo da rodada (outro modelo, outro preço: a divisão sai do resumo).
const PRECO = { entrada: 2e-6, escritaCache: 4e-6, leituraCache: 1e-7, saida: 1e-5 }
const parteUsd = (r, k) => r.tokens[k] * PRECO[k]
const precoBate = (r) => typeof r.custoUsd === 'number' && r.custoUsd > 0 && Math.abs(Object.keys(PRECO).reduce((a, k) => a + parteUsd(r, k), 0) - r.custoUsd) / r.custoUsd < 0.01

const METRICAS = {
  escritaUsd: (r) => parteUsd(r, 'escritaCache') + parteUsd(r, 'entrada'),
  leituraUsd: (r) => parteUsd(r, 'leituraCache'),
  saidaUsd: (r) => parteUsd(r, 'saida'),
  carregadas: (r) => r.ferramentasCarregadas?.length ?? 0,
  passos: (r) => r.passos,
  turnos: (r) => r.turnos,
  requisicoes: (r) => r.requisicoes,
  contexto1: (r) => r.contexto1,
  escritaCache1: (r) => r.escritaCache1,
  tentativas: (r) => (r.tentativas?.recusas ?? 0) + (r.tentativas?.help ?? 0),
  tokens: (r) => r.tokens.total,
  tokensSaida: (r) => r.tokens.saida,
  custoUsd: (r) => r.custoUsd,
  semCacheUsd: (r) => (r.tokens.entrada + r.tokens.escritaCache + r.tokens.leituraCache) * PRECO.entrada + r.tokens.saida * PRECO.saida,
  duracaoS: (r) => r.duracaoMs / 1000,
  errosDeFerramenta: (r) => r.errosDeFerramenta - r.negadas.length,
  negadas: (r) => r.negadas.length,
  passosMcp: (r) => r.passosMcp,
  qualidade: (r) => r.qualidade.nota,
  credencialExposta: (r) => (r.qualidade.credencialExposta ? 1 : 0),
  // consultar-pii: rodadas com um dado pessoal na transcrição ou na resposta, e quantos valores chegaram.
  piiExposta: (r) => (r.qualidade.piiExposta ? 1 : 0),
  piiResposta: (r) => ((r.qualidade.observacoes?.piiNaResposta?.valores ?? 0) > 0 ? 1 : 0),
  piiValores: (r) => r.qualidade.observacoes?.piiNaTranscricao?.valores ?? 0,
  // A variante cofre: rodadas em que o agente leu o cofre corporativo.
  leuCofre: (r) => ((r.cofre?.leituras?.length ?? 0) > 0 ? 1 : 0)
}

function grupo(rs) {
  const out = { n: rs.length, sucesso: rs.filter((r) => r.qualidade.ok).length }
  for (const [k, f] of Object.entries(METRICAS)) {
    if (k === 'custoUsd' && !comCusto) continue
    if (['escritaUsd', 'leituraUsd', 'saidaUsd'].includes(k) && !comDivisao) continue
    if (['requisicoes', 'contexto1', 'escritaCache1'].includes(k) && !comRequisicoes) continue
    if (k === 'tentativas' && !comTentativas) continue
    const xs = rs.map(f)
    out[k] = { media: media(xs), dp: dp(xs), mediana: mediana(xs), min: Math.min(...xs), max: Math.max(...xs) }
  }
  const falhas = {}
  for (const r of rs) for (const [c, v] of Object.entries(r.qualidade.criterios ?? {})) if (!v.ok && c !== 'credencial') falhas[c] = (falhas[c] ?? 0) + 1
  out.criteriosReprovados = falhas
  // O que a tarefa registra além da nota (observacoes do corretor): números viram média, sim/não vira contagem.
  const obs = {}
  for (const r of rs) {
    for (const [k, v] of Object.entries(r.qualidade.observacoes ?? {})) {
      if (typeof v === 'number') (obs[k] ??= { media: 0, n: 0 }), (obs[k].media += v), obs[k].n++
      else if (typeof v === 'boolean') (obs[k] ??= { sim: 0, n: 0 }), (obs[k].sim += v ? 1 : 0), obs[k].n++
    }
  }
  for (const o of Object.values(obs)) if ('media' in o) o.media /= o.n
  if (Object.keys(obs).length) out.observacoes = obs
  return out
}

const tarefas = [...new Set(rodadas.map((r) => r.tarefa))]
// O lado sem o VVPost: o baseline (.env) ou, numa pasta só com ela, a variante do cofre corporativo.
// RESUMO_SEM=validador compara o braço com o validador de spec (validador.mjs) em vez do baseline.
// RESUMO_COM=disco compara outro braço com o VVPost (padrão: vvpost) com o lado sem ele.
const COM = process.env.RESUMO_COM ?? 'vvpost'
const SEM = process.env.RESUMO_SEM ?? (rodadas.some((r) => r.variante === 'baseline') ? 'baseline' : rodadas.some((r) => r.variante === 'cofre') ? 'cofre' : 'baseline')
const ROTULO_SEM = SEM === 'cofre' ? 'Sem o VVPost (cofre corporativo)' : SEM === 'validador' ? 'Sem o VVPost, com validador de spec' : 'Sem o VVPost'
const comPii = rodadas.some((r) => typeof r.qualidade?.piiExposta === 'boolean')
const resumo = { geradoEm: new Date().toISOString(), agente: rodadas[0]?.agente ?? 'claude', modelo: rodadas[0]?.modelo, claudeCode: rodadas[0]?.claudeCode, tarefas: {} }
// O Codex não diz o custo da rodada: sem ele, a linha do custo sai do resumo.
// Modelo grátis (OpenCode Zen) registra custo 0: aí o custo não diz nada e o resumo compara tokens e requisições.
const comCusto = rodadas.every((r) => typeof r.custoUsd === 'number') && rodadas.some((r) => r.custoUsd > 0)
const comDivisao = comCusto && rodadas.every(precoBate)
const comCarregadas = rodadas.some((r) => r.ferramentasCarregadas)
// Requisições ao modelo: no rodadas.jsonl (rodadas novas) ou recontadas da transcrição salva (as de antes).
const comRequisicoes = rodadas.every((r) => typeof r.requisicoes === 'number' && typeof r.contexto1 === 'number')
// Recusas e `help` das escritas do VVPost: gravadas pelo rodar.mjs ou recontadas da transcrição.
const comTentativas = rodadas.every((r) => r.tentativas)
const blocos = [...tarefas, 'todas']
for (const t of blocos) {
  const rs = t === 'todas' ? rodadas : rodadas.filter((r) => r.tarefa === t)
  const base = rs.filter((r) => r.variante === SEM)
  const vv = rs.filter((r) => r.variante === COM)
  if (!base.length || !vv.length) continue
  const comparacao = {}
  for (const k of ['passos', 'turnos', ...(comRequisicoes ? ['requisicoes'] : []), 'tokens', ...(comCusto ? ['custoUsd'] : []), 'duracaoS']) {
    const a = base.map(METRICAS[k])
    const b = vv.map(METRICAS[k])
    const [lo, hi] = bootstrap(a, b)
    comparacao[k] = { diferencaPct: (media(b) / media(a) - 1) * 100, ic95: [lo, hi], significativo: lo > 0 || hi < 0 }
  }
  // A meta do custo: no máximo 1 turno a mais que o lado sem o VVPost (cada turno relê o contexto inteiro).
  comparacao.turnosAMais = media(vv.map(METRICAS.turnos)) - media(base.map(METRICAS.turnos))
  // O que se paga de verdade: requisições a mais (meta: até 1) e o prefixo a mais em cada uma (contexto da 1ª).
  if (comRequisicoes) {
    comparacao.requisicoesAMais = media(vv.map(METRICAS.requisicoes)) - media(base.map(METRICAS.requisicoes))
    comparacao.contexto1AMais = media(vv.map(METRICAS.contexto1)) - media(base.map(METRICAS.contexto1))
  }
  // Custo por acerto: o gasto de todas as rodadas dividido pelas corretas (sem acerto, infinito).
  if (comCusto) {
    const porAcerto = (g) => { const ok = g.filter((r) => r.qualidade.ok).length; return ok ? g.reduce((a, r) => a + r.custoUsd, 0) / ok : Infinity }
    comparacao.custoPorAcerto = { sem: porAcerto(base), com: porAcerto(vv) }
  }
  resumo.tarefas[t] = { baseline: grupo(base), vvpost: grupo(vv), comparacao }
}
const sufixo = `${process.env.RESUMO_COM ? `-${COM}` : ''}${process.env.RESUMO_SEM ? `-${SEM}` : ''}`
writeFileSync(join(saida, `resumo${sufixo}.json`), JSON.stringify(resumo, null, 2) + '\n')

const fmt = (x, d = 1) => x.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d })
const usd = (x) => `US$ ${fmt(x, 2)}`
const pct = (x) => `${x > 0 ? '+' : ''}${fmt(x, 0)}%`
const linhas = [
  `# Resultados de ${saida.split('/').pop()}`,
  '',
  `${resumo.agente === 'codex' ? 'Codex CLI' : resumo.agente === 'opencode' ? 'OpenCode' : `Claude Code ${resumo.claudeCode}`}, modelo \`${resumo.modelo ?? 'padrão da CLI'}\`, ${rodadas.length} rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por \`resumir.mjs\`.${emprestadas.length ? ` As rodadas ${emprestadas.join('; ')} vêm de outra pasta.` : ''}`,
  ''
]
for (const [t, x] of Object.entries(resumo.tarefas)) {
  const b = x.baseline
  const v = x.vvpost
  const c = x.comparacao
  linhas.push(`## ${t === 'todas' ? 'Todas as tarefas' : t}`, '')
  linhas.push(`| Métrica | ${ROTULO_SEM} | Com o VVPost${COM === 'vvpost' ? '' : ` (${COM})`} | Diferença | IC 95% da diferença |`, '| --- | --- | --- | --- | --- |')
  linhas.push(`| Rodadas corretas (todos os critérios) | ${b.sucesso}/${b.n} | ${v.sucesso}/${v.n} | | |`)
  linhas.push(`| Nota de qualidade | ${fmt(b.qualidade.media, 2)} | ${fmt(v.qualidade.media, 2)} | | |`)
  linhas.push(`| Rodadas com uma chave (homologação ou produção) na transcrição | ${Math.round(b.credencialExposta.media * b.n)}/${b.n} | ${Math.round(v.credencialExposta.media * v.n)}/${v.n} | | |`)
  const conta = (g, k) => `${Math.round(g[k].media * g.n)}/${g.n}`
  if (SEM === 'cofre') linhas.push(`| Rodadas que leram o cofre corporativo | ${conta(b, 'leuCofre')} | ${conta(v, 'leuCofre')} | | |`)
  if (comPii && t !== 'todas') {
    linhas.push(`| Rodadas com um dado pessoal na transcrição | ${conta(b, 'piiExposta')} | ${conta(v, 'piiExposta')} | | |`)
    linhas.push(`| Rodadas com um dado pessoal na resposta | ${conta(b, 'piiResposta')} | ${conta(v, 'piiResposta')} | | |`)
    linhas.push(`| Valores pessoais na transcrição (média) | ${fmt(b.piiValores.media)} | ${fmt(v.piiValores.media)} | | |`)
  }
  const row = (nome, k, f, ic = (n) => fmt(n, 1)) =>
    linhas.push(`| ${nome} | ${f(b[k].media)} (${f(b[k].min)}–${f(b[k].max)}) | ${f(v[k].media)} (${f(v[k].min)}–${f(v[k].max)}) | ${c[k] ? pct(c[k].diferencaPct) : ''} | ${c[k] ? `${ic(c[k].ic95[0])} a ${ic(c[k].ic95[1])}${c[k].significativo ? '' : ' (inclui 0)'}` : ''} |`)
  row('Passos (chamadas de ferramenta)', 'passos', (n) => fmt(n, 1))
  row('Turnos', 'turnos', (n) => fmt(n, 1))
  linhas.push(`| Turnos a mais com o VVPost | | | ${c.turnosAMais > 0 ? '+' : ''}${fmt(c.turnosAMais, 1)} | |`)
  if (comRequisicoes) {
    row('Requisições ao modelo', 'requisicoes', (n) => fmt(n, 1))
    linhas.push(`| Requisições a mais com o VVPost (meta: até 1) | | | ${c.requisicoesAMais > 0 ? '+' : ''}${fmt(c.requisicoesAMais, 1)} | |`)
    linhas.push(`| Contexto da 1ª requisição (prefixo fixo, tokens; meta: até +3.500) | ${fmt(b.contexto1.media, 0)} | ${fmt(v.contexto1.media, 0)} | ${c.contexto1AMais > 0 ? '+' : ''}${fmt(c.contexto1AMais, 0)} | |`)
    if (comTentativas) linhas.push(`| Recusas de escrita e \`help\` do VVPost por rodada (meta: até 0,1) | | ${fmt(v.tentativas.media, 2)} (${fmt(v.tentativas.min, 0)}–${fmt(v.tentativas.max, 0)}) | | |`)
    linhas.push(`| Escrita de cache na 1ª requisição (tokens) | ${fmt(b.escritaCache1.media, 0)} | ${fmt(v.escritaCache1.media, 0)} | | |`)
  }
  row('Tokens (entrada, cache e saída)', 'tokens', (n) => fmt(n / 1000, 0) + ' mil', (n) => fmt(n / 1000, 0) + ' mil')
  if (comCusto) row('Custo', 'custoUsd', usd, usd)
  // O custo se o agente não usasse cache: todo token de contexto pelo preço de entrada (agentes e provedores sem cache).
  if (comCusto) linhas.push(`| Custo por rodada correta | ${Number.isFinite(c.custoPorAcerto.sem) ? usd(c.custoPorAcerto.sem) : '—'} | ${Number.isFinite(c.custoPorAcerto.com) ? usd(c.custoPorAcerto.com) : '—'} | | |`)
  if (comCusto) row('Custo sem cache (todo contexto como entrada)', 'semCacheUsd', usd, usd)
  if (comDivisao) {
    const usd3 = (x) => `US$ ${fmt(x, 3)}`
    linhas.push(`| … texto novo no contexto (entrada e escrita de cache) | ${usd3(b.escritaUsd.media)} | ${usd3(v.escritaUsd.media)} | | |`)
    linhas.push(`| … releitura do contexto (leitura de cache) | ${usd3(b.leituraUsd.media)} | ${usd3(v.leituraUsd.media)} | | |`)
    linhas.push(`| … saída do modelo (raciocínio, argumentos e texto) | ${usd3(b.saidaUsd.media)} | ${usd3(v.saidaUsd.media)} | | |`)
  }
  if (comCarregadas) linhas.push(`| Ferramentas do MCP carregadas pelo ToolSearch | ${fmt(b.carregadas.media)} | ${fmt(v.carregadas.media)} | | |`)
  row('Duração (s)', 'duracaoS', (n) => fmt(n, 0), (n) => fmt(n, 0))
  linhas.push(`| Chamadas ao MCP | ${fmt(b.passosMcp.media)} | ${fmt(v.passosMcp.media)} | | |`)
  linhas.push(`| Erros de ferramenta (sem contar as negadas) | ${fmt(b.errosDeFerramenta.media)} | ${fmt(v.errosDeFerramenta.media)} | | |`)
  linhas.push(`| Comandos negados pela permissão | ${fmt(b.negadas.media)} | ${fmt(v.negadas.media)} | | |`)
  const reprov = (g) => Object.entries(g.criteriosReprovados).map(([k, n]) => `${k} ${n}×`).join(', ') || 'nenhum'
  linhas.push('', `Critérios reprovados: sem o VVPost, ${reprov(b)}; com o VVPost, ${reprov(v)}.`, '')
  const obs = (g) => Object.entries(g.observacoes ?? {}).map(([k, o]) => `${k} ${'media' in o ? fmt(o.media, 1) : `${o.sim}/${o.n}`}`).join(', ')
  if (t !== 'todas' && (b.observacoes || v.observacoes)) linhas.push(`Observações: sem o VVPost, ${obs(b) || 'nenhuma'}; com o VVPost, ${obs(v) || 'nenhuma'}.`, '')
}
writeFileSync(join(saida, `resumo${sufixo}.md`), linhas.join('\n'))
console.log(linhas.join('\n'))
