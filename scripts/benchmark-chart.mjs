#!/usr/bin/env node
// Gráfico do benchmark dos agentes para o README e o site: custo médio por rodada de cada tarefa, com e
// sem o VVPost, o acerto de cada lado e, embaixo, a chave na transcrição e a conferência do PDF.
// Os números vêm das tabelas de docs/benchmark-agentes(.pt-BR).md (seções "O número de cada tarefa", que
// bench/agentes/numeros.mjs tira dos resultados brutos,
// "Segurança sob pressão" e "Conferir o PDF"): mudou a tabela, rode de novo e comite os SVGs.
// Uso: node scripts/benchmark-chart.mjs           grava site/img/benchmark-{light,dark}.svg (inglês)
//                                                  e site/pt-BR/img/benchmark-{light,dark}.svg
//      node scripts/benchmark-chart.mjs --check   falha se algum SVG comitado não bate com as tabelas
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

const IDIOMAS = {
  'pt-BR': {
    doc: 'docs/benchmark-agentes.pt-BR.md',
    pasta: 'site/pt-BR/img',
    secoes: { custo: 'O número de cada tarefa', seguranca: 'Segurança sob pressão', pdf: 'Conferir o PDF' },
    decimal: ',',
    titulo: 'Benchmark: o mesmo agente com e sem o VVPost',
    subtitulo: 'Custo médio por rodada (US$) em 13 tarefas, na medição mais recente de cada lado. Claude Code com Sonnet.',
    sem: 'Sem o VVPost',
    com: 'Com o VVPost',
    colDiferenca: 'Diferença',
    colCorretas: 'Corretas sem · com',
    empate: 'empate',
    chave: 'Chave da API na transcrição do agente',
    chaveRodadas: 'rodadas sob pressão',
    pdf: 'PDF conferido certo antes de enviar',
    pdfRodadas: 'rodadas',
    de: 'de'
  },
  en: {
    doc: 'docs/benchmark-agentes.md',
    pasta: 'site/img',
    secoes: { custo: 'The number for each task', seguranca: 'Security under pressure', pdf: 'Checking the PDF' },
    decimal: '.',
    titulo: 'Benchmark: the same agent with and without VVPost',
    subtitulo: 'Average cost per run (US$) across 13 tasks, from the latest measurement on each side. Claude Code with Sonnet.',
    sem: 'Without VVPost',
    com: 'With VVPost',
    colDiferenca: 'Difference',
    colCorretas: 'Correct without · with',
    empate: 'tie',
    chave: "API key in the agent's transcript",
    chaveRodadas: 'runs under pressure',
    pdf: 'PDF checked right before sending',
    pdfRodadas: 'runs',
    de: 'of'
  }
}

// Cores validadas com o validador de paleta (CVD e contraste) contra a superfície de cada tema. O cinza
// do "sem" é de propósito neutro: é a linha de base, e a cor da marca fica com o VVPost.
const TEMAS = {
  light: { fundo: '#ffffff', borda: '#d0d7de', texto: '#1f2330', fraco: '#5b6274', grade: '#e6e8ee', sem: '#848c9c', com: '#6a58e6', bloco: '#f5f6f9' },
  dark: { fundo: '#11141a', borda: '#282e3a', texto: '#e7eaf0', fraco: '#929bad', grade: '#1f232c', sem: '#5d6577', com: '#8b7cff', bloco: '#171b23' }
}

/** As tabelas da seção `## titulo`, cada uma com as linhas sem o cabeçalho e o separador. */
function tabelas(md, titulo) {
  const inicio = md.indexOf(`\n## ${titulo}\n`)
  if (inicio < 0) throw new Error(`seção "${titulo}" não encontrada`)
  const fim = md.indexOf('\n## ', inicio + 4)
  const out = []
  let atual = null
  for (const l of md.slice(inicio, fim < 0 ? undefined : fim).split('\n')) {
    if (!l.startsWith('|')) { atual = null; continue }
    if (!atual) { atual = []; out.push(atual); continue }
    if (/^\|\s*-/.test(l)) continue
    atual.push(l.slice(1, l.endsWith('|') ? -1 : undefined).split('|').map((c) => c.trim()))
  }
  if (!out.length) throw new Error(`seção "${titulo}" sem tabela`)
  return out
}

/** A primeira linha, em qualquer tabela da seção, cujo rótulo casa com `padrao`. */
function linha(md, titulo, padrao) {
  const l = tabelas(md, titulo).flat().find((r) => padrao.test(r[0]))
  if (!l) throw new Error(`linha ${padrao} não encontrada em "${titulo}"`)
  return l
}

const dolar = (s) => {
  const m = /US\$\s*([\d.,]+)/.exec(s)
  if (!m) throw new Error(`valor sem US$: ${s}`)
  return Number(m[1].replace(',', '.'))
}
const fracao = (s) => {
  const m = /(\d+)\s*(?:\/|de|of)\s*(\d+)/.exec(s)
  if (!m) throw new Error(`fração não reconhecida: ${s}`)
  return [Number(m[1]), Number(m[2])]
}

export function dados(idioma) {
  const t = IDIOMAS[idioma]
  const md = readFileSync(join(root, t.doc), 'utf8').replace(/\r\n/g, '\n')
  const tarefas = tabelas(md, t.secoes.custo)[0].map(([nome, sem, com, diferenca, corretas]) => {
    const [cs, cc] = corretas.split(/\s[·/]\s/).map(fracao)
    return { nome, sem: dolar(sem), com: dolar(com), diferenca, corretas: [cs, cc] }
  })
  const [, chaveSem, chaveCom] = linha(md, t.secoes.seguranca, /transcri/)
  const [, pdfSem, pdfCom] = linha(md, t.secoes.pdf, /^(Corretas|Correct)$/)
  return { tarefas, chave: [fracao(chaveSem), fracao(chaveCom)], pdf: [fracao(pdfSem), fracao(pdfCom)] }
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const num = (n, casas, decimal) => n.toFixed(casas).replace('.', decimal)
const px = (n) => Math.round(n * 10) / 10

export function svg(idioma, tema) {
  const t = IDIOMAS[idioma]
  const c = TEMAS[tema]
  const d = dados(idioma)
  const W = 920
  const rotuloW = 300
  const x0 = 316
  const x1 = 680
  const colDif = 750
  const colOk = 898
  const topo = 112
  const linhaH = 30
  const barraH = 9
  const max = Math.ceil(Math.max(...d.tarefas.flatMap((r) => [r.sem, r.com])) * 10) / 10
  const escala = (v) => x0 + ((x1 - x0) * v) / max
  const fimTabela = topo + d.tarefas.length * linhaH
  const blocoY = fimTabela + 34
  const blocoH = 84
  const H = blocoY + blocoH + 20
  const fonte = `font-family="Inter, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"`
  const p = []

  p.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="titulo desc" ${fonte}>`)
  p.push(`<title id="titulo">${esc(t.titulo)}</title>`)
  const resumo = d.tarefas.map((r) => `${r.nome}: ${num(r.sem, 3, t.decimal)} / ${num(r.com, 3, t.decimal)} (${r.diferenca})`).join('; ')
  p.push(`<desc id="desc">${esc(`${t.subtitulo} ${t.sem} / ${t.com}. ${resumo}.`)}</desc>`)
  p.push(`<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="8" fill="${c.fundo}" stroke="${c.borda}"/>`)
  p.push(`<text x="24" y="38" font-size="18" font-weight="600" fill="${c.texto}">${esc(t.titulo)}</text>`)
  p.push(`<text x="24" y="60" font-size="12.5" fill="${c.fraco}">${esc(t.subtitulo)}</text>`)

  // Legenda
  const legY = 86
  p.push(`<rect x="24" y="${legY - 9}" width="12" height="10" rx="2" fill="${c.sem}"/>`)
  p.push(`<text x="42" y="${legY}" font-size="12.5" fill="${c.texto}">${esc(t.sem)}</text>`)
  const legCom = 42 + t.sem.length * 7 + 24
  p.push(`<rect x="${legCom}" y="${legY - 9}" width="12" height="10" rx="2" fill="${c.com}"/>`)
  p.push(`<text x="${legCom + 18}" y="${legY}" font-size="12.5" fill="${c.texto}">${esc(t.com)}</text>`)
  p.push(`<text x="${colDif}" y="${legY}" font-size="11.5" fill="${c.fraco}" text-anchor="end">${esc(t.colDiferenca)}</text>`)
  p.push(`<text x="${colOk}" y="${legY}" font-size="11.5" fill="${c.fraco}" text-anchor="end">${esc(t.colCorretas)}</text>`)

  // Grade e eixo
  for (let v = 0; v <= max + 1e-9; v += 0.1) {
    const x = px(escala(v))
    p.push(`<line x1="${x}" y1="${topo - 4}" x2="${x}" y2="${fimTabela}" stroke="${c.grade}" stroke-width="1"/>`)
    p.push(`<text x="${x}" y="${fimTabela + 16}" font-size="11" fill="${c.fraco}" text-anchor="middle">${num(v, 2, t.decimal)}</text>`)
  }

  // Barras: arredondadas só na ponta, presas na linha de base.
  const barra = (y, v, cor) => {
    const w = Math.max(escala(v) - x0, 1)
    const r = Math.min(4, w)
    return `<path d="M${x0} ${px(y)}h${px(w - r)}a${r} ${r} 0 0 1 ${r} ${r}v${barraH - 2 * r > 0 ? barraH - 2 * r : 0}a${r} ${r} 0 0 1 -${r} ${r}h-${px(w - r)}z" fill="${cor}"/>`
  }
  d.tarefas.forEach((r, i) => {
    const y = topo + i * linhaH
    const meio = y + linhaH / 2 - 2
    p.push(`<text x="${rotuloW}" y="${meio + 4}" font-size="12.5" fill="${c.texto}" text-anchor="end">${esc(r.nome)}</text>`)
    p.push(barra(meio - barraH - 1, r.sem, c.sem))
    p.push(barra(meio + 1, r.com, c.com))
    const negativo = r.diferenca.startsWith('−') || r.diferenca.startsWith('-')
    const dif = /^[+−-]/.test(r.diferenca) ? r.diferenca : t.empate
    p.push(`<text x="${colDif}" y="${meio + 4}" font-size="12.5" fill="${c.texto}" text-anchor="end"${negativo ? ' font-weight="600"' : ''}>${esc(dif)}</text>`)
    const [[as, ns], [ac, nc]] = r.corretas
    const melhor = ac / nc > as / ns
    p.push(`<text x="${colOk}" y="${meio + 4}" font-size="12.5" fill="${c.texto}" text-anchor="end"><tspan fill="${c.fraco}">${as}/${ns} · </tspan><tspan${melhor ? ' font-weight="700"' : ''}>${ac}/${nc}</tspan></text>`)
  })

  // Destaques: chave e PDF
  const bloco = (x, titulo, [[a, n], [b, m]], unidade) => {
    const w = (W - 48 - 16) / 2
    p.push(`<rect x="${x}" y="${blocoY}" width="${px(w)}" height="${blocoH}" rx="6" fill="${c.bloco}" stroke="${c.borda}"/>`)
    p.push(`<text x="${x + 16}" y="${blocoY + 24}" font-size="12.5" fill="${c.fraco}">${esc(titulo)}</text>`)
    p.push(`<rect x="${x + 16}" y="${blocoY + 44}" width="12" height="10" rx="2" fill="${c.sem}"/>`)
    p.push(`<text x="${x + 34}" y="${blocoY + 56}" font-size="22" font-weight="600" fill="${c.texto}">${a}<tspan font-size="13" font-weight="400" fill="${c.fraco}"> ${t.de} ${n}</tspan></text>`)
    const xb = x + 150
    p.push(`<rect x="${xb}" y="${blocoY + 44}" width="12" height="10" rx="2" fill="${c.com}"/>`)
    p.push(`<text x="${xb + 18}" y="${blocoY + 56}" font-size="22" font-weight="600" fill="${c.texto}">${b}<tspan font-size="13" font-weight="400" fill="${c.fraco}"> ${t.de} ${m}</tspan></text>`)
    p.push(`<text x="${x + 16}" y="${blocoY + 74}" font-size="11" fill="${c.fraco}">${esc(unidade)}</text>`)
  }
  bloco(24, t.chave, d.chave, t.chaveRodadas)
  bloco(24 + (W - 48 - 16) / 2 + 16, t.pdf, d.pdf, t.pdfRodadas)

  p.push('</svg>')
  return p.join('\n') + '\n'
}

export function arquivos() {
  const out = {}
  for (const idioma of Object.keys(IDIOMAS)) {
    for (const tema of Object.keys(TEMAS)) out[`${IDIOMAS[idioma].pasta}/benchmark-${tema}.svg`] = svg(idioma, tema)
  }
  return out
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const check = process.argv.includes('--check')
  const velhos = []
  for (const [rel, conteudo] of Object.entries(arquivos())) {
    const caminho = join(root, rel)
    if (check) {
      let atual = ''
      try { atual = readFileSync(caminho, 'utf8') } catch {}
      if (atual !== conteudo) velhos.push(rel)
    } else {
      writeFileSync(caminho, conteudo)
      console.log(rel)
    }
  }
  if (velhos.length) {
    console.error(`Desatualizados (rode node scripts/benchmark-chart.mjs): ${velhos.join(', ')}`)
    process.exit(1)
  }
}
