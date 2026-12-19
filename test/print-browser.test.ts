import { expect, it } from 'vitest'
import { resolve } from 'node:path'
import { renderSvgInBrowser } from '../src/main/docs/print-spawn'

it.skipIf(!process.env.VVPOST_TEST_PRINT_BROWSER)('reuses the packaged print page for SVGs without Electron', async () => {
  const started = performance.now()
  const results = await renderSvgInBrowser([{id:'probe',source:'graph TD\n A-->B'}],resolve('out/renderer'))
  console.log('SVG ms',Math.round(performance.now()-started))
  expect(results?.[0]?.id).toBe('probe')
  expect(new TextDecoder().decode(results?.[0]?.data)).toContain('<svg')
}, 120000)
