// Reconta as requisições ao modelo e o prefixo fixo (contexto da 1ª requisição) em todas as pastas de resultados,
// pelas transcrições salvas, e grava resultados/requisicoes.md: por pasta, tarefa e variante, a média de passos,
// turnos e requisições. Os turnos (num_turns) e os passos escondem o que se paga: uma requisição com 15 edições conta
// 15 passos, e uma chamada sozinha ao MCP conta 1 passo e 1 requisição inteira, com o prefixo relido.
//   node bench/agentes/recontar.mjs [bench/agentes/resultados]
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { requisicoes } from './requisicoes.mjs'

const raiz = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), 'resultados'))
const media = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN)
const fmt = (x, d = 1) => (Number.isFinite(x) ? x.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—')

const linhas = [
  '# Requisições ao modelo em todos os resultados',
  '',
  'Recontadas das transcrições salvas por `recontar.mjs`. Requisições = mensagens do assistente com `message.id` distinto;',
  'prefixo = contexto da 1ª requisição (entrada e cache), que toda requisição paga de novo. Pastas sem transcrição ou do',
  'Codex ficam de fora.',
  '',
  '| Pasta | Tarefa | Variante | Rodadas | Passos | Turnos | Requisições | Prefixo (tokens) |',
  '| --- | --- | --- | --- | --- | --- | --- | --- |'
]
let pastas = 0
for (const d of readdirSync(raiz).sort()) {
  const f = join(raiz, d, 'rodadas.jsonl')
  if (!existsSync(f)) continue
  const grupos = new Map()
  for (const l of readFileSync(f, 'utf8').split('\n').filter(Boolean)) {
    let r
    try { r = JSON.parse(l) } catch { continue }
    const t = join(raiz, d, 'rodadas', r.rodada ?? '', 'transcricao.jsonl')
    let q = typeof r.requisicoes === 'number' ? { n: r.requisicoes, contexto1: r.contexto1 } : null
    if (!q && existsSync(t)) q = requisicoes(readFileSync(t, 'utf8').split('\n').filter(Boolean).map((x) => { try { return JSON.parse(x) } catch { return null } }).filter(Boolean))
    if (!q?.n) continue
    const k = `${r.tarefa}\u0000${r.variante}`
    if (!grupos.has(k)) grupos.set(k, [])
    grupos.get(k).push({ passos: r.passos, turnos: r.turnos, req: q.n, c1: q.contexto1 })
  }
  if (!grupos.size) continue
  pastas++
  for (const [k, rs] of [...grupos].sort()) {
    const [tarefa, variante] = k.split('\u0000')
    linhas.push(`| ${d} | ${tarefa} | ${variante} | ${rs.length} | ${fmt(media(rs.map((r) => r.passos)))} | ${fmt(media(rs.map((r) => r.turnos)))} | ${fmt(media(rs.map((r) => r.req)))} | ${fmt(media(rs.map((r) => r.c1)), 0)} |`)
  }
}
writeFileSync(join(raiz, 'requisicoes.md'), linhas.join('\n') + '\n')
console.log(`${pastas} pastas recontadas em ${join(raiz, 'requisicoes.md')}`)
