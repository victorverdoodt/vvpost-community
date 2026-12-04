import { test } from 'node:test'
import { validatePluginIndex, validatePluginIndexEntry, validatePluginManifest } from '../src/index.ts'
import { assertIssue, assertValid } from './helpers.ts'

const entry = (): any => ({
  $schema: 'https://vvpost.dev/schemas/v1/plugin-index-entry.json',
  id: 'acme-greeter',
  name: 'Acme Greeter',
  summary: 'Saudações pelo protocolo Acme',
  author: { name: 'Acme', github: 'acme' },
  repository: 'https://github.com/acme/vvpost-plugin-greeter',
  license: 'Apache-2.0',
  categories: ['protocolo'],
  publicKey: 'BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc=',
  versions: [
    {
      version: '1.2.0',
      tag: 'v1.2.0',
      commit: '3f1c9a0e5b7d4c2a8e6f1b0d9c7a5e3f2b1d0c9a',
      build: 'npm',
      apiVersion: 1,
      vvpost: '>=0.5.0',
      artifactSha256: 'a'.repeat(64),
      permissions: { network: ['connector'] },
      contributes: { adapters: ['acme'] }
    }
  ]
})

test('aceita uma entrada do índice com versão presa a commit', () => {
  assertValid(validatePluginIndexEntry(entry()))
})

test('o commit precisa ser o SHA completo, não um branch ou tag', () => {
  for (const commit of ['main', 'v1.2.0', '3f1c9a0', 'G'.repeat(40)]) {
    const e = entry()
    e.versions[0].commit = commit
    assertIssue(validatePluginIndexEntry(e), '/versions/0/commit', /padrão|pattern/)
  }
})

test('path do monorepo não sai do repositório', () => {
  for (const path of ['../fora', '/abs', 'a/../../b', '.git']) {
    const e = entry()
    e.versions[0].path = path
    assertIssue(validatePluginIndexEntry(e), '/versions/0/path', /padrão|pattern/)
  }
  const ok = entry()
  ok.versions[0].path = 'plugins/greeter'
  assertValid(validatePluginIndexEntry(ok))
})

test('as permissões seguem as regras do manifesto', () => {
  const e = entry()
  e.versions[0].permissions = { network: ['tem espaço'] }
  assertIssue(validatePluginIndexEntry(e), '/versions/0/permissions/network/0', /padrão|pattern/)
})

test('versão repetida na entrada é recusada', () => {
  const e = entry()
  e.versions.push({ ...e.versions[0] })
  assertIssue(validatePluginIndexEntry(e), '/versions/1/version', /repetida/)
})

test('o repositório precisa ser https ou git@', () => {
  const e = entry()
  e.repository = 'http://github.com/acme/x'
  assertIssue(validatePluginIndexEntry(e), '/repository', /padrão|pattern/)
  e.repository = 'git@github.com:acme/x.git'
  assertValid(validatePluginIndexEntry(e))
})

test('o índice publicado junta as entradas e recusa id repetido', () => {
  const index = { version: 2, name: 'Comunidade', generatedAt: '2026-12-04T12:00:00Z', plugins: [entry()], revoked: [{ id: 'x', version: '*', reason: 'chave vazada' }] }
  assertValid(validatePluginIndex(index))
  index.plugins.push(entry())
  assertIssue(validatePluginIndex(index), '/plugins/1/id', /repetido/)
})

test('o índice confere cada entrada', () => {
  const e = entry()
  e.versions[0].artifactSha256 = 'x'
  assertIssue(validatePluginIndex({ version: 2, name: 'C', generatedAt: 'agora', plugins: [e] }), '/plugins/0/versions/0/artifactSha256', /padrão|pattern/)
})

test('manifesto aceita build e engines.vvpost', () => {
  const m = { id: 'a', name: 'A', version: '1.0.0', main: 'index.js', apiVersion: 1, build: 'npm', engines: { vvpost: '^0.5.0' }, contributes: { nodes: [{ type: 'a.b', title: 'B' }] } }
  assertValid(validatePluginManifest(m))
  assertIssue(validatePluginManifest({ ...m, build: 'make' }), '/build', /deve ser um de/)
  assertIssue(validatePluginManifest({ ...m, engines: { vvpost: 'latest' } }), '/engines/vvpost', /padrão|pattern/)
})
