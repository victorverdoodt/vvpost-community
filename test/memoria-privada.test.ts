import { describe, expect, it } from 'vitest'
import { parseSmapsRollup } from '../src/main/smaps'

// Trecho real de um renderer do VVPost no Linux (Electron 44, xvfb).
const ROLLUP = `55a0c0a00000-7ffd8e1fe000 ---p 00000000 00:00 0                          [rollup]
Rss:              101720 kB
Pss:               87384 kB
Pss_Dirty:         35466 kB
Pss_Anon:          28556 kB
Pss_File:          51918 kB
Pss_Shmem:          6910 kB
Shared_Clean:      40136 kB
Private_Clean:     23780 kB
Private_Dirty:     29712 kB
`

describe('memória privada no Linux', () => {
  it('soma Pss_Anon e Pss_Shmem e deixa de fora as páginas de arquivo', () => {
    expect(parseSmapsRollup(ROLLUP)).toEqual({ kb: 28556 + 6910, pss: 87384 })
  })

  it('sem Pss_Shmem conta só o anônimo', () => {
    expect(parseSmapsRollup('Pss: 100 kB\nPss_Anon: 40 kB\nPss_File: 60 kB\n')).toEqual({ kb: 40, pss: 100 })
  })

  it('kernel sem os campos Pss_* devolve null (o app cai no working set)', () => {
    expect(parseSmapsRollup('Rss: 100 kB\nPss: 80 kB\n')).toBeNull()
  })
})
