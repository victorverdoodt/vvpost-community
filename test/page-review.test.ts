import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PluginHttpRequest, PluginHttpResult } from '@vvpost/core/plugins/protocol'
import { closeReview, getReview, listReviews, openReview, parseNameStatus, REVIEW_REF, reviewDiff } from '../src/main/workspace/page-review'

const run = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'init.defaultBranch=main', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8' }).trim()

let base: string
let tmp: string
let repo: string

// O repositório de partida é montado uma vez e copiado para cada teste: no runner do Windows, com a suíte em paralelo,
// cada processo do git leva segundos, e os três do init/add/commit num beforeEach passaram dos 10 s do hook (22/12).
beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), 'vvpost-page-review-base-'))
  execFileSync('git', ['init', '-q', '-b', 'main', base])
  writeFileSync(join(base, 'a.txt'), 'um\n')
  writeFileSync(join(base, 'velho.txt'), 'renomeado depois\nlinha 2\nlinha 3\n')
  writeFileSync(join(base, 'some.txt'), 'vai sumir\n')
  run(base, 'add', '-A')
  run(base, 'commit', '-q', '-m', 'um')
})

afterAll(() => rmSync(base, { recursive: true, force: true }))

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'vvpost-page-review-'))
  repo = join(tmp, 'repo')
  cpSync(base, repo, { recursive: true })
})

afterEach(() => rmSync(tmp, { recursive: true, force: true }))

/** O "orquestrador": o bundle da proposta em partes, como GET url?part=n. */
function serve(bytes: Buffer, parts = 2) {
  const size = Math.ceil(bytes.length / parts)
  const chunks = Array.from({ length: parts }, (_, i) => bytes.subarray(i * size, (i + 1) * size))
  const urls: string[] = []
  const send = async (req: PluginHttpRequest): Promise<PluginHttpResult> => {
    urls.push(req.url)
    const part = Number(new URL(req.url, 'http://x').searchParams.get('part'))
    return { ok: true, response: { status: 200, statusText: 'OK', headers: {}, body: JSON.stringify({ parts, data: chunks[part]!.toString('base64') }), truncated: false, durationMs: 1 } }
  }
  return { send, urls }
}

/** A proposta do job: um clone que muda, cria, renomeia e apaga, num commit numa ref que não é branch. */
function proposal(): { bytes: Buffer; head: string } {
  run(tmp, 'clone', '-q', repo, 'job')
  const job = join(tmp, 'job')
  writeFileSync(join(job, 'a.txt'), 'mudado\n')
  writeFileSync(join(job, 'novo.txt'), 'novo\n')
  run(job, 'mv', 'velho.txt', 'renomeado.txt')
  run(job, 'rm', '-q', 'some.txt')
  run(job, 'add', '-A')
  run(job, 'commit', '-q', '-m', 'Prévia do job #7')
  run(job, 'update-ref', 'refs/vvbuilder/previa', 'HEAD')
  const file = join(tmp, 'previa.bundle')
  run(job, 'bundle', 'create', '-q', file, 'refs/vvbuilder/previa', '^origin/main')
  return { bytes: readFileSync(file), head: run(job, 'rev-parse', 'HEAD') }
}

describe('review de plugin (page-review.ts)', () => {
  it('abre a proposta numa ref escondida, com commits e arquivos contra a base, sem mexer na árvore nem nas branches', async () => {
    const { bytes, head } = proposal()
    const c = serve(bytes)
    const branchesBefore = run(repo, 'branch', '--list')
    const r = await openReview(repo, { url: '/api/jobs/7/vvpost/previa', title: '#7 Corrige', key: '7', actions: [{ id: 'aprovar', label: 'Aprovar', primary: true }] }, { pluginId: 'p', pageId: 'console' }, c.send)
    expect(c.urls).toEqual(['/api/jobs/7/vvpost/previa?part=0', '/api/jobs/7/vvpost/previa?part=1'])
    expect(r).toMatchObject({ title: '#7 Corrige', key: '7', head, base: 'main', mergeBase: run(repo, 'rev-parse', 'main') })
    expect(r.commits.map((x) => x.subject)).toEqual(['Prévia do job #7'])
    expect(r.files).toEqual([
      { path: 'a.txt', kind: 'modified' },
      { path: 'novo.txt', kind: 'added' },
      { path: 'renomeado.txt', kind: 'renamed', origPath: 'velho.txt' },
      { path: 'some.txt', kind: 'deleted' }
    ])
    // Nada mudou no workspace: árvore, branch atual e lista de branches; a proposta só existe na ref escondida.
    expect(run(repo, 'status', '--porcelain')).toBe('')
    expect(run(repo, 'branch', '--list')).toBe(branchesBefore)
    expect(run(repo, 'for-each-ref', '--format=%(objectname)', 'refs/vvpost/review')).toBe(head)

    expect(await reviewDiff(r.id, 'a.txt')).toEqual({ path: 'a.txt', before: 'um\n', after: 'mudado\n' })
    expect(await reviewDiff(r.id, 'novo.txt')).toEqual({ path: 'novo.txt', before: null, after: 'novo\n' })
    expect(await reviewDiff(r.id, 'renomeado.txt')).toMatchObject({ before: 'renomeado depois\nlinha 2\nlinha 3\n' })
    expect(await reviewDiff(r.id, 'some.txt')).toEqual({ path: 'some.txt', before: 'vai sumir\n', after: null })
    await expect(reviewDiff(r.id, '../fora.txt')).rejects.toThrow(/não está na revisão/)
    expect(listReviews(repo).map((x) => x.id)).toEqual([r.id])
    expect(listReviews(join(tmp, 'outro'))).toEqual([])

    await closeReview(r.id)
    expect(getReview(r.id)).toBeNull()
    expect(run(repo, 'for-each-ref', 'refs/vvpost/review')).toBe('')
    await expect(reviewDiff(r.id, 'a.txt')).rejects.toThrow(/fechada/)
  })

  it('a revisão nova do mesmo plugin e key troca a anterior, e ref sem revisão conhecida sai', async () => {
    const { bytes } = proposal()
    run(repo, 'update-ref', `${REVIEW_REF}sobra`, 'HEAD')
    const owner = { pluginId: 'p', pageId: 'console' }
    const a = await openReview(repo, { url: '/x', key: '7' }, owner, serve(bytes, 1).send)
    const b = await openReview(repo, { url: '/x', key: '7' }, owner, serve(bytes, 1).send)
    const outra = await openReview(repo, { url: '/x', key: '8' }, owner, serve(bytes, 1).send)
    expect(getReview(a.id)).toBeNull()
    expect(listReviews(repo).map((x) => x.id).sort()).toEqual([b.id, outra.id].sort())
    expect(run(repo, 'for-each-ref', '--format=%(refname)', 'refs/vvpost/review').split('\n').sort()).toEqual([`${REVIEW_REF}${b.id}`, `${REVIEW_REF}${outra.id}`].sort())
    expect(b.title).toBe('Revisão de p')
    await closeReview(b.id)
    await closeReview(outra.id)
  })

  it('bundle que não serve não deixa ref nem revisão', async () => {
    const lixo = serve(Buffer.from('não é bundle'), 1)
    await expect(openReview(repo, { url: '/x' }, { pluginId: 'p', pageId: 'c' }, lixo.send)).rejects.toThrow(/não serve para este repositório/)
    expect(run(repo, 'for-each-ref', 'refs/vvpost/review')).toBe('')
    expect(listReviews(repo)).toEqual([])
  })

  it('name-status com rename, cópia e caminho com espaço', () => {
    expect(parseNameStatus('M\0a b.txt\0R087\0x.txt\0y.txt\0C100\0y.txt\0z.txt\0D\0d.txt\0')).toEqual([
      { path: 'a b.txt', kind: 'modified' },
      { path: 'y.txt', kind: 'renamed', origPath: 'x.txt' },
      { path: 'z.txt', kind: 'added' },
      { path: 'd.txt', kind: 'deleted' }
    ])
  })
})
