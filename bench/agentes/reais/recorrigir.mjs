// Corrige de novo rodadas já feitas, a partir do diff.patch de cada uma: monta o repositório da variante,
// aplica o diff e roda os critérios (a suíte e o aceite oculto inclusive). A consulta não tem o que reaplicar:
// a resposta e a transcrição ficam como estavam.
//   node bench/agentes/reais/recorrigir.mjs <pasta de resultados> [--repo microblog]
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { REPOS } from './repos.mjs'
import { obterRepo, preparar, venvPython } from './rodar.mjs'
import { corrigir } from './corrigir.mjs'

const saida = resolve(process.argv[2])
const def = REPOS[process.argv[process.argv.indexOf('--repo') + 1] ?? 'microblog'] ?? REPOS.microblog
const repo = obterRepo(def)
const linhas = readFileSync(join(saida, 'rodadas.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
for (const r of linhas) {
  if (r.tarefa === 'mb-consultar') continue
  const base = mkdtempSync(join(tmpdir(), 'vvpost-recorrigir-'))
  const dir = preparar(def, repo, r.variante, join(base, def.nome))
  const ap = spawnSync('git', ['apply', '--whitespace=nowarn', join(saida, 'rodadas', r.rodada, 'diff.patch')], { cwd: dir, encoding: 'utf8' })
  if (ap.status !== 0) throw new Error(`${r.rodada}: o diff não aplica: ${ap.stderr}`)
  const antes = r.qualidade?.ok
  r.qualidade = corrigir(def, r.tarefa, r.variante, dir, { esperado: r.homolog?.esperado, resposta: r.resposta, python: venvPython(repo.venv) })
  rmSync(base, { recursive: true, force: true })
  console.log(`${r.rodada}: ${antes ? '✓' : '✗'} → ${r.qualidade.ok ? '✓' : '✗'}`)
  writeFileSync(join(saida, 'rodadas', r.rodada, 'resultado.json'), JSON.stringify(r, null, 2))
}
writeFileSync(join(saida, 'rodadas.jsonl'), linhas.map((l) => JSON.stringify(l)).join('\n') + '\n')
