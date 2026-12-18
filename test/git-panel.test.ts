import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkPanelRepo, nestedRepos, repoChoices } from '../src/main/workspace/git-panel'

// O caso do Victor (job #7): o workspace era E:\Work\Zappts, um Git só com master, e o Trazer levou a branch para o Git
// de E:\Work\Zappts\elfa-medalhao-esmeralda, de onde o job saiu. O painel Git só mostrava o da raiz: a branch não
// aparecia e o botão parecia não fazer nada.

const sh = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' }).trim()

function repo(dir: string, branch = 'master') {
  mkdirSync(dir, { recursive: true })
  sh(dir, 'init', '-q', '-b', branch)
  writeFileSync(join(dir, 'README.md'), 'x')
  sh(dir, 'add', '-A')
  sh(dir, 'commit', '-q', '-m', 'Início')
}

function zappts() {
  const root = mkdtempSync(join(tmpdir(), 'git-panel-'))
  repo(root)
  repo(join(root, 'elfa-medalhao-esmeralda'), 'main')
  sh(join(root, 'elfa-medalhao-esmeralda'), 'branch', 'vvbuilder/job-7')
  repo(join(root, 'clientes', 'loja'), 'main')
  // Dependências e pastas ocultas ficam de fora, e uma pasta sem Git só é atravessada.
  repo(join(root, 'node_modules', 'pacote'))
  repo(join(root, '.cache', 'outro'))
  mkdirSync(join(root, 'docs'))
  return root
}

describe('o painel Git troca para um Git dentro do workspace', () => {
  it('regressão (job #7): acha o Git da pasta do job e o de um projeto, com a branch de cada um', async () => {
    const root = zappts()
    expect(await nestedRepos(root)).toEqual([join(root, 'clientes', 'loja'), join(root, 'elfa-medalhao-esmeralda')])
    const choices = await repoChoices(root)
    expect(choices.map((c) => [c.label.replace(/\(.*\)/, '()'), c.branch])).toEqual([
      ['Workspace ()', 'master'],
      ['clientes/loja', 'main'],
      ['elfa-medalhao-esmeralda', 'main']
    ])
    // O Git da pasta do job tem a branch trazida, que o da raiz não tem.
    expect(sh(join(root, 'elfa-medalhao-esmeralda'), 'branch', '--list', 'vvbuilder/job-7')).toContain('vvbuilder/job-7')
    expect(sh(root, 'branch', '--list', 'vvbuilder/job-7')).toBe('')
  })

  it('só aceita a raiz de um Git dentro do workspace aberto', async () => {
    const root = zappts()
    const job = join(root, 'elfa-medalhao-esmeralda')
    expect(await checkPanelRepo(root, job)).toBe(job)
    await expect(checkPanelRepo(root, 'elfa-medalhao-esmeralda')).rejects.toThrow('não é absoluta')
    await expect(checkPanelRepo(root, mkdtempSync(join(tmpdir(), 'fora-')))).rejects.toThrow('fora do workspace')
    await expect(checkPanelRepo(root, join(root, 'docs'))).rejects.toThrow('dentro do Git de')
    mkdirSync(join(job, 'src'))
    await expect(checkPanelRepo(root, join(job, 'src'))).rejects.toThrow('dentro do Git de')
  })

  it('o painel usa o Git escolhido nas operações dele, e segredos e o Juntar do balão seguem na raiz', async () => {
    const { readFileSync } = await import('node:fs')
    const src = readFileSync(join(__dirname, '../src/main/services.ts'), 'utf8')
    for (const op of ['diffFile', 'commitPaths', 'checkout', 'createBranch', 'sync', 'readConflict', 'resolveConflict', 'finishMerge', 'abortMerge', 'discardPaths'])
      expect(src).toMatch(new RegExp(`inGitPanel\\(\\(ws, dir\\) => ws\\.${op}\\(`))
    expect(src).toContain('inWorkspace((ws, dir) => ws.fastForward(dir, name))')
    expect(src).toContain('inWorkspace((ws, dir, content) => ws.saveSecrets(content, values, dir))')
    // A página também traz para a pasta do job (path), como a resposta nativa: antes ela ignorava path e trazia para a raiz.
    expect(src).toContain("const jobPath = input.op === 'receive' && typeof options['path'] === 'string' ? options['path'] : undefined")
    const painel = readFileSync(join(__dirname, '../src/renderer/src/modules/git/GitModule.tsx'), 'utf8')
    expect(painel).toContain('window.vvpost.gitPanelState()')
    expect(painel).not.toContain('window.vvpost.getWorkspace()')
  })
})
