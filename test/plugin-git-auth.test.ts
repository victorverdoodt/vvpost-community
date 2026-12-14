import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadIndex } from '@vvpost/core/plugins/catalog'
import { pluginGitEnv, setPluginGitAuth } from '@vvpost/core/plugins/git-auth'
import { fetchPluginSource } from '@vvpost/core/plugins/source-build'
import { gitAuthEnv, setGitHubAuth } from '../src/main/workspace/git'

// O índice privado e o plugin dele num repositório que só a "conta" alcança: a URL https não existe e só a
// configuração que o provedor passa ao Git (url.<repo local>.insteadOf) a leva ao repositório. Sem o provedor, falha.

let tmp: string

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim()

function repo(name: string, files: Record<string, string>): { url: string; commit: string } {
  const dir = join(tmp, name)
  mkdirSync(dir, { recursive: true })
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'uploadpack.allowAnySHA1InWant', 'true')
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    writeFileSync(join(dir, file), text)
  }
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'commit')
  return { url: pathToFileURL(dir).href, commit: git(dir, 'rev-parse', 'HEAD') }
}

/** As GIT_CONFIG_* que levam a URL pública ao repositório local, como a conta leva o cabeçalho ao GitHub. */
const rewrite = (local: string, remote: string): Record<string, string> => ({
  GIT_CONFIG_COUNT: '1',
  GIT_CONFIG_KEY_0: `url.${local}.insteadOf`,
  GIT_CONFIG_VALUE_0: remote
})

const PRIVATE = 'https://privado.vvpost.test/indice'

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'vvpost-git-auth-'))
})

afterEach(() => {
  setPluginGitAuth(null)
  setGitHubAuth(null)
  rmSync(tmp, { recursive: true, force: true })
})

describe('autenticação do Git dos plugins', () => {
  it('o índice de uma fonte Git privada é clonado com as variáveis do provedor, e sem elas falha', async () => {
    const entry = {
      id: 'kit-privado',
      name: 'Kit privado',
      summary: 'Um kit.',
      author: { name: 'Pessoa', github: 'pessoa' },
      repository: PRIVATE,
      license: 'UNLICENSED',
      versions: [{ version: '1.0.0', commit: 'a'.repeat(40), path: 'kit', build: 'none', apiVersion: 1, artifactSha256: 'b'.repeat(64) }]
    }
    const index = repo('indice', { 'plugins/kit-privado.json': JSON.stringify(entry), 'revoked.json': '{ "revoked": [] }' })

    await expect(loadIndex(PRIVATE, { allowLocal: true })).rejects.toThrow()

    setPluginGitAuth(() => rewrite(index.url, PRIVATE))
    const loaded = await loadIndex(PRIVATE, { allowLocal: true })
    try {
      expect(loaded.index.plugins.map((p) => p.id)).toEqual(['kit-privado'])
    } finally {
      await loaded.dispose()
    }
  })

  it('o commit do plugin num repositório privado também vem com as variáveis do provedor', async () => {
    const plugin = repo('plugin', { 'kit/vvpost-plugin.json': '{}', 'kit/index.js': 'module.exports = {}\n', 'outro/x.txt': 'x' })
    const ref = { repository: PRIVATE, commit: plugin.commit, path: 'kit' }

    await expect(fetchPluginSource(ref, join(tmp, 'sem'), { allowLocal: true })).rejects.toThrow()

    setPluginGitAuth(async () => rewrite(plugin.url, PRIVATE))
    const dir = await fetchPluginSource(ref, join(tmp, 'com'), { allowLocal: true })
    expect(dir).toBe(join(tmp, 'com', 'kit'))
  })

  it('a conta do GitHub entrada no VVPost liga o mesmo cabeçalho no Git dos plugins, e sair desliga', async () => {
    setGitHubAuth({ token: 'tkn', web: 'https://github.com' })
    const env = await pluginGitEnv()
    expect(env).toEqual(gitAuthEnv())
    expect(Object.values(env)).toContain('http.https://github.com/.extraheader')

    setGitHubAuth(null)
    expect(await pluginGitEnv()).toEqual({})
  })

  it('provedor que falha não derruba o Git: valem as credenciais da máquina', async () => {
    setPluginGitAuth(() => {
      throw new Error('cofre fechado')
    })
    expect(await pluginGitEnv()).toEqual({})
  })
})
