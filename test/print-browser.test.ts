import { expect, it } from 'vitest'
import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { builtPrintPage, renderSvgInBrowser } from '../src/main/docs/print-spawn'

it.skipIf(!process.env.VVPOST_TEST_PRINT_BROWSER)('reuses the packaged print page for SVGs without Electron', async () => {
  const started = performance.now()
  const results = await renderSvgInBrowser([{id:'probe',source:'graph TD\n A-->B'}],resolve('out/renderer'))
  console.log('SVG ms',Math.round(performance.now()-started))
  expect(results?.[0]?.id).toBe('probe')
  expect(new TextDecoder().decode(results?.[0]?.data)).toContain('<svg')
}, 120000)

it('só abre o navegador para a página de impressão do build, não a do código-fonte', () => {
  // No código-fonte o print.html carrega ./src/print.ts: o navegador abria e ficava sem o desenhista (o export do site
  // no Windows passava de 30 s esperando o Chrome e o Edge).
  expect(builtPrintPage(resolve('src/renderer'))).toBe(false)
  expect(builtPrintPage(resolve('nao-existe'))).toBe(false)
  if (existsSync('out/renderer/print.html')) expect(builtPrintPage(resolve('out/renderer'))).toBe(true)
})
