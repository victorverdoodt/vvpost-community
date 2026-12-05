// Compara duas versões do VVPost na mesma bateria (laço de instruções e contratos do MCP): junta o braço `vvpost` da
// pasta de referência (o main) com o da pasta candidata, renomeado `candidato`, e o resumir.mjs compara os dois como
// compararia o baseline com o VVPost. O baseline da referência, se houver, vai junto para a meta "requisições a mais".
//
//   node bench/agentes/comparar.mjs <pasta-referencia> <pasta-candidata> [--saida <pasta>]
//
// Sem --saida, grava em <pasta-candidata>-x-<nome da referência>. Gera resumo-candidato-vvpost.md (candidato contra o
// main: a coluna "Sem o VVPost" é o VVPost da referência) e resumo-candidato-baseline.md (contra o baseline dela).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const AQUI = fileURLToPath(new URL('.', import.meta.url))
const a = process.argv.slice(2)
const i = a.indexOf('--saida')
const saidaArg = i >= 0 ? a.splice(i, 2)[1] : null
const [ref, cand] = a.map((p) => resolve(p))
if (!ref || !cand) {
  console.error('uso: node bench/agentes/comparar.mjs <pasta-referencia> <pasta-candidata> [--saida <pasta>]')
  process.exit(2)
}
const ler = (dir) => readFileSync(join(dir, 'rodadas.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
const saida = resolve(saidaArg ?? `${cand}-x-${basename(ref)}`)
mkdirSync(saida, { recursive: true })
const doRef = ler(ref).filter((r) => r.variante === 'vvpost' || r.variante === 'baseline')
const doCand = ler(cand)
  .filter((r) => r.variante === 'vvpost')
  .map((r) => ({ ...r, variante: 'candidato', rodada: r.rodada.replace('.vvpost.', '.candidato.'), origem: basename(cand) }))
const tarefas = new Set(doCand.map((r) => r.tarefa))
const linhas = [...doRef.filter((r) => tarefas.has(r.tarefa)).map((r) => ({ ...r, origem: basename(ref) })), ...doCand]
writeFileSync(join(saida, 'rodadas.jsonl'), linhas.map((l) => JSON.stringify(l)).join('\n') + '\n')
writeFileSync(join(saida, 'origem.json'), JSON.stringify({ referencia: ref, candidata: cand }, null, 2) + '\n')
for (const [sem, com] of [['vvpost', 'candidato'], ['baseline', 'candidato']]) {
  if (!linhas.some((l) => l.variante === sem)) continue
  const r = spawnSync(process.execPath, [join(AQUI, 'resumir.mjs'), saida], { encoding: 'utf8', env: { ...process.env, RESUMO_SEM: sem, RESUMO_COM: com } })
  if (r.status !== 0) throw new Error(r.stderr || r.stdout)
}
console.log(saida)
if (!existsSync(join(saida, 'resumo-candidato-vvpost.md'))) console.error('sem a referência do VVPost nas mesmas tarefas')
