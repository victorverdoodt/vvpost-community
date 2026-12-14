// TEMPORÁRIO: roda o benchmark de RAM com cada variante de VVPOST_EXP e resume.
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
const variants = (process.env.EXP_VARIANTS ?? 'base').split(' ')
const out = {}
for (const v of variants) {
  const env = { ...process.env, VVPOST_EXP: v === 'base' ? '' : v, VVPOST_EXP_LOOP: '1' }
  spawnSync(process.execPath, ['scripts/bench-startup.mjs', '--runs', process.env.EXP_RUNS ?? '5', '--report-only'], { env, stdio: 'inherit' })
  try {
    const d = JSON.parse(readFileSync('bench-results.json', 'utf8'))
    out[v] = { idle: d.result.idleMemoryMB, byType: d.result.idleByProcessType, samples: d.samples.map((s) => s.idleMemoryMB), cold: d.result.coldStartMs, diag: d.samples.at(-1).diag }
  } catch (e) { out[v] = { error: String(e) } }
  console.log('EXP', v, JSON.stringify({ idle: out[v].idle, byType: out[v].byType, samples: out[v].samples, cold: out[v].cold }))
}
writeFileSync('bench-exp.json', JSON.stringify(out, null, 2))
