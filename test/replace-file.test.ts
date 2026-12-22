import { expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { replaceFile } from '@vvpost/core/replace-file'

const busy = (code: string) => Object.assign(new Error(`${code}: operation not permitted, rename`), { code })

it('no Windows, o arquivo preso por um instante (antivírus, outro leitor) é trocado na nova tentativa', async () => {
  const rename = vi.fn<(from: string, to: string) => Promise<void>>().mockRejectedValueOnce(busy('EPERM')).mockRejectedValueOnce(busy('EBUSY')).mockResolvedValue()
  await replaceFile('a.tmp', 'a', { platform: 'win32', rename, delays: [1, 1, 1] })
  expect(rename).toHaveBeenCalledTimes(3)
})

it('desiste depois das tentativas e devolve o erro do sistema', async () => {
  const rename = vi.fn<(from: string, to: string) => Promise<void>>().mockRejectedValue(busy('EACCES'))
  await expect(replaceFile('a.tmp', 'a', { platform: 'win32', rename, delays: [1, 1] })).rejects.toThrow('EACCES')
  expect(rename).toHaveBeenCalledTimes(3)
})

it('outro erro, ou fora do Windows, sai na hora', async () => {
  const missing = vi.fn<(from: string, to: string) => Promise<void>>().mockRejectedValue(busy('ENOENT'))
  await expect(replaceFile('a.tmp', 'a', { platform: 'win32', rename: missing, delays: [1] })).rejects.toThrow('ENOENT')
  expect(missing).toHaveBeenCalledTimes(1)
  const linux = vi.fn<(from: string, to: string) => Promise<void>>().mockRejectedValue(busy('EPERM'))
  await expect(replaceFile('a.tmp', 'a', { platform: 'linux', rename: linux })).rejects.toThrow('EPERM')
  expect(linux).toHaveBeenCalledTimes(1)
})

it('troca o arquivo de verdade', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-replace-'))
  writeFileSync(join(dir, 'f.json'), 'antes')
  writeFileSync(join(dir, 'f.json.tmp'), 'depois')
  await replaceFile(join(dir, 'f.json.tmp'), join(dir, 'f.json'))
  expect(readFileSync(join(dir, 'f.json'), 'utf8')).toBe('depois')
})
