import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { PluginHttpRequest, PluginHttpResult } from '@vvpost/core/plugins/protocol'
import { cleanRemote, repoInfo, repoReceive, repoResultado, repoSend, repoTrazerArquivos } from '../src/main/workspace/page-repo'

const run = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'init.defaultBranch=main', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8' }).trim()

const okResponse = (body: string): PluginHttpResult => ({ ok: true, response: { status: 200, statusText: 'OK', headers: {}, body, truncated: false, durationMs: 1 } })

let tmp: string
let repo: string

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'vvpost-page-repo-'))
  repo = join(tmp, 'repo')
  execFileSync('git', ['init', '-q', '-b', 'main', repo])
  // O Windows do CI tem autocrlf=true: o que o código do app faz no repo (o autostash do merge) voltaria com CRLF.
  execFileSync('git', ['config', 'core.autocrlf', 'false'], { cwd: repo })
  writeFileSync(join(repo, 'a.txt'), 'um\n')
  run(repo, 'add', '-A')
  run(repo, 'commit', '-q', '-m', 'um')
  run(repo, 'remote', 'add', 'origin', 'https://usuario:segredo@github.com/dono/projeto.git?x=1')
})

afterEach(() => rmSync(tmp, { recursive: true, force: true }))

/** Um "servidor" no lugar do conector: guarda as partes que chegam, e responde as de um bundle que tem. */
function fakeConnector(serve: Buffer[] = []) {
  const received: Record<string, unknown>[] = []
  const urls: string[] = []
  const send = async (req: PluginHttpRequest): Promise<PluginHttpResult> => {
    urls.push(`${req.method} ${req.url}`)
    if (req.method === 'POST') {
      received.push(JSON.parse(req.body!) as Record<string, unknown>)
      return okResponse('{}')
    }
    const part = Number(new URL(req.url, 'http://x').searchParams.get('part'))
    return okResponse(JSON.stringify({ parts: serve.length, data: serve[part]!.toString('base64') }))
  }
  const bundle = () => Buffer.concat(received.map((r) => Buffer.from(String(r['data']), 'base64')))
  return { send, received, urls, bundle }
}

describe('vvpost.repo (page-repo.ts)', () => {
  it('info: nome do origin sem credencial, branch, head e alterações não commitadas', async () => {
    writeFileSync(join(repo, 'b.txt'), 'novo\n')
    const info = await repoInfo(join(repo))
    expect(info).toEqual({ name: 'projeto', branch: 'main', head: run(repo, 'rev-parse', 'HEAD'), defaultBranch: 'main', remote: 'https://github.com/dono/projeto.git', changes: 1 })
    expect(JSON.stringify(info)).not.toContain('segredo')
    expect(cleanRemote('git@github.com:dono/projeto.git')).toBe('github.com:dono/projeto.git')
  })

  it('send: o histórico commitado vai inteiro na primeira vez e só o que mudou depois; o since igual ao head não manda nada', async () => {
    writeFileSync(join(repo, 'sujo.txt'), 'não commitado\n')
    const a = fakeConnector()
    const first = await repoSend(repo, '/api/repos/projeto/vvpost', {}, a.send)
    await expect(repoSend(repo, '/x', {}, async () => okResponse('{"faltam":1}'))).rejects.toThrow(/não confirmou/)
    const head1 = run(repo, 'rev-parse', 'HEAD')
    expect(first).toMatchObject({ ref: 'main', head: head1, since: null, parts: 1 })
    expect(a.received[0]).toMatchObject({ ref: 'main', head: head1, since: null, part: 0, parts: 1 })
    // O bundle clona num repositório vazio e não leva o que não foi commitado.
    const file = join(tmp, 'um.bundle')
    writeFileSync(file, a.bundle())
    run(tmp, 'clone', '-q', '-b', first.ref, file, 'clone1')
    expect(readFileSync(join(tmp, 'clone1', 'a.txt'), 'utf8')).toBe('um\n')
    expect(() => readFileSync(join(tmp, 'clone1', 'sujo.txt'))).toThrow()

    expect(await repoSend(repo, '/x', { since: head1 }, fakeConnector().send)).toMatchObject({ parts: 0, bytes: 0 })

    writeFileSync(join(repo, 'a.txt'), 'dois\n')
    run(repo, 'commit', '-q', '-am', 'dois')
    const b = fakeConnector()
    expect(await repoSend(repo, '/x', { since: head1 }, b.send)).toMatchObject({ since: head1, parts: 1 })
    const inc = join(tmp, 'dois.bundle')
    writeFileSync(inc, b.bundle())
    run(join(tmp, 'clone1'), 'fetch', '-q', inc, 'main:refs/heads/novo')
    expect(run(join(tmp, 'clone1'), 'show', 'novo:a.txt')).toBe('dois')

    // since que não existe aqui (outra história): vai tudo.
    expect(await repoSend(repo, '/x', { since: 'f'.repeat(40) }, fakeConnector().send)).toMatchObject({ since: null })
    await expect(repoSend(repo, '/x', { ref: 'nao-existe' }, fakeConnector().send)).rejects.toThrow(/não existe/)
    await expect(repoSend(repo, '/x', { ref: '--upload-pack=x' }, fakeConnector().send)).rejects.toThrow(/inválido/)
  })

  it('regressão: send com onlyNew manda só o que veio depois do since e, sem o since na história, não manda nada', async () => {
    // O VVBuilder juntou algo na principal (o since dele) que o workspace não trouxe: mandar tudo seria recusado (409).
    // Com o workspace à frente da principal do VVBuilder (já a tem), vai só o que veio depois.
    const base = run(repo, 'rev-parse', 'HEAD')
    writeFileSync(join(repo, 'a.txt'), 'dois\n')
    run(repo, 'commit', '-q', '-am', 'dois')
    const ahead = fakeConnector()
    expect(await repoSend(repo, '/x', { since: base, onlyNew: true }, ahead.send)).toMatchObject({ since: base, parts: 1 })
    expect(ahead.received).toHaveLength(1)
    const missing = fakeConnector()
    expect(await repoSend(repo, '/x', { since: 'f'.repeat(40), onlyNew: true }, missing.send)).toMatchObject({ since: 'f'.repeat(40), parts: 0, bytes: 0, missing: true })
    expect(missing.urls).toEqual([])
  })

  it('receive: a branch volta em partes, com o prefixo do manifesto, sem mexer na árvore nem na branch atual', async () => {
    run(tmp, 'clone', '-q', repo, 'job')
    const job = join(tmp, 'job')
    run(job, 'switch', '-q', '-c', 'vvbuilder/job-7')
    writeFileSync(join(job, 'a.txt'), 'do job\n')
    run(job, 'commit', '-q', '-am', 'job 7')
    const file = join(tmp, 'job.bundle')
    run(job, 'bundle', 'create', '-q', file, 'vvbuilder/job-7', '^main')
    const bytes = readFileSync(file)
    const half = Math.ceil(bytes.length / 2)
    const c = fakeConnector([bytes.subarray(0, half), bytes.subarray(half)])

    const r = await repoReceive(repo, '/api/jobs/7/vvpost', { branch: 'vvbuilder/job-7' }, 'vvbuilder/', c.send)
    expect(r).toEqual({ branch: 'vvbuilder/job-7', head: run(job, 'rev-parse', 'HEAD'), bytes: bytes.length })
    expect(c.urls).toEqual(['GET /api/jobs/7/vvpost?part=0', 'GET /api/jobs/7/vvpost?part=1'])
    expect(run(repo, 'show', 'vvbuilder/job-7:a.txt')).toBe('do job')
    expect(run(repo, 'symbolic-ref', '--short', 'HEAD')).toBe('main')
    expect(readFileSync(join(repo, 'a.txt'), 'utf8')).toBe('um\n')

    await expect(repoReceive(repo, '/x', { branch: 'main' }, 'vvbuilder/', c.send)).rejects.toThrow(/prefixo vvbuilder\//)
    await expect(repoReceive(repo, '/x', { branch: 'vvbuilder/' }, 'vvbuilder/', c.send)).rejects.toThrow(/inválido|prefixo/)
    run(repo, 'switch', '-q', 'vvbuilder/job-7')
    await expect(repoReceive(repo, '/x', { branch: 'vvbuilder/job-7' }, 'vvbuilder/', c.send)).rejects.toThrow(/branch atual/)
  })

  it('regressão: receive com merge traz o job e junta na branch atual num clique, com a doc local commitada e sem ancestral comum', async () => {
    // Victor (18/12): Trazer só mostrava um texto verde e o Juntar dava erro. A doc foi commitada na pasta e o código
    // veio da principal que o VVBuilder começou (outro histórico): a branch entra e junta, e a mudança sem commit fica.
    writeFileSync(join(repo, 'doc.md'), 'doc local\n')
    run(repo, 'add', '-A')
    run(repo, 'commit', '-q', '-m', 'doc')
    const vvb = join(tmp, 'vvb')
    execFileSync('git', ['init', '-q', '-b', 'main', vvb])
    writeFileSync(join(vvb, 'README.md'), 'Estado inicial\n')
    run(vvb, 'add', '-A')
    run(vvb, 'commit', '-q', '-m', 'Estado inicial')
    run(vvb, 'switch', '-q', '-c', 'vvbuilder/job-6')
    writeFileSync(join(vvb, 'app.ts'), 'codigo\n')
    run(vvb, 'add', '-A')
    run(vvb, 'commit', '-q', '-m', 'job 6')
    const file = join(tmp, 'job6.bundle')
    run(vvb, 'bundle', 'create', '-q', file, 'vvbuilder/job-6')
    writeFileSync(join(repo, 'a.txt'), 'rascunho\n')
    const local = run(repo, 'rev-parse', 'HEAD')

    const r = await repoReceive(repo, '/api/jobs/6/vvpost?completo=1', { branch: 'vvbuilder/job-6', merge: true }, 'vvbuilder/', fakeConnector([readFileSync(file)]).send)
    expect(r).toMatchObject({ branch: 'vvbuilder/job-6', into: 'main', merged: true })
    expect(r.mergeError).toBeUndefined()
    expect(run(repo, 'symbolic-ref', '--short', 'HEAD')).toBe('main')
    expect(run(repo, 'rev-list', '--parents', '-n', '1', 'HEAD').split(' ').slice(1)).toEqual([local, run(vvb, 'rev-parse', 'HEAD')])
    expect(run(repo, 'ls-tree', '-r', '--name-only', 'HEAD').split('\n').sort()).toEqual(['README.md', 'a.txt', 'app.ts', 'doc.md'])
    expect(readFileSync(join(repo, 'a.txt'), 'utf8')).toBe('rascunho\n')

    // O que não entra vem na resposta (a branch já chegou): o mesmo arquivo mudado dos dois lados.
    writeFileSync(join(vvb, 'doc.md'), 'doc do job\n')
    run(vvb, 'add', '-A')
    run(vvb, 'commit', '-q', '-m', 'doc do job')
    run(vvb, 'bundle', 'create', '-q', file, 'vvbuilder/job-6')
    run(repo, 'checkout', '-q', '--', 'a.txt')
    writeFileSync(join(repo, 'doc.md'), 'doc local 2\n')
    run(repo, 'commit', '-q', '-am', 'doc 2')
    const r2 = await repoReceive(repo, '/x', { branch: 'vvbuilder/job-6', merge: true }, 'vvbuilder/', fakeConnector([readFileSync(file)]).send)
    expect(r2).toMatchObject({ branch: 'vvbuilder/job-6', into: 'main' })
    expect(r2.merged).toBeUndefined()
    expect(r2.mergeError).toMatch(/com conflito em doc\.md/)
  })

  it('resultado: o agente vê o que o job muda, com o risco de conflito e o sem commit, e traz só alguns arquivos sem trocar de branch', async () => {
    // Victor (18/12): o agente do relay vê, junta e traz o resultado do VVBuilder como o Claude Code local.
    run(repo, 'switch', '-q', '-c', 'vvbuilder/job-9')
    writeFileSync(join(repo, 'a.txt'), 'do job\n')
    writeFileSync(join(repo, 'novo.ts'), 'codigo\n')
    run(repo, 'add', '-A')
    run(repo, 'commit', '-q', '-m', 'job 9')
    const file = join(tmp, 'job9.bundle')
    run(repo, 'bundle', 'create', '-q', file, 'main..vvbuilder/job-9')
    run(repo, 'switch', '-q', 'main')
    run(repo, 'branch', '-q', '-D', 'vvbuilder/job-9')
    writeFileSync(join(repo, 'a.txt'), 'local\n')
    run(repo, 'commit', '-q', '-am', 'local')
    writeFileSync(join(repo, 'novo.ts'), 'rascunho\n')

    const c = fakeConnector([readFileSync(file)])
    const v = await repoResultado(repo, '/api/jobs/9/vvpost?completo=1', '9', c.send)
    expect(v.atual).toBe('main')
    expect(v.base).toBeTruthy()
    expect(v.arquivos.map((a) => [a.arquivo, a.mudanca]).sort()).toEqual([
      ['a.txt', 'M'],
      ['novo.ts', 'A']
    ])
    expect(v.dosDoisLados).toEqual(['a.txt'])
    expect(v.semCommit).toEqual(['novo.ts'])
    expect(v.diff).toContain('+do job')
    // Nada mudou na pasta: a branch atual e a árvore continuam, e não nasceu branch nova.
    expect(run(repo, 'symbolic-ref', '--short', 'HEAD')).toBe('main')
    expect(readFileSync(join(repo, 'a.txt'), 'utf8')).toBe('local\n')
    expect(run(repo, 'branch', '--list', 'vvbuilder/*')).toBe('')

    const t1 = await repoTrazerArquivos(repo, '/x', '9', ['novo.ts', 'a.txt'], fakeConnector([readFileSync(file)]).send)
    expect(t1.trazidos).toEqual(['a.txt'])
    expect(t1.pulados).toEqual(['novo.ts'])
    expect(readFileSync(join(repo, 'a.txt'), 'utf8')).toBe('do job\n')
    expect(readFileSync(join(repo, 'novo.ts'), 'utf8')).toBe('rascunho\n')
    const t2 = await repoTrazerArquivos(repo, '/x', '9', ['novo.ts'], fakeConnector([readFileSync(file)]).send, { sobrescrever: true })
    expect(t2.trazidos).toEqual(['novo.ts'])
    expect(readFileSync(join(repo, 'novo.ts'), 'utf8')).toBe('codigo\n')
    await expect(repoTrazerArquivos(repo, '/x', '9', ['../fora.txt'], fakeConnector([readFileSync(file)]).send)).rejects.toThrow(/caminho relativo/)
    await expect(repoTrazerArquivos(repo, '/x', '9', ['nao-existe.txt'], fakeConnector([readFileSync(file)]).send)).rejects.toThrow(/não tem/)
  })

  it('não junta automaticamente se a pessoa trocou de branch durante a transferência', async () => {
    const file = join(tmp, 'job.bundle')
    run(repo, 'bundle', 'create', file, 'main')
    const connector = fakeConnector([readFileSync(file)])
    const result = await repoReceive(repo, '/x', { branch: 'vvbuilder/job-8', merge: true }, 'vvbuilder/', async request => {
      run(repo, 'switch', '-q', '-c', 'outra')
      return connector.send(request)
    })
    expect(result.mergeError).toMatch(/Git mudou/)
    expect(result.merged).toBeUndefined()
    expect(run(repo, 'branch', '--show-current')).toBe('outra')
  })

  it('restaura nomes literais e preserva arquivos ignorados e renomeados no índice', async () => {
    const file = join(tmp, 'files.bundle')
    run(tmp, 'clone', '-q', repo, 'work')
    const work = join(tmp, 'work')
    for (const path of ['[x].ts', 'x.ts', 'local.env']) writeFileSync(join(work,path), 'job')
    run(work, 'add', '-A')
    run(work, 'commit', '-qm', 'job')
    run(work, 'bundle', 'create', file, 'main')
    run(repo, 'mv', 'a.txt', 'moved.txt')
    writeFileSync(join(repo,'.gitignore'), 'local.env\n')
    writeFileSync(join(repo,'local.env'), 'local')
    const result = await repoTrazerArquivos(repo, '/x', '11', ['a.txt','[x].ts','local.env'], fakeConnector([readFileSync(file)]).send)
    expect(result.trazidos).toEqual(['[x].ts'])
    expect(result.pulados.sort()).toEqual(['a.txt','local.env'])
    expect(readFileSync(join(repo,'local.env'),'utf8')).toBe('local')
    expect(run(repo, 'ls-files', '--others', '--', 'x.ts')).toBe('')
  })

  it('recusa entregas inconsistentes antes de gravar a branch', async () => {
    const file = join(tmp, 'result.bundle')
    run(repo, 'bundle', 'create', file, 'main')
    const data = readFileSync(file).toString('base64')
    for (const metadata of [{ head: '0'.repeat(40) }, { part: 1 }]) {
      const send = async () => okResponse(JSON.stringify({ parts: 1, data, ...metadata }))
      await expect(repoReceive(repo, '/x', { branch: 'vvbuilder/check' }, 'vvbuilder/', send)).rejects.toThrow(/pacote Git/)
    }
    expect(run(repo, 'branch', '--list', 'vvbuilder/check')).toBe('')
  })

  it('receive: resposta que não é bundle ou que o conector recusou vira erro claro', async () => {
    const lixo = fakeConnector([Buffer.from('não é bundle')])
    await expect(repoReceive(repo, '/x', { branch: 'vvbuilder/a' }, 'vvbuilder/', lixo.send)).rejects.toThrow(/não serve para este repositório/)
    const recusa = async (): Promise<PluginHttpResult> => ({ ok: true, response: { status: 404, statusText: 'Not Found', headers: {}, body: 'sem bundle', truncated: false, durationMs: 1 } })
    await expect(repoReceive(repo, '/x', { branch: 'vvbuilder/a' }, 'vvbuilder/', recusa)).rejects.toThrow(/HTTP 404 sem bundle/)
    await expect(repoSend(repo, '/x', {}, recusa)).rejects.toThrow(/HTTP 404/)
  })
})
