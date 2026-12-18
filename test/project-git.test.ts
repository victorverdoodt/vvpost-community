import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { validateProject } from '@vvpost/schemas'
import { projectGitFolder, projectLayout } from '@vvpost/core/projects'
import { repoDirective } from '@vvpost/core/plugins/pages'
import { cloneIntoProject, initProjectGit, linkProject, normalizePasta, projectGitDir, workspaceGit } from '../src/main/workspace/project-git'
import { newProject, runProjectGit, setupWorkspace } from '../src/main/workspace/project-git-op'
import { githubProvider, type Fetch, type GitProvider } from '../src/main/workspace/git-connector'

// O Git de cada projeto do workspace (docs/git-workspace.md, Git de cada projeto) e o conector Git, contra o git de verdade.

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})
const tmp = (prefix = 'vvpost-pgit-') => {
  const d = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(d)
  return d
}
const sh = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' }).trim()
const project = (root: string, folder: string, extra: Record<string, unknown> = {}) => {
  mkdirSync(join(root, folder), { recursive: true })
  writeFileSync(join(root, folder, 'vvpost.project.json'), JSON.stringify({ id: folder, name: folder.toUpperCase(), ...extra }))
}
const projectJson = (root: string, folder: string) => JSON.parse(readFileSync(join(root, folder, 'vvpost.project.json'), 'utf8')) as Record<string, unknown>

/** Um repositório "remoto" local (bare) com um commit na main, para clonar sem rede. */
function bareRemote(): string {
  const work = tmp('vvpost-pgit-src-')
  sh(work, 'init', '-q', '-b', 'main')
  writeFileSync(join(work, 'README.md'), '# Loja\n')
  sh(work, 'add', '-A')
  sh(work, 'commit', '-q', '-m', 'inicio')
  const bare = tmp('vvpost-pgit-bare-')
  rmSync(bare, { recursive: true, force: true })
  execFileSync('git', ['clone', '-q', '--bare', work, bare])
  return bare
}

/** Um provedor de mentira: o clone é de um repositório local; o create só registra. */
function fakeProvider(url: string, created: string[] = []): GitProvider {
  return {
    id: 'github',
    whoami: async () => ({ login: 'eu', orgs: [] }),
    list: async () => [{ fullName: 'acme/loja', private: true, description: null, defaultBranch: 'main', cloneUrl: url, htmlUrl: '', updatedAt: null }],
    create: async ({ name }) => {
      created.push(name)
      return { fullName: `acme/${name}`, private: true, description: null, defaultBranch: null, cloneUrl: url, htmlUrl: '', updatedAt: null }
    },
    cloneUrl: () => url
  }
}

describe('campo git do vvpost.project.json', () => {
  it('aceita pasta, conector e repo, e recusa pasta fora do projeto', () => {
    expect(validateProject({ id: 'loja', name: 'Loja', git: { pasta: '.' } }).ok).toBe(true)
    expect(validateProject({ id: 'loja', name: 'Loja', git: { pasta: 'codigo/api' } }).ok).toBe(true)
    expect(validateProject({ id: 'loja', name: 'Loja', git: { pasta: 'codigo', conector: 'github', repo: 'acme/loja' } }).ok).toBe(true)
    expect(validateProject({ id: 'loja', name: 'Loja', git: { pasta: '../fora' } }).ok).toBe(false)
    expect(validateProject({ id: 'loja', name: 'Loja', git: { pasta: 'a/../../fora' } }).ok).toBe(false)
    expect(validateProject({ id: 'loja', name: 'Loja', git: { conector: 'github' } }).ok).toBe(false)
    expect(validateProject({ id: 'loja', name: 'Loja', git: { pasta: '.', repo: 'sem-dono' } }).ok).toBe(false)
  })

  it('o layout traz o git e a pasta do Git próprio', () => {
    const root = tmp()
    project(root, 'loja', { git: { pasta: 'codigo' } })
    project(root, 'estoque')
    const layout = projectLayout(root)
    const loja = layout.projects.find((p) => p.id === 'loja')!
    expect(loja.git).toEqual({ pasta: 'codigo' })
    expect(projectGitFolder(root, loja)).toBe(join(root, 'loja', 'codigo'))
    expect(projectGitFolder(root, layout.projects.find((p) => p.id === 'estoque')!)).toBeUndefined()
    expect(projectGitDir(root, 'estoque')).toBe(root)
    expect(projectGitDir(root, 'loja')).toBe(join(root, 'loja', 'codigo'))
  })

  it('normalizePasta não deixa sair da pasta do projeto', () => {
    expect(normalizePasta(undefined)).toBe('.')
    expect(normalizePasta('./codigo/')).toBe('codigo')
    expect(() => normalizePasta('../x')).toThrow()
    expect(() => normalizePasta('/abs')).toThrow()
  })
})

describe('Git de cada projeto', () => {
  it('sem Git: o status sugere iniciar; init na raiz faz o commit inicial', async () => {
    const root = tmp()
    project(root, 'loja')
    let view = await workspaceGit(root)
    expect(view.shared.state.repo).toBe(false)
    expect(view.shared.next).toEqual(['init', 'connector', 'create'])
    expect(view.projects[0]).toMatchObject({ id: 'loja', mode: 'raiz' })
    const r = await initProjectGit(root)
    expect(r).toMatchObject({ project: '/', existed: false })
    expect(r.head).toMatch(/^[0-9a-f]{40}$/)
    expect(sh(root, 'ls-files')).toContain('loja/vvpost.project.json')
    view = await workspaceGit(root)
    expect(view.shared.state.repo).toBe(true)
    expect(view.projects[0]!.state.repo).toBe(true)
    // A raiz de novo: já é repositório, nada muda.
    expect(await initProjectGit(root)).toMatchObject({ existed: true })
  })

  it('commit: tudo o que mudou no Git do projeto entra num commit; sem mudança, nada; sem Git, o erro diz o init', async () => {
    const root = tmp()
    project(root, 'loja')
    await expect(runProjectGit(root, { op: 'commit', project: 'loja', message: 'Contrato' })).rejects.toThrow('project_git')
    await initProjectGit(root)
    writeFileSync(join(root, 'loja', 'contrato.obk'), 'api')
    const r = await runProjectGit(root, { op: 'commit', project: 'loja', message: 'Contrato da API de reservas' })
    expect(r).toMatchObject({ project: 'loja', committed: true, files: 1 })
    expect(sh(root, 'log', '-1', '--format=%s')).toBe('Contrato da API de reservas')
    expect(await runProjectGit(root, { op: 'commit', project: 'loja', message: 'De novo' })).toMatchObject({ committed: false, files: 0 })
    await expect(runProjectGit(root, { op: 'commit', message: ' ' })).rejects.toThrow('mensagem')
  })

  it('merge: a entrega em vvbuilder/principal entra na branch atual; de novo, nada; com mudança local por cima, junta e deixa o conflito no painel sem perder nada', async () => {
    const root = tmp()
    project(root, 'loja')
    await expect(runProjectGit(root, { op: 'merge', project: 'loja', branch: 'vvbuilder/principal' })).rejects.toThrow('project_git')
    await initProjectGit(root)
    const main = sh(root, 'rev-parse', '--abbrev-ref', 'HEAD')
    await expect(runProjectGit(root, { op: 'merge', branch: 'vvbuilder/principal' })).rejects.toThrow('vvbuilder/principal')
    await expect(runProjectGit(root, { op: 'merge', branch: ' ' })).rejects.toThrow('branch')
    sh(root, 'checkout', '-q', '-b', 'vvbuilder/principal')
    writeFileSync(join(root, 'loja', 'api.ts'), 'entrega')
    sh(root, 'add', '-A')
    sh(root, 'commit', '-q', '-m', 'Entrega')
    sh(root, 'checkout', '-q', main)
    const r = await runProjectGit(root, { op: 'merge', project: 'loja', branch: 'vvbuilder/principal' })
    expect(r).toMatchObject({ project: 'loja', branch: 'vvbuilder/principal', into: main, merged: true })
    expect(readFileSync(join(root, 'loja', 'api.ts'), 'utf8')).toBe('entrega')
    expect(await runProjectGit(root, { op: 'merge', project: 'loja', branch: 'vvbuilder/principal' })).toMatchObject({ merged: false })
    // A entrega seguinte mexe num arquivo que a pasta mudou sem commit: a entrega entra, a mudança local volta por cima
    // com as marcas de conflito para o painel Git, e uma cópia dela fica no stash: nada se perde.
    sh(root, 'checkout', '-q', 'vvbuilder/principal')
    writeFileSync(join(root, 'loja', 'api.ts'), 'entrega 2')
    sh(root, 'commit', '-q', '-am', 'Entrega 2')
    const entrega2 = sh(root, 'rev-parse', 'HEAD')
    sh(root, 'checkout', '-q', main)
    writeFileSync(join(root, 'loja', 'api.ts'), 'local')
    await expect(runProjectGit(root, { op: 'merge', project: 'loja', branch: 'vvbuilder/principal' })).rejects.toThrow('painel Git')
    expect(sh(root, 'rev-parse', 'HEAD')).toBe(entrega2)
    const api = readFileSync(join(root, 'loja', 'api.ts'), 'utf8')
    expect(api).toContain('entrega 2')
    expect(api).toContain('local')
    expect(sh(root, 'stash', 'list')).toContain('autostash')
  })

  it('o status diz o projeto aberto e a principal de cada Git, para o plugin escolher o destino', async () => {
    const bare = bareRemote()
    const root = tmp()
    project(root, 'loja')
    project(root, 'site')
    await initProjectGit(root)
    await cloneIntoProject(root, 'site', 'acme/site', bare, { pasta: '.' })
    sh(join(root, 'site'), 'checkout', '-q', '-b', 'feature')
    sh(join(root, 'site'), 'remote', 'set-head', 'origin', 'main')
    const raiz = await workspaceGit(root)
    expect(raiz.open).toBe('/')
    expect(raiz.shared.state.defaultBranch).toBe(raiz.shared.state.branch)
    // Num projeto: open é o dele; a principal do Git próprio vem do origin, mesmo com outra branch aberta.
    const doSite = await workspaceGit(join(root, 'site'))
    expect(doSite.open).toBe('site')
    expect(doSite.projects.find((p) => p.id === 'site')!.state).toMatchObject({ branch: 'feature', defaultBranch: 'main' })
    expect((await workspaceGit(join(root, 'loja'))).open).toBe('loja')
  })

  it('init num projeto: Git próprio na pasta, campo git gravado e a pasta fora do Git da raiz', async () => {
    const root = tmp()
    project(root, 'loja')
    project(root, 'estoque')
    await initProjectGit(root)
    writeFileSync(join(root, 'loja', 'app.js'), 'console.log(1)\n')
    const r = await initProjectGit(root, 'loja', { pasta: 'codigo' })
    expect(r).toMatchObject({ project: 'loja', existed: false, git: { pasta: 'codigo' } })
    expect(existsSync(join(root, 'loja', 'codigo', '.git'))).toBe(true)
    expect(projectJson(root, 'loja')['git']).toEqual({ pasta: 'codigo' })
    expect(readFileSync(join(root, '.gitignore'), 'utf8')).toContain('/loja/codigo/')
    const view = await workspaceGit(root)
    const loja = view.projects.find((p) => p.id === 'loja')!
    expect(loja).toMatchObject({ mode: 'proprio', state: { repo: true, remote: null } })
    expect(loja.next).toEqual(['create', 'link'])
    // Pasta "." no outro: o projeto inteiro sai do Git da raiz.
    await initProjectGit(root, 'estoque')
    expect(readFileSync(join(root, '.gitignore'), 'utf8')).toContain('/estoque/')
    expect(sh(join(root, 'estoque'), 'ls-files')).toContain('vvpost.project.json')
  })

  it('clone do conector: subpasta com o nome do repositório, ou por cima da pasta do projeto', async () => {
    const bare = bareRemote()
    const root = tmp()
    project(root, 'loja')
    project(root, 'site')
    const a = await cloneIntoProject(root, 'loja', 'acme/loja', bare)
    expect(a).toMatchObject({ project: 'loja', git: { pasta: 'loja', conector: 'github', repo: 'acme/loja' }, branch: 'main' })
    expect(readFileSync(join(root, 'loja', 'loja', 'README.md'), 'utf8')).toContain('Loja')
    // Pasta "." com o vvpost.project.json lá: init + origin + checkout, sem apagar nada.
    const b = await cloneIntoProject(root, 'site', 'acme/loja', bare, { pasta: '.' })
    expect(b.branch).toBe('main')
    expect(existsSync(join(root, 'site', 'README.md'))).toBe(true)
    expect(existsSync(join(root, 'site', 'vvpost.project.json'))).toBe(true)
    const view = await workspaceGit(root)
    expect(view.projects.find((p) => p.id === 'loja')).toMatchObject({ mode: 'conector', next: [] })
    // Clonar de novo no mesmo lugar: a pasta já é repositório.
    await expect(cloneIntoProject(root, 'loja', 'acme/loja', bare)).rejects.toThrow(/já é um repositório/)
  })

  it('link liga o Git que já está na pasta e põe o origin do conector', async () => {
    const root = tmp()
    project(root, 'loja')
    mkdirSync(join(root, 'loja', 'api'))
    sh(join(root, 'loja', 'api'), 'init', '-q')
    await expect(linkProject(root, 'loja', { pasta: 'outra' })).rejects.toThrow(/não é um repositório/)
    const r = await linkProject(root, 'loja', { pasta: 'api', repo: 'acme/api', url: 'https://github.com/acme/api.git' })
    expect(r).toMatchObject({ git: { pasta: 'api', conector: 'github', repo: 'acme/api' }, remote: 'https://github.com/acme/api.git' })
    expect(sh(join(root, 'loja', 'api'), 'remote', 'get-url', 'origin')).toBe('https://github.com/acme/api.git')
  })
})

describe('operações (vvpost git, project_git, Explorador)', () => {
  it('create: repositório novo no provedor, Git próprio e origin no projeto', async () => {
    const root = tmp()
    project(root, 'loja')
    const created: string[] = []
    const r = (await runProjectGit(root, { op: 'create', project: 'loja' }, fakeProvider('https://github.com/acme/loja.git', created))) as Record<string, unknown>
    expect(created).toEqual(['loja'])
    expect(r).toMatchObject({ project: 'loja', git: { pasta: '.', conector: 'github', repo: 'acme/loja' } })
    expect(sh(join(root, 'loja'), 'remote', 'get-url', 'origin')).toBe('https://github.com/acme/loja.git')
  })

  it('projects new com git novo e com dono/nome', async () => {
    const bare = bareRemote()
    const root = tmp()
    const a = await newProject(root, { name: 'Loja', git: 'novo' }, fakeProvider(bare))
    expect(a.project).toBe('loja')
    expect(projectJson(root, 'loja')['git']).toEqual({ pasta: '.' })
    const b = await newProject(root, { name: 'Estoque', git: 'acme/estoque', pasta: 'codigo' }, fakeProvider(bare))
    expect(b.project).toBe('estoque')
    expect(projectJson(root, 'estoque')['git']).toEqual({ pasta: 'codigo', conector: 'github', repo: 'acme/estoque' })
    expect(existsSync(join(root, 'estoque', 'codigo', 'README.md'))).toBe(true)
    await expect(newProject(root, { name: 'X', git: 'sem-dono' }, fakeProvider(bare))).rejects.toThrow(/dono\/nome/)
  })

  it('setup monta cada formato numa chamada', async () => {
    const provider = fakeProvider('unused')
    const central = tmp()
    const c = await setupWorkspace(central, { format: 'central', projects: ['Loja', 'Estoque'] }, provider)
    expect(c.git.shared.state.repo).toBe(true)
    expect(c.git.projects.map((p) => [p.id, p.mode, p.git?.pasta])).toEqual([
      ['estoque', 'proprio', 'codigo'],
      ['loja', 'proprio', 'codigo']
    ])
    // O vvpost.project.json fica no Git central; o código, no Git de cada projeto.
    expect(sh(central, 'ls-files')).toContain('loja/vvpost.project.json')

    const separados = tmp()
    const s = await setupWorkspace(separados, { format: 'separados', projects: ['Loja'] }, provider)
    expect(s.git.shared.state.repo).toBe(false)
    expect(s.git.projects[0]).toMatchObject({ mode: 'proprio', git: { pasta: '.' }, state: { repo: true } })

    const unico = tmp()
    const u = await setupWorkspace(unico, { format: 'unico', projects: ['Loja'] }, provider)
    expect(u.git.projects[0]).toMatchObject({ mode: 'raiz', state: { repo: true } })
  })

  it('setup com base: o repositório do VVPost vira o Compartilhado e os projetos estendem', async () => {
    const bare = bareRemote()
    const root = tmp()
    const r = await setupWorkspace(root, { format: 'hibrido', base: 'acme/base', projects: ['Loja'] }, fakeProvider(bare))
    expect(existsSync(join(root, 'README.md'))).toBe(true)
    expect(r.git.shared.state.repo).toBe(true)
    expect(r.git.projects[0]).toMatchObject({ id: 'loja', git: { pasta: '.' } })
    expect(readFileSync(join(root, '.gitignore'), 'utf8')).toContain('/loja/')
  })
})

describe('conector GitHub', () => {
  const fake = (routes: Record<string, unknown>, seen: { method: string; url: string; body?: string; auth?: string }[] = []): Fetch =>
    async (url, init) => {
      seen.push({ method: init?.method ?? 'GET', url, ...(init?.body && { body: init.body }), ...(init?.headers?.['authorization'] && { auth: init.headers['authorization'] }) })
      const key = `${init?.method ?? 'GET'} ${url.replace('https://api.github.com', '').split('?')[0]}`
      const value = routes[key]
      return { ok: value !== undefined, status: value === undefined ? 404 : 200, json: async () => value, text: async () => JSON.stringify(value ?? { message: 'Not Found' }) }
    }

  it('lista com busca, cria privado na conta ou na organização, e manda o token só no Authorization', async () => {
    const seen: { method: string; url: string; body?: string; auth?: string }[] = []
    const gh = githubProvider({
      token: async () => 'tok',
      fetch: fake(
        {
          'GET /user/repos': [
            { full_name: 'acme/loja', private: true, description: 'Loja', default_branch: 'main', clone_url: 'https://github.com/acme/loja.git', html_url: 'x', updated_at: 'y' },
            { full_name: 'acme/site', private: false, description: null }
          ],
          'GET /user': { login: 'eu' },
          'POST /user/repos': { full_name: 'eu/novo', private: true },
          'POST /orgs/acme/repos': { full_name: 'acme/novo', private: true }
        },
        seen
      )
    })
    expect((await gh.list({ query: 'loja' })).map((r) => r.fullName)).toEqual(['acme/loja'])
    expect((await gh.create({ name: 'novo' })).fullName).toBe('eu/novo')
    expect((await gh.create({ name: 'novo', owner: 'acme' })).fullName).toBe('acme/novo')
    expect(JSON.parse(seen.find((s) => s.method === 'POST')!.body!)).toMatchObject({ name: 'novo', private: true })
    expect(seen.every((s) => s.auth === 'Bearer tok' && !s.url.includes('tok'))).toBe(true)
    expect(gh.cloneUrl('acme/loja')).toBe('https://github.com/acme/loja.git')
    await expect(gh.create({ name: 'nome inválido' })).rejects.toThrow(/inválido/)
  })

  it('sem credencial, o erro diz como entrar', async () => {
    const gh = githubProvider({ token: async () => null, fetch: fake({}) })
    await expect(gh.list()).rejects.toMatchObject({ code: 'NO_CREDENTIAL' })
  })
})

describe('vvpost.repo por projeto', () => {
  it('a diretiva de sync e receive leva o projeto', () => {
    expect(repoDirective({ sync: { url: '/s', project: 'loja' }, receive: { url: '/r', branch: 'vvbuilder/x', project: 'loja' } })).toEqual({
      sync: { url: '/s', project: 'loja' },
      receive: { url: '/r', branch: 'vvbuilder/x', project: 'loja' }
    })
  })

  it('a revisão no painel Git também abre no Git do projeto', () => {
    expect(repoDirective({ review: { url: '/api/jobs/7/vvpost/previa', key: '7', project: 'loja' } })).toEqual({ review: { url: '/api/jobs/7/vvpost/previa', key: '7', project: 'loja' } })
  })

  it('newProject pela página: um projeto com Git próprio, que o status lista com a principal', async () => {
    const root = tmp()
    project(root, 'loja')
    await initProjectGit(root)
    const r = await newProject(root, { name: 'Site novo', git: 'novo' })
    expect(r.project).toBe('site-novo')
    const view = await workspaceGit(root)
    expect(view.open).toBe('/')
    const site = view.projects.find((p) => p.id === 'site-novo')!
    expect(site).toMatchObject({ mode: 'proprio', state: { repo: true, remote: null } })
    expect(site.state.defaultBranch).toBe(site.state.branch)
    expect(site.state.head).toMatch(/^[0-9a-f]{40}$/)
  })
})

describe('CLI e MCP', () => {
  const io = (cwd: string, out: string[]) => ({ stdout: (s: string) => void out.push(s), stderr: (s: string) => void out.push(s), env: { VVPOST_NO_PLUGINS: '1', GH_TOKEN: '' }, cwd, isTTY: false, appDir: '' }) as never

  it('vvpost projects new e vvpost git status/init', async () => {
    const root = tmp()
    writeFileSync(join(root, 'vvpost.docs.json'), '{}')
    const { main } = await import('../src/main/cli')
    const out: string[] = []
    expect(await main(['projects', 'new', 'Loja', '--git', 'novo', '--workspace', root], io(root, out))).toBe(0)
    expect(projectJson(root, 'loja')['git']).toEqual({ pasta: '.' })
    expect(await main(['git', 'init', '--workspace', root], io(root, out))).toBe(0)
    out.length = 0
    expect(await main(['git', 'status', '--workspace', root, '--json', '-'], io(root, out))).toBe(0)
    const status = JSON.parse(out.join('')) as { shared: { state: { repo: boolean } }; projects: { id: string; mode: string }[] }
    expect(status.shared.state.repo).toBe(true)
    expect(status.projects).toMatchObject([{ id: 'loja', mode: 'proprio' }])
    out.length = 0
    expect(await main(['projects', '--workspace', root], io(root, out))).toBe(0)
    expect(out.join('')).toMatch(/loja.*Git: (próprio, em|its own, in) \./)
    expect(await main(['git', 'nada', '--workspace', root], io(root, out))).toBe(1)
  })

  it('project_git pelo MCP: status e init com o project da chamada', async () => {
    const root = tmp()
    project(root, 'loja')
    const [{ createMcpServer }, { createAuthEngine }] = await Promise.all([import('../src/main/mcp/server'), import('@vvpost/core/connectors/auth')])
    const server = createMcpServer({ workspaceDir: root, http: { send: async () => ({ ok: false }), cancel: () => {} } as never, auth: createAuthEngine(), trackExternalEdits: false })
    const call = async (args: Record<string, unknown>) => {
      const r = (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'project_git', arguments: args } })) as { result: { content: { text: string }[]; isError?: boolean } }
      return { ...(JSON.parse(r.result.content[0]!.text) as Record<string, unknown>), isError: !!r.result.isError } as Record<string, unknown>
    }
    expect(await call({ op: 'init', project: 'loja', pasta: 'api' })).toMatchObject({ project: 'loja', git: { pasta: 'api' }, isError: false })
    const status = await call({ op: 'status' })
    expect(status['projects']).toMatchObject([{ id: 'loja', mode: 'proprio' }])
    expect(await call({ op: 'link', project: '/' })).toMatchObject({ isError: true })
  })
})
