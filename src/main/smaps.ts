/** Memória privada (Pss_Anon + Pss_Shmem) e PSS de um smaps_rollup do Linux, em kB. */
export function parseSmapsRollup(rollup: string): { kb: number; pss: number } | null {
  const field = (name: string) => {
    const match = new RegExp(`^${name}:\\s+(\\d+) kB`, 'm').exec(rollup)
    return match ? Number(match[1]) : null
  }
  const pss = field('Pss')
  const anon = field('Pss_Anon')
  if (pss === null || anon === null) return null
  return { kb: anon + (field('Pss_Shmem') ?? 0), pss }
}
