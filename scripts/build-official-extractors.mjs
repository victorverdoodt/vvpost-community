#!/usr/bin/env node
/**
 * Monta os extratores oficiais por ecossistema (official/<id> do victorverdoodt/vvpost-plugins) a partir das fontes de
 * fatos de packages/extractors (o núcleo não tem extrator): o rolldown junta as fontes num index.js só, que o processo
 * do plugin carrega (extractors[id].extract), e o manifesto declara os arquivos, os tipos e a detecção. Cada arquivo é
 * de um ecossistema só (packages/extractors/src/ecosystems.ts): a união dos oficiais dá os mesmos fatos que todas as
 * fontes juntas (test/official-extractors.test.ts).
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
const extractors = join(root, 'packages', 'extractors', 'src').replace(/\\/g, '/')
const work = mkdtempSync(join(tmpdir(), 'vvpost-extractors-'))
let stale = 0
try {
  for (const pkg of OFFICIAL_EXTRACTOR_PACKAGES) {
    const entry = join(work, `${pkg.id}.ts`)
    writeFileSync(
      entry,
      `import { EXTRACTOR_SOURCES } from ${JSON.stringify(`${extractors}/index.ts`)}
import { ecosystemOf } from ${JSON.stringify(`${extractors}/ecosystems.ts`)}
const ECOSYSTEM = ${JSON.stringify(pkg.extractor)}
const MAX = 20000
module.exports = {
  extractors: {
    [ECOSYSTEM]: {
      // ctx.config.kinds: os tipos sob demanda que a leitura pede (route-access, message-schema), com ctx.config.access
      // (os marcadores do projeto) e ctx.config.messages; sem kinds, as fontes de sempre.
      extract(ctx) {
        const config = ctx.config || {}
        const kinds = Array.isArray(config.kinds) && config.kinds.length ? config.kinds : undefined
        const sources = EXTRACTOR_SOURCES.filter((s) => (kinds ? s.kinds.some((k) => kinds.includes(k)) : !s.onDemand))
        const objects = []
        for (const f of ctx.files) {
          if (ecosystemOf(f.path) !== ECOSYSTEM || !f.text || f.text.includes('\\0')) continue
          for (const s of sources) {
            if (!s.matches(f.path)) continue
            for (const fact of s.facts(f.path, f.text, config)) {
              if (objects.length >= MAX) break
              objects.push({ kind: fact.kind, name: fact.name, file: fact.file, line: fact.line, ...(fact.detail && { detail: fact.detail }), ...(fact.attributes && { attributes: fact.attributes }), ...(fact.links && { links: fact.links }) })
            }
          }
        }
        return { objects }
      }
    }
  }
}
`
    )
    // O bundler comenta o caminho da entrada, que fica numa pasta temporária: sem ela, o --check compara o mesmo texto.
    const bundle = await build({ input: entry, platform: 'node', write: false, output: { format: 'cjs', minify: false }, logLevel: 'warn' })
    const code = `// Gerado por scripts/build-official-extractors.mjs do victorverdoodt/vvpost-community (VVPost ${version}) a partir de\n// packages/extractors (os arquivos de ${pkg.extractor}). Não edite à mão.\n${bundle.output[0].code.replace(/^\/\/ .*vvpost-extractors-[^/\n]+\/(vvpost-extractor-[\w-]+\.ts)$/m, '// $1')}`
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
      ...(pkg.vvpost && { engines: { vvpost: pkg.vvpost } }),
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
