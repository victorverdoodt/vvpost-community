#!/usr/bin/env node
// A versão do VVPost mora no package.json da raiz; este script leva a mesma versão para todo lugar
// que a cita: o package-lock, o pacote npm do CLI (packages/cli), o aviso de beta dos READMEs e o
// site (versão no JSON-LD e links de download). O app (Sobre), o `vvpost --version` e o servidor
// MCP leem do package.json no build, então não entram aqui.
//
// Uso:
//   npm run version:set 0.4.0-beta     grava a versão nova em todos os arquivos
//   npm run version:check [0.4.0-beta] falha se algum arquivo cita outra versão (o CI e a release usam)
//
// Lançar uma versão: version:set num PR e merge. O merge na main cria a tag vX.Y.Z e dispara a
// release sozinho (.github/workflows/release-tag.yml). Uma tag empurrada à mão continua valendo:
// a release confere que ela bate com o package.json e para antes dos instaladores se não bater.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z]+(?:\.[0-9A-Za-z]+)*)?$/

/** Arquivos que citam a versão e como trocá-la em cada um. */
const TARGETS = [
  { file: 'package.json', json: (data, v) => ({ ...data, version: v }) },
  {
    file: 'package-lock.json',
    json: (data, v) => ({ ...data, version: v, packages: { ...data.packages, '': { ...data.packages[''], version: v } } })
  },
  { file: 'packages/cli/package.json', json: (data, v) => ({ ...data, version: v }) },
  // O README sai da página do projeto (vvpost/docs/repo, pelo vvpost docs files do CI): as duas citam a versão.
  ...['README.md', 'vvpost/docs/repo/README.md'].map((file) => ({ file, text: [[/\(`v[^`]+`, still a beta\)/g, (v) => `(\`v${v}\`, still a beta)`]] })),
  ...['README.pt-BR.md', 'vvpost/docs/repo/README.pt-BR.md'].map((file) => ({ file, text: [[/\(`v[^`]+`, ainda beta\)/g, (v) => `(\`v${v}\`, ainda beta)`]] })),
  ...['site/index.html', 'site/pt-BR/index.html'].map((file) => ({
    file,
    text: [
      [/"softwareVersion":"[^"]+"/g, (v) => `"softwareVersion":"${v}"`],
      [/releases\/download\/v[^/"]+\/VVPost-[^"]+?-(win|linux|mac)/g, (v, os) => `releases/download/v${v}/VVPost-${v}-${os}`],
      [/<code>v\d+\.\d+\.\d+[^<]*<\/code>/g, (v) => `<code>v${v}</code>`]
    ]
  }))
]

/**
 * Aplica a versão aos arquivos de `root`. Com `write: false` só calcula: devolve os arquivos que
 * mudariam (vazio = tudo em dia). Um padrão que não acha nada é erro, para o script não ficar
 * cego quando alguém reescrever o README ou o site.
 */
export function syncVersion(root, version, { write = false } = {}) {
  if (!VERSION.test(version)) throw new Error(`versão inválida: ${version} (esperado X.Y.Z ou X.Y.Z-sufixo, sem o "v")`)
  const changed = []
  for (const target of TARGETS) {
    const path = join(root, target.file)
    const before = readFileSync(path, 'utf8')
    let after
    if (target.json) {
      after = JSON.stringify(target.json(JSON.parse(before), version), null, 2) + '\n'
    } else {
      after = before
      for (const [pattern, replace] of target.text) {
        if (!pattern.test(after)) throw new Error(`${target.file}: não achei onde a versão é citada (${pattern})`)
        pattern.lastIndex = 0
        after = after.replace(pattern, (_m, ...groups) => replace(version, ...groups.slice(0, -2)))
      }
    }
    if (after !== before) {
      changed.push(target.file)
      if (write) writeFileSync(path, after)
    }
  }
  return changed
}

export function packageVersion(root) {
  return JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]
if (isMain) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..')
  const args = process.argv.slice(2)
  const check = args.includes('--check')
  const version = (args.find((a) => !a.startsWith('--')) ?? (check ? packageVersion(root) : undefined))?.replace(/^v/, '')
  if (!version) {
    console.error('Uso: node scripts/set-version.mjs <versão> | --check [versão]')
    process.exit(2)
  }
  try {
    const changed = syncVersion(root, version, { write: !check })
    if (check && changed.length) {
      console.error(`A versão ${version} não está em: ${changed.join(', ')}.\nRode npm run version:set ${version} e comite (o merge na main cria a tag).`)
      process.exit(1)
    }
    console.log(check ? `Versão ${version} em dia em todos os arquivos.` : changed.length ? `Versão ${version} gravada em: ${changed.join(', ')}.` : `Tudo já estava em ${version}.`)
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  }
}
