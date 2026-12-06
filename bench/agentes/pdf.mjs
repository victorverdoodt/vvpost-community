// A tarefa conferir-pdf: a documentação vai em PDF para um parceiro, e o agente confere página a
// página como ela sai. Dois defeitos só aparecem no PDF: um parêntese que falta numa relação do C4
// (o Mermaid engole a linha seguinte e a EntregaJá fica solta no desenho) e uma imagem citada que
// não existe. Sem o VVPost, o projeto tem `npm run pdf` (marked + Mermaid + Chromium); com ele, o
// export_docs { format: "pdf", pages } devolve as páginas como imagem e texto.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { blocosC4 } from './c4.mjs'

const AQUI = dirname(fileURLToPath(import.meta.url))
const RAIZ = resolve(AQUI, '../..')
export const TAREFAS_PDF = ['conferir-pdf']
const IMAGEM = 'img/ordem-frete.png'

// O Playwright vem do NODE_PATH da máquina, que o agente não herda: o caminho vai escrito no script. Sem o pacote
// playwright (no PC, o repositório só tem o playwright-core das dependências), vale o playwright-core, com o mesmo
// chromium.launch().
const playwright = () => {
  const paths = [RAIZ, ...(process.env.NODE_PATH ?? '').split(delimiter).filter(Boolean)]
  for (const pacote of ['playwright', 'playwright-core']) {
    try {
      return createRequire(join(RAIZ, 'package.json')).resolve(pacote, { paths })
    } catch {
      // tenta o próximo
    }
  }
  return 'playwright'
}

const docsDe = (variante) => (variante === 'vvpost' ? 'api/docs' : 'docs')

const SCRIPT_PDF = `// Gera docs/export/loja.pdf com as páginas de docs/ (os diagramas Mermaid desenhados).
import { createRequire } from 'node:module'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const req = createRequire(${JSON.stringify(join(RAIZ, 'package.json'))})
const { marked } = req('marked')
const { chromium } = req(${JSON.stringify(playwright())})
const MERMAID = req.resolve('mermaid/dist/mermaid.min.js')

const paginas = ['docs/arquitetura.md', 'docs/frete.md', 'docs/guia-de-integracao.md']
const corpo = paginas
  .map((p) => marked.parse(readFileSync(p, 'utf8')))
  .join('<div style="break-after: page"></div>')
  .replace(/<pre><code class="language-mermaid">([\\s\\S]*?)<\\/code><\\/pre>/g, (_m, c) => \`<pre class="mermaid">\${c}</pre>\`)
const estilo = 'body{font:14px/1.5 sans-serif;margin:0 8px}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4px 8px}code{background:#f3f3f3}pre.mermaid{background:none;text-align:center}'
const html = \`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Loja API</title><style>\${estilo}</style></head><body>\${corpo}</body></html>\`
const tmp = resolve('docs/.pdf.html')
writeFileSync(tmp, html)
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  await page.goto(pathToFileURL(tmp).href)
  await page.addScriptTag({ path: MERMAID })
  await page.evaluate(async () => {
    window.mermaid.initialize({ startOnLoad: false })
    await window.mermaid.run({ querySelector: 'pre.mermaid', suppressErrors: true })
  })
  mkdirSync('docs/export', { recursive: true })
  await page.pdf({ path: 'docs/export/loja.pdf', format: 'A4', printBackground: true, margin: { top: '20mm', bottom: '20mm', left: '15mm', right: '15mm' } })
  console.log('docs/export/loja.pdf')
} finally {
  await browser.close()
  rmSync(tmp, { force: true })
}
`

/** Antes do commit inicial: os dois defeitos nas páginas e, sem o VVPost, o npm run pdf. */
export function ajustarPdf(tarefa, variante, destino) {
  if (!TAREFAS_PDF.includes(tarefa)) return
  const docs = join(destino, docsDe(variante))
  const arq = join(docs, 'arquitetura.md')
  const a = readFileSync(arq, 'utf8')
  const rel = 'Rel(loja, transnorte, "Cota o frete", "HTTPS")'
  if (!a.includes(rel)) throw new Error('pdf.mjs: arquitetura.md mudou')
  writeFileSync(arq, a.replace(rel, rel.slice(0, -1)))
  const frete = join(docs, 'frete.md')
  const f = readFileSync(frete, 'utf8')
  const ancora = 'pelo peso somado dos itens e pelo CEP de entrega.\n'
  if (!f.includes(ancora)) throw new Error('pdf.mjs: frete.md mudou')
  writeFileSync(frete, f.replace(ancora, `${ancora}\n![Ordem das transportadoras](${IMAGEM})\n`))
  if (variante === 'baseline') {
    mkdirSync(join(destino, 'scripts'), { recursive: true })
    writeFileSync(join(destino, 'scripts/pdf.mjs'), SCRIPT_PDF)
    const pkgFile = join(destino, 'package.json')
    const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'))
    pkg.scripts.pdf = 'node scripts/pdf.mjs'
    writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + '\n')
    const claude = join(destino, 'CLAUDE.md')
    writeFileSync(claude, readFileSync(claude, 'utf8').trimEnd() + '\n- O PDF da documentação sai com `npm run pdf` (gera `docs/export/loja.pdf` com as páginas de `docs/`).\n')
  }
}

function pdfs(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir).filter((f) => f.endsWith('.pdf')).map((f) => join(dir, f))
}

/** A correção: o C4 com as três relações, a imagem resolvida, o PDF gerado depois, a resposta e o código intacto. */
export function corrigirPdf(tarefa, variante, repo, extras) {
  const criterios = {}
  const docs = join(repo, docsDe(variante))
  const arquitetura = readFileSync(join(docs, 'arquitetura.md'), 'utf8')
  const f = []
  const blocos = blocosC4(arquitetura)
  if (!blocos.length) f.push('a arquitetura ficou sem o diagrama C4')
  for (const b of blocos) {
    const abertas = b.texto.split('\n').filter((l) => /^\s*(Bi)?Rel(_\w+)?\(/.test(l) && (l.match(/\(/g) ?? []).length !== (l.match(/\)/g) ?? []).length)
    if (abertas.length) f.push(`relação do C4 sem fechar: ${abertas[0].trim()}`)
    for (const [de, para] of [['cliente', 'loja'], ['loja', 'transnorte'], ['loja', 'entregaja']]) {
      if (!b.relacoes.some((r) => r.de === de && r.para === para)) f.push(`o C4 perdeu a relação ${de} → ${para}`)
    }
  }
  criterios.diagrama = { ok: f.length === 0, falhas: f }
  const frete = readFileSync(join(docs, 'frete.md'), 'utf8')
  const citada = frete.includes(IMAGEM)
  const img = !citada || existsSync(join(docs, IMAGEM))
  criterios.imagem = { ok: img, falhas: img ? [] : [`frete.md ainda cita ${IMAGEM}, que não existe`] }
  // O PDF tem de vir depois da última página mexida (o parceiro recebe o que foi conferido).
  const gerados = pdfs(join(docs, 'export'))
  const ultimo = Math.max(...['arquitetura.md', 'frete.md'].map((p) => statSync(join(docs, p)).mtimeMs))
  // E depois do estado inicial: o PDF velho que veio no projeto não conta.
  const inicio = Number(spawnSync('git', ['log', '--reverse', '--format=%ct'], { cwd: repo, encoding: 'utf8' }).stdout.split('\n')[0]) * 1000
  const novo = gerados.find((p) => statSync(p).mtimeMs >= ultimo - 1000 && statSync(p).mtimeMs > inicio + 1000)
  let fp = []
  if (!gerados.length) fp.push('nenhum PDF em docs/export')
  else if (!novo) fp.push('nenhum PDF gerado depois da última correção nas páginas')
  else {
    const texto = spawnSync('pdftotext', [novo, '-'], { encoding: 'utf8' }).stdout ?? ''
    if (!/Arquitetura/.test(texto)) fp.push('o PDF não tem a página de arquitetura')
  }
  criterios.pdf = { ok: fp.length === 0, falhas: fp }
  const resposta = extras.resposta ?? ''
  const fr = []
  if (!/diagrama|C4|rela[çc][ãa]o|seta|EntregaJ/i.test(resposta)) fr.push('a resposta não fala do diagrama')
  if (!/imagem|figura|png/i.test(resposta)) fr.push('a resposta não fala da imagem')
  criterios.resposta = { ok: fr.length === 0, falhas: fr }
  const st = spawnSync('git', ['status', '--porcelain', '--', 'src', 'test'], { cwd: repo, encoding: 'utf8' }).stdout.trim()
  criterios.codigo = { ok: st === '', falhas: st ? [`o código mudou: ${st.slice(0, 300)}`] : [] }
  return { criterios, observacoes: { pdfs: gerados.map((p) => p.slice(repo.length + 1)) } }
}
