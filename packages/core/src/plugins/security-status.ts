interface Snapshot {
  gate?: { status: string; blocked: number }
  coverage?: { tested: number; total: number }
  compliance?: { passed: number; failed: number; pending: number }
  requirements?: { source: string; status: string }[]
  exceptions?: { active: boolean; until: string }[]
  evidence?: { db?: number }[]
  findings?: { severity: string; review: string }[]
}
export function freshSecurity<T extends Snapshot>(input: T): T {
  const r = structuredClone(input)
  let changed = false
  for (const e of r.exceptions ?? [])
    if (e.active && !(Date.parse(e.until) > Date.now())) {
      e.active = false
      changed = true
    }
  if (r.evidence?.some((e) => e.db && Date.now() / 1000 - e.db > 14 * 86400)) {
    for (const req of r.requirements ?? [])
      if (req.source === 'OSV' && (req.status === 'passed' || req.status === 'failed')) {
        if (r.coverage) r.coverage.tested--
        if (r.compliance) {
          r.compliance[req.status]--
          r.compliance.pending++
        }
        req.status = 'stale'
        changed = true
      }
  }
  if (changed && r.gate && r.gate.status !== 'disabled') r.gate.status = 'incomplete'
  return r
}
