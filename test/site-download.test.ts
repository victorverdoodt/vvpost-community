import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// A página do projeto aponta o download para uma versão fixa (o GitHub não tem /releases/latest para pré-release).
// Todo link de release e a softwareVersion do JSON-LD têm de falar da mesma versão, nas duas línguas.
describe('site: links de download', () => {
  for (const page of ['site/index.html', 'site/pt-BR/index.html']) {
    it(`${page} aponta todos os downloads para a versão do JSON-LD`, () => {
      const html = readFileSync(join(__dirname, '..', page), 'utf8')
      const version = /"softwareVersion":"([^"]+)"/.exec(html)?.[1]
      expect(version).toBeTruthy()
      const tags = [...html.matchAll(/releases\/(?:download|tag)\/(v[^/"]+)/g)].map((m) => m[1])
      expect(tags.length).toBeGreaterThanOrEqual(3)
      expect(new Set(tags)).toEqual(new Set([`v${version}`]))
      const files = [...html.matchAll(/releases\/download\/v[^/]+\/(VVPost-[^"]+)"/g)].map((m) => m[1])
      for (const f of files) expect(f).toContain(`-${version}-`)
      expect(html).toContain('id="download"')
    })
  }
})
