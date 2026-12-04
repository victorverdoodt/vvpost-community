#!/usr/bin/env node
/**
 * Monta os extratores oficiais por ecossistema (official/<id> do victorverdoodt/vvpost-plugins) a partir das mesmas
 * fontes de fatos do núcleo (packages/core/src/docs/facts): o rolldown junta a fonte num index.js só, que o processo
 * do plugin carrega (extractors[id].extract), e o manifesto declara os arquivos, os tipos e a detecção. Enquanto as
 * fontes ficam também no núcleo, o fato sai igual pelos dois caminhos (test/official-extractors.test.ts).
 *
 *   node scripts/build-official-extractors.mjs <pasta official do vvpost-plugins>
 *   node scripts/build-official-extractors.mjs <pasta> --check     # falha se o que está lá não é o que a fonte gera
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'rolldown'
import { OFFICIAL_EXTRACTOR_PACKAGES } from './official-extractors.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const check = args.includes('--check')
const out = args.find((a) => !a.startsWith('--'))
if (!out) {
  console.error('uso: node scripts/build-official-extractors.mjs <pasta official do vvpost-plugins> [--check]')
  process.exit(2)
}

const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
const facts = join(root, 'packages', 'core', 'src', 'docs', 'facts')
const work = mkdtempSync(join(tmpdir(), 'vvpost-extractors-'))
let stale = 0
try {
  for (const pkg of OFFICIAL_EXTRACTOR_PACKAGES) {
    const entry = join(work, `${pkg.id}.ts`)
    const imports = pkg.sources.map((s) => `import { ${s.export} } from ${JSON.stringify(join(facts, s.file).replace(/\\/g, '/'))}`).join('\n')
    writeFileSync(
      entry,
      `${imports}
const SOURCES = [${pkg.sources.map((s) => s.export).join(', ')}]
const FILES = ${pkg.match.toString()}
const MAX = 20000
module.exports = {
  extractors: {
    ${JSON.stringify(pkg.extractor)}: {
      extract(ctx) {
        const objects = []
        for (const f of ctx.files) {
          if (!FILES.test(f.path)) continue
          for (const s of SOURCES) {
            if (!s.matches(f.path)) continue
            for (const fact of s.facts(f.path, f.text)) if (objects.length < MAX) objects.push({ kind: fact.kind, name: fact.name, file: fact.file, line: fact.line, ...(fact.detail && { detail: fact.detail }) })
          }
        }
        return { objects }
      }
    }
  }
}
`
    )
    const bundle = await build({ input: entry, platform: 'node', write: false, output: { format: 'cjs', minify: false }, logLevel: 'warn' })
    const code = `// Gerado por scripts/build-official-extractors.mjs do victorverdoodt/vvpost-community (VVPost ${version}) a partir de\n// packages/core/src/docs/facts (${pkg.sources.map((s) => s.file).join(', ')}). Não edite à mão.\n${bundle.output[0].code}`
    const manifest = {
      $schema: 'https://vvpost.dev/schemas/v1/plugin.json',
      id: pkg.id,
      name: pkg.name,
      version: pkg.version,
      description: pkg.description,
      author: 'VVPost',
      homepage: 'https://github.com/victorverdoodt/vvpost-community/blob/main/docs/plugins.md#backend-fact-extractors',
      main: 'index.js',
      apiVersion: 1,
      contributes: {
        extractors: [{ id: pkg.extractor, title: pkg.title, kinds: pkg.kinds, files: pkg.files, detect: { files: pkg.detect } }]
      }
    }
    const catalog = { summary: pkg.description.slice(0, 200), categories: ['documentacao'], license: 'Apache-2.0', homepage: manifest.homepage }
    const files = { 'index.js': code, 'vvpost-plugin.json': `${JSON.stringify(manifest, null, 2)}\n`, 'catalogo.json': `${JSON.stringify(catalog, null, 2)}\n` }
    const dir = join(out, pkg.id)
    for (const [name, text] of Object.entries(files)) {
      const path = join(dir, name)
      // A linha da versão do VVPost não conta na conferência: só o código gerado.
      const body = (t) => t.replace(/\(VVPost [^)]+\)/, '')
      if (check) {
        if (!existsSync(path) || body(readFileSync(path, 'utf8')) !== body(text)) {
          console.error(`desatualizado: ${pkg.id}/${name}`)
          stale++
        }
      } else {
        mkdirSync(dir, { recursive: true })
        writeFileSync(path, text)
        console.log(`gerado: ${pkg.id}/${name}`)
      }
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true })
}
if (stale) process.exit(1)
