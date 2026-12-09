import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import type { Io } from './index'
import { t } from '../i18n'

/**
 * `vvpost plugin new <pasta> [--id] [--name] [--author] [--github] [--license]`: o template de plugin do catálogo. Gera
 * um plugin de um nó (sem dependências, receita `none`) com manifesto, código tipado por JSDoc, testes do `node --test`,
 * README e o CI que monta como o índice monta e carrega como o app carrega. Sai pronto para o `vvpost plugin submit`:
 * o CI do índice aceita sem ajuste.
 */

export interface NewValues {
  json?: string
  id?: string
  name?: string
  author?: string
  github?: string
  license?: string
}

const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/

const json = (data: unknown): string => `${JSON.stringify(data, null, 2)}\n`

/** O id a partir do nome da pasta: minúsculas, hífens, sem o prefixo reservado vvpost-. */
export function idFromFolder(folder: string): string {
  return basename(folder)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/^vvpost-/, '')
    .slice(0, 64)
}

const title = (id: string): string =>
  id
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')

function files(o: { id: string; name: string; author: string; github?: string; license: string; vvpost: string }): Record<string, string> {
  const node = `${o.id}.greet`
  const manifest = {
    $schema: 'https://vvpost.dev/schemas/v1/plugin.json',
    id: o.id,
    name: o.name,
    version: '0.1.0',
    description: `Nó de exemplo do ${o.name}: cumprimenta pelo nome.`, // i18n-ignore: conteúdo do plugin gerado
    author: o.author,
    ...(o.github && { homepage: `https://github.com/${o.github}/${o.id}` }),
    main: 'index.js',
    apiVersion: 1,
    engines: { vvpost: `>=${o.vvpost}` },
    contributes: {
      nodes: [
        {
          type: node,
          title: 'Cumprimentar', // i18n-ignore
          description: 'Devolve uma saudação com o nome informado.', // i18n-ignore
          fields: [{ key: 'name', label: 'Nome', type: 'text', required: true, default: 'mundo' }] // i18n-ignore
        }
      ]
    }
  }
  // i18n-ignore-next-line: conteúdo dos arquivos do plugin gerado.
  const index = `// @ts-check
// O main do plugin: cada nó do manifesto (contributes.nodes) é uma chave de nodes, com run(ctx).
// Os tipos do ctx estão no @vvpost/plugin-sdk (docs/plugins.md no vvpost-community).

module.exports = {
  nodes: {
    '${node}': {
      /** @param {{ config: { name?: string } }} ctx */
      run(ctx) {
        const name = String(ctx.config.name ?? '').trim() || 'mundo'
        return { greeting: \`Olá, \${name}!\` }
      }
    }
  }
}
`
  // i18n-ignore-next-line: conteúdo dos arquivos do plugin gerado.
  const test = `const assert = require('node:assert/strict')
const { test } = require('node:test')
const plugin = require('../index.js')
const manifest = require('../vvpost-plugin.json')

test('o nó cumprimenta pelo nome', () => {
  assert.deepEqual(plugin.nodes['${node}'].run({ config: { name: 'Ana' } }), { greeting: 'Olá, Ana!' })
  assert.deepEqual(plugin.nodes['${node}'].run({ config: {} }), { greeting: 'Olá, mundo!' })
})

test('cada nó do manifesto está exportado', () => {
  for (const n of manifest.contributes.nodes) assert.equal(typeof plugin.nodes[n.type]?.run, 'function', n.type)
})
`
  // i18n-ignore-next-line: conteúdo dos arquivos do plugin gerado.
  const ci = `name: CI

# Cada push e PR: os testes, a montagem como o índice do VVPost monta (vvpost plugin build) e o carregamento como o
# app carrega (vvpost plugin index compat num índice de um plugin só, este).
on:
  push:
  pull_request:

permissions:
  contents: read

jobs:
  ci:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - name: Testes
        run: npm test
      - name: CLI do VVPost
        run: |
          git clone --depth 1 https://github.com/victorverdoodt/vvpost-community "$RUNNER_TEMP/vvpost"
          cd "$RUNNER_TEMP/vvpost"
          npm ci --ignore-scripts --no-audit --no-fund
          npm run build
      - name: Montar e carregar
        run: |
          CLI="$RUNNER_TEMP/vvpost/out/main/cli.js"
          node "$CLI" plugin build . --out "$RUNNER_TEMP/build" --json - > "$RUNNER_TEMP/build.json"
          INDEX="$RUNNER_TEMP/indice"
          mkdir -p "$INDEX/plugins"
          node -e '
            const fs = require("fs")
            const b = JSON.parse(fs.readFileSync(process.argv[1], "utf8"))
            const m = require(process.cwd() + "/vvpost-plugin.json")
            const v = { ...b.version, commit: process.env.GITHUB_SHA }
            const entry = { id: m.id, name: m.name, summary: m.description, author: { name: m.author }, repository: process.env.GITHUB_SERVER_URL + "/" + process.env.GITHUB_REPOSITORY, license: require(process.cwd() + "/package.json").license, categories: ["outro"], versions: [v] }
            fs.writeFileSync(process.argv[2] + "/plugins/" + m.id + ".json", JSON.stringify(entry, null, 2))
          ' "$RUNNER_TEMP/build.json" "$INDEX"
          node "$CLI" plugin index compat "$INDEX" --channel next
`
  // i18n-ignore-next-line: conteúdo dos arquivos do plugin gerado.
  const readme = `# ${o.name}

Plugin do [VVPost](https://github.com/victorverdoodt/vvpost-community) gerado por \`vvpost plugin new\`: um nó de exemplo
(\`${node}\`) que cumprimenta pelo nome. Troque pelo que o seu plugin faz; o guia completo (manifesto, \`ctx\`, adapters,
páginas, permissões de rede e o modelo de confiança) está em
[docs/plugins.md](https://github.com/victorverdoodt/vvpost-community/blob/main/docs/plugins.pt-BR.md).

## Desenvolver

\`\`\`sh
npm test                 # node --test (test/*.test.js)
vvpost plugin build .    # monta como o índice monta e mostra o artifactSha256
\`\`\`

Para testar no app: **Extensões e Plugins > Instalar plugin de uma pasta…** e escolha esta pasta.

O plugin roda num processo isolado, só com a rede que o manifesto declara em \`permissions.network\` (este não declara
nenhuma). Dependências do npm entram com \`package-lock.json\` (receita \`npm\`), sem scripts de instalação.

## Publicar no catálogo

1. \`vvpost plugin keygen --out ~/.vvpost/${o.id}.key\` uma vez (guarde a chave fora do repositório).
2. Faça o commit e rode \`vvpost plugin submit . --key ~/.vvpost/${o.id}.key\`: ele monta do commit, assina e abre o pull
   request no [vvpost-plugins](https://github.com/victorverdoodt/vvpost-plugins) pelo \`gh\`.
3. Versão nova: suba \`version\` no \`vvpost-plugin.json\`, commit e \`submit\` de novo. Uma versão publicada não muda.

O CI (\`.github/workflows/ci.yml\`) roda os testes, monta como o índice e carrega como o app a cada push.
`
  return {
    'vvpost-plugin.json': json(manifest),
    'index.js': index,
    'test/index.test.js': test,
    'package.json': json({ name: o.id, version: '0.1.0', private: true, license: o.license, scripts: { test: 'node --test' } }),
    'README.md': readme,
    '.github/workflows/ci.yml': ci,
    '.gitignore': 'node_modules/\nvvpost-build/\n*.key\n'
  }
}

export async function pluginNew(io: Io, target: string | undefined, values: NewValues): Promise<number> {
  if (!target) throw new Error(`new: ${t('informe a pasta do plugin novo')}`)
  const dir = resolve(io.cwd, target)
  const existing = (await readdir(dir).catch(() => [] as string[])).filter((f) => f !== '.git')
  if (existing.length) throw new Error(t('a pasta {dir} não está vazia: o plugin nasce numa pasta nova (ou só com o .git)', { dir }))
  const id = values.id ?? idFromFolder(dir)
  if (!ID.test(id) || id.length > 64) throw new Error(t('id inválido: {id} (minúsculas, números e hífens)', { id }))
  if (id.startsWith('vvpost-')) throw new Error(t('o prefixo vvpost- é reservado aos plugins oficiais'))
  const { VVPOST_VERSION } = await import('../version')
  const generated = files({
    id,
    name: values.name?.trim() || title(id),
    author: values.author?.trim() || values.github || t('Autor'),
    ...(values.github && { github: values.github }),
    license: values.license ?? 'MIT',
    vvpost: VVPOST_VERSION.replace(/-.*$/, '')
  })
  for (const [file, text] of Object.entries(generated)) {
    await mkdir(join(dir, file, '..'), { recursive: true })
    await writeFile(join(dir, file), text)
  }
  if (values.json === '-') io.stdout(json({ id, dir, files: Object.keys(generated) }))
  else {
    io.stdout(`${t('Plugin {id} criado em {dir}:', { id, dir })}\n${Object.keys(generated).map((f) => `  ${f}`).join('\n')}\n`)
    io.stdout(`\n${t('Próximos passos: npm test, git init e o commit, e vvpost plugin submit . --key <arquivo.key> para o catálogo.')}\n`)
  }
  return 0
}
