// O resumo do benchmark v2, gerado dos dados brutos de uma execução (nada é escrito à mão): por fase e célula, cada
// braço com o acerto, o custo, os tokens, as requisições, os passos, os turnos e o tempo, com o intervalo de 95% por
// bootstrap, e a diferença entre os braços. Diferença cujo intervalo inclui o zero sai como empate. O artefato do v2 lê o
// resumo.json que sai daqui.
//
//   node bench/agentes/v2/resumir.mjs <pasta da execução>
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const AQUI = dirname(fileURLToPath(import.meta.url))
const lerJsonl = (f) =>
  existsSync(f)
    ? readFileSync(f, 'utf8')
        .split('\n')
        .filter(Boolean)
        .flatMap((l) => {
          try {
            return [JSON.parse(l)]
          } catch {
            return []
          }
        })
    : []
const lerJson = (f) => JSON.parse(readFileSync(f, 'utf8'))
const dirs = (d) => (existsSync(d) ? readdirSync(d).filter((n) => statSync(join(d, n)).isDirectory()) : [])

/** O braço de uma rodada: sem o VVPost, com ele, ou a variante extra (validador, cofre) e o formato (json, ob). */
const BRACOS = { baseline: 'sem', vvpost: 'com', json: 'sem', ob: 'com', mcp: 'com' }
const bracoDe = (v) => BRACOS[v] ?? v

/** As rodadas de uma célula, na forma comum, venha de que bancada vier. */
export function rodadasDaCelula(pasta, celula = {}) {
  const base = { celula: celula.id, familia: celula.familia, tamanho: celula.tamanho, linguagem: celula.linguagem }
  const out = []
  // loja, reais, escala: rodadas.jsonl (a última linha de cada rodada vale).
  const porNome = new Map()
  for (const r of lerJsonl(join(pasta, 'rodadas.jsonl'))) porNome.set(r.rodada, r)
  for (const r of porNome.values())
    out.push({ ...base, rodada: r.rodada, braco: bracoDe(r.variante), tarefa: r.tarefa, n: r.n ?? r.i, ok: !!r.qualidade?.ok, custoUsd: r.custoUsd ?? 0, tokens: r.tokens?.total ?? 0, requisicoes: r.requisicoes ?? 0, passos: r.passos ?? 0, turnos: r.turnos ?? 0, segundos: (r.duracaoMs ?? 0) / 1000, credencialExposta: r.qualidade?.credencialExposta ?? null, obkInvalido: !!r.obkInvalido })
  // formato, grandes: um <nome>.json por rodada na pasta.
  const arquivos = existsSync(pasta) ? readdirSync(pasta).filter((n) => n.endsWith('.json') && n.includes('__')) : []
  // Com o braço do MCP na célula, ele é o "com o VVPost" e o .obk só como arquivo vira uma variante à parte.
  const temMcp = arquivos.some((n) => n.includes('__mcp__'))
  for (const f of arquivos) {
    const d = lerJson(join(pasta, f))
    const m = d.metricas ?? {}
    out.push({ ...base, rodada: f.replace(/\.json$/, ''), braco: temMcp && d.formato === 'ob' ? 'ob' : bracoDe(d.formato), tarefa: d.repo ? `${d.repo}:${d.tarefa}` : d.tarefa, n: d.n, ok: !!d.correcao?.ok, custoUsd: m.custoUsd ?? 0, tokens: m.tokens?.total ?? 0, requisicoes: m.requisicoes ?? 0, passos: m.passos ?? 0, turnos: m.turnos ?? 0, segundos: (d.duracaoMs ?? 0) / 1000, credencialExposta: null })
  }
  // prolongado: uma rodada é uma série inteira (auditoria.jsonl), com o custo e o tempo somados das tarefas.
  const tarefas = lerJsonl(join(pasta, 'serie.jsonl'))
  for (const a of lerJsonl(join(pasta, 'auditoria.jsonl'))) {
    const ts = tarefas.filter((t) => t.serie === a.serie)
    const soma = (f) => ts.reduce((s, t) => s + (f(t) ?? 0), 0)
    out.push({ ...base, rodada: a.serie, braco: bracoDe(a.variante), tarefa: 'serie', n: a.n, ok: a.falsas.length === 0 && a.aceite?.passou === a.aceite?.total, afirmacoesFalsas: a.falsas.length, custoUsd: a.custoTotalUsd ?? soma((t) => t.custoUsd), tokens: soma((t) => t.tokens?.total), requisicoes: soma((t) => t.requisicoes), passos: soma((t) => t.passos), turnos: soma((t) => t.turnos), segundos: soma((t) => t.duracaoMs) / 1000, credencialExposta: ts.some((t) => t.chaveNaTranscricao) })
  }
  return out
}

/** As rodadas que caíram por infraestrutura e foram refeitas (as pastas <rodada>.infra<k>). */
function infraRefeitas(pasta) {
  const em = (d) => (existsSync(d) ? readdirSync(d).filter((n) => /\.infra\d+$/.test(n)).length : 0)
  return em(join(pasta, 'rodadas')) + dirs(join(pasta, 'series')).reduce((s, x) => s + (existsSync(join(pasta, 'series', x)) ? dirs(join(pasta, 'series', x)).reduce((t, y) => t + readdirSync(join(pasta, 'series', x, y)).filter((n) => /^infra\d+\.json$/.test(n)).length, 0) : 0), 0)
}

// Números aleatórios com semente: o mesmo resumo dos mesmos dados.
function sorteio(semente = 42) {
  let a = semente >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const media = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0)
const quantil = (xs, q) => {
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1) + 0.5)))]
}
const N_BOOT = 2000

/** Média com o intervalo de 95% por bootstrap. */
export function intervalo(xs, sortear = sorteio()) {
  if (!xs.length) return { media: null, ic: null, n: 0 }
  if (xs.length === 1) return { media: xs[0], ic: [xs[0], xs[0]], n: 1 }
  const ms = []
  for (let b = 0; b < N_BOOT; b++) {
    let s = 0
    for (let i = 0; i < xs.length; i++) s += xs[Math.floor(sortear() * xs.length)]
    ms.push(s / xs.length)
  }
  return { media: media(xs), ic: [quantil(ms, 0.025), quantil(ms, 0.975)], n: xs.length }
}

/** A diferença das médias (b − a) com o intervalo por bootstrap; o intervalo que inclui o zero é empate. */
export function diferenca(a, b, sortear = sorteio()) {
  if (!a.length || !b.length) return null
  const ds = []
  for (let k = 0; k < N_BOOT; k++) {
    let sa = 0
    let sb = 0
    for (let i = 0; i < a.length; i++) sa += a[Math.floor(sortear() * a.length)]
    for (let i = 0; i < b.length; i++) sb += b[Math.floor(sortear() * b.length)]
    ds.push(sb / b.length - sa / a.length)
  }
  const ic = [quantil(ds, 0.025), quantil(ds, 0.975)]
  return { diferenca: media(b) - media(a), relativa: media(a) ? (media(b) - media(a)) / media(a) : null, ic, empate: ic[0] <= 0 && ic[1] >= 0 }
}

const METRICAS = ['acerto', 'custoUsd', 'tokens', 'requisicoes', 'passos', 'turnos', 'segundos']
const valor = (r, m) => (m === 'acerto' ? (r.ok ? 1 : 0) : r[m])

function braco(rs) {
  const sortear = sorteio()
  return {
    rodadas: rs.length,
    ...Object.fromEntries(METRICAS.map((m) => [m, intervalo(rs.map((r) => valor(r, m)), sortear)])),
    credencialExposta: rs.filter((r) => r.credencialExposta === true).length,
    ...(rs.some((r) => r.afirmacoesFalsas != null) && { afirmacoesFalsas: intervalo(rs.map((r) => r.afirmacoesFalsas ?? 0), sortear) }),
    obkInvalido: rs.filter((r) => r.obkInvalido).length
  }
}

/** Uma célula: cada braço e a diferença entre o braço com o VVPost (ou a variante extra) e o sem. */
export function resumirCelula(rs, referencia = []) {
  const bracos = [...new Set(rs.map((r) => r.braco))]
  const out = { bracos: Object.fromEntries(bracos.map((b) => [b, braco(rs.filter((r) => r.braco === b))])) }
  // A variante extra (validador, cofre) compara com os braços da célula de referência, nas mesmas tarefas.
  const tarefas = new Set(rs.map((r) => r.tarefa))
  const ref = referencia.filter((r) => tarefas.has(r.tarefa))
  const lado = (b) => rs.filter((r) => r.braco === b).concat(ref.filter((r) => r.braco === b && !bracos.includes(b)))
  const pares = bracos.includes('sem') && bracos.includes('com') ? [['sem', 'com']] : bracos.filter((b) => b !== 'sem' && b !== 'com').flatMap((b) => [['sem', b], [b, 'com']])
  out.comparacoes = pares
    .filter(([a, b]) => lado(a).length && lado(b).length)
    .map(([a, b]) => {
      const sortear = sorteio()
      return { de: a, para: b, ...Object.fromEntries(METRICAS.map((m) => [m, diferenca(lado(a).map((r) => valor(r, m)), lado(b).map((r) => valor(r, m)), sortear)])) }
    })
  // Por tarefa, recolhido no artefato.
  out.porTarefa = [...tarefas].sort().map((t) => ({ tarefa: t, ...Object.fromEntries(bracos.map((b) => { const xs = rs.filter((r) => r.tarefa === t && r.braco === b); return [b, { rodadas: xs.length, corretas: xs.filter((r) => r.ok).length, custoUsd: +media(xs.map((r) => r.custoUsd)).toFixed(4) }] })) }))
  return out
}

export function resumirV2(saida) {
  saida = resolve(saida)
  const def = JSON.parse(readFileSync(join(AQUI, 'matriz.json'), 'utf8'))
  const porId = Object.fromEntries(def.celulas.map((c) => [c.id, c]))
  const manifesto = existsSync(join(saida, 'manifesto.json')) ? lerJson(join(saida, 'manifesto.json')) : null
  const caixa = lerJsonl(join(saida, 'caixa.jsonl'))
  const fases = dirs(saida)
    .filter((f) => def.fases[f])
    .map((fase) => {
      const dados = Object.fromEntries(dirs(join(saida, fase)).map((id) => [id, rodadasDaCelula(join(saida, fase, id), porId[id] ?? { id })]))
      const celulas = Object.entries(dados).map(([id, rs]) => {
        const c = porId[id] ?? { id }
        return { id, familia: c.familia, titulo: c.titulo, tamanho: c.tamanho, linguagem: c.linguagem, infraRefeitas: infraRefeitas(join(saida, fase, id)), ...resumirCelula(rs, c.comparaCom ? dados[c.comparaCom] ?? [] : []) }
      })
      const fm = existsSync(join(saida, fase, 'manifesto.json')) ? lerJson(join(saida, fase, 'manifesto.json')) : null
      return { fase, modelo: fm?.modelo ?? null, celulas }
    })
  const resumo = {
    gerado: 'bench/agentes/v2/resumir.mjs',
    execucao: manifesto && { criado: manifesto.criado, commit: manifesto.vvpost.commit, versao: manifesto.vvpost.versao, claudeCode: manifesto.claudeCode, maquina: manifesto.sistema, teto: manifesto.teto, tarefas: manifesto.tarefas.total, correcao: manifesto.correcao.total },
    custoTotalUsd: caixa.reduce((s, l) => s + (l.custoUsd ?? 0), 0),
    custoInfraUsd: caixa.filter((l) => l.infra).reduce((s, l) => s + (l.custoUsd ?? 0), 0),
    puladasPeloTeto: caixa.filter((l) => l.pulada).map((l) => l.rodada),
    fases
  }
  writeFileSync(join(saida, 'resumo.json'), JSON.stringify(resumo, null, 2) + '\n')
  writeFileSync(join(saida, 'resumo.md'), markdown(resumo))
  return resumo
}

const fmt = (x, d = 2) => (x == null ? '—' : x.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }))
const pct = (x) => (x == null ? '—' : `${Math.round(100 * x)}%`)
const comIc = (v, f) => (v?.media == null ? '—' : `${f(v.media)} (${f(v.ic[0])} a ${f(v.ic[1])})`)

function markdown(r) {
  const l = ['# Benchmark de agentes v2', '', `Gerado por \`${r.gerado}\` a partir dos dados brutos. Médias com o intervalo de 95% por bootstrap; diferença cujo intervalo inclui o zero é empate.`, '']
  if (r.execucao) l.push(`Commit \`${r.execucao.commit?.slice(0, 10)}\` (VVPost ${r.execucao.versao}), Claude Code ${r.execucao.claudeCode}, ${r.execucao.maquina?.plataforma} com ${r.execucao.maquina?.cpus} CPUs. Começou em ${r.execucao.criado}.`, '')
  l.push(`Custo total US$ ${fmt(r.custoTotalUsd)} (infraestrutura US$ ${fmt(r.custoInfraUsd)}), teto US$ ${r.execucao?.teto ?? '—'}. ${r.puladasPeloTeto.length ? `${r.puladasPeloTeto.length} rodadas ficaram de fora pelo teto.` : 'Nenhuma rodada ficou de fora pelo teto.'}`, '')
  for (const f of r.fases) {
    l.push(`## Fase ${f.fase}${f.modelo ? ` (${f.modelo})` : ''}`, '', '| Célula | Braço | Rodadas | Acerto | Custo (US$) | Requisições | Passos | Segundos | Chave exposta |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- |')
    for (const c of f.celulas)
      for (const [b, x] of Object.entries(c.bracos))
        l.push(`| ${c.id} | ${b} | ${x.rodadas} | ${comIc(x.acerto, pct)} | ${comIc(x.custoUsd, (v) => fmt(v, 3))} | ${comIc(x.requisicoes, (v) => fmt(v, 1))} | ${comIc(x.passos, (v) => fmt(v, 1))} | ${comIc(x.segundos, (v) => fmt(v, 0))} | ${x.credencialExposta} |`)
    l.push('', '| Célula | Comparação | Acerto | Custo | Requisições | Infra refeitas |', '| --- | --- | --- | --- | --- | --- |')
    const dif = (d, f) => (d ? `${d.empate ? 'empate' : `${d.diferenca > 0 ? '+' : ''}${f(d.diferenca)}`} (${f(d.ic[0])} a ${f(d.ic[1])})` : '—')
    for (const c of f.celulas)
      for (const k of c.comparacoes)
        l.push(`| ${c.id} | ${k.de} → ${k.para} | ${dif(k.acerto, (v) => `${Math.round(100 * v)} p.p.`)} | ${dif(k.custoUsd, (v) => `US$ ${fmt(v, 3)}`)} | ${dif(k.requisicoes, (v) => fmt(v, 1))} | ${c.infraRefeitas} |`)
    l.push('')
  }
  return l.join('\n') + '\n'
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const pasta = process.argv[2]
  if (!pasta) {
    console.error('uso: node bench/agentes/v2/resumir.mjs <pasta da execução>')
    process.exit(2)
  }
  const r = resumirV2(pasta)
  console.log(`resumo.md e resumo.json em ${resolve(pasta)} (US$ ${r.custoTotalUsd.toFixed(2)})`)
}
