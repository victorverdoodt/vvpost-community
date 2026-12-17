import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { repoDirective } from '@vvpost/core/plugins/pages'
import { originGitDir, remoteKey, sameDir } from '../src/main/workspace/origin-repo'

/** O job sempre no repositório dele (contrato do relay, seção 5): receive e review com path e remote. */

const dirs: string[] = []
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'vvpost-origin-'))
  dirs.push(d)
  return d
}
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' })

describe('repositório de origem do job', () => {
  it('receive e review aceitam path e remote como vieram (sem cortar nem juntar espaços)', () => {
    const path = '/home/ana/repos/meu  app'
    expect(repoDirective({ receive: { url: '/r', branch: 'vvbuilder/job-7', project: 'p', path, remote: 'git@github.com:ana/app.git', extra: 1 } })).toEqual({
      receive: { url: '/r', branch: 'vvbuilder/job-7', project: 'p', path, remote: 'git@github.com:ana/app.git' }
    })
    expect(repoDirective({ review: { url: '/p', path: 'C:\\repos\\app', remote: 'https://github.com/ana/app' } })).toEqual({ review: { url: '/p', path: 'C:\\repos\\app', remote: 'https://github.com/ana/app' } })
    // Longo demais ou com caractere de controle: fica de fora (nunca um caminho cortado no meio).
    expect(repoDirective({ receive: { url: '/r', branch: 'b', path: `/${'x'.repeat(1200)}` } })).toEqual({ receive: { url: '/r', branch: 'b' } })
    expect(repoDirective({ receive: { url: '/r', branch: 'b', path: '/a\nb' } })).toEqual({ receive: { url: '/r', branch: 'b' } })
  })

  it('a chave do remoto: https, ssh e scp do mesmo repositório batem; .git, usuário, porta e maiúsculas não importam', () => {
    const k = 'github.com/ana/app'
    expect(remoteKey('https://github.com/ana/app.git')).toBe(k)
    expect(remoteKey('https://token@github.com/Ana/App/')).toBe(k)
    expect(remoteKey('git@github.com:ana/app.git')).toBe(k)
    expect(remoteKey('ssh://git@github.com:22/ana/app')).toBe(k)
    expect(remoteKey('git://github.com/ana/app.git')).toBe(k)
    expect(remoteKey('https://gitlab.com/ana/app.git')).not.toBe(k)
    expect(remoteKey('https://github.com/ana/outro.git')).not.toBe(k)
    expect(remoteKey('')).toBeNull()
  })

  it('abre o Git da pasta do job; recusa pasta que não existe, que não é Git, caminho relativo e remoto diferente', async () => {
    const root = tmp()
    const repo = join(root, 'app')
    mkdirSync(repo)
    git(repo, 'init', '-q')
    git(repo, 'remote', 'add', 'origin', 'git@github.com:ana/app.git')
    git(repo, 'remote', 'add', 'fork', 'https://github.com/bia/app')
    expect(await originGitDir(repo, undefined)).toBe(repo)
    expect(await originGitDir(repo, 'https://github.com/ana/app')).toBe(repo)
    expect(await originGitDir(repo, 'git@github.com:bia/app.git')).toBe(repo)
    await expect(originGitDir(repo, 'https://github.com/carla/app.git')).rejects.toThrow(/não tem o remoto do job.*Nada foi trazido/)
    await expect(originGitDir(join(root, 'nao-existe'), undefined)).rejects.toThrow(/não existe nesta máquina/)
    const plain = join(root, 'sem-git')
    mkdirSync(plain)
    await expect(originGitDir(plain, undefined, { root: async () => Promise.reject(new Error('fatal')) })).rejects.toThrow(/não é um repositório Git/)
    await expect(originGitDir('relativo/app', undefined)).rejects.toThrow(/não é absoluto/)
  })

  it('o erro mostra os remotos sem credencial', async () => {
    const err = await originGitDir('/repo', 'https://user:segredo@github.com/x/y', {
      isDir: async () => true,
      root: async () => '/repo',
      remotes: async () => ['https://user:outro@github.com/ana/app.git']
    }).catch((e: Error) => e.message)
    expect(err).toContain('github.com/x/y')
    expect(err).toContain('github.com/ana/app.git')
    expect(err).not.toContain('segredo')
    expect(err).not.toContain('outro')
  })

  it('sameDir compara a pasta resolvida', () => {
    expect(sameDir('/a/b/', '/a/b', 'linux')).toBe(true)
    expect(sameDir('/a/B', '/a/b', 'linux')).toBe(false)
    expect(sameDir('/a/B', '/a/b', 'darwin')).toBe(true)
  })
})
