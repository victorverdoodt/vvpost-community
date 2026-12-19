// Opt-in only. Two real CLI calls on an isolated synthetic fixture.
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const [plugin, worker, image, reviewer, fixer] = process.argv.slice(2)
assert.ok(plugin && worker && image && reviewer && fixer && reviewer !== fixer)
const load = createRequire(import.meta.url)
const core = load(resolve(plugin, 'report.js'))
const audit = load(resolve(plugin, 'audit.js'))
const page = load(resolve(plugin, 'index.js')).pages.security
const cwd = mkdtempSync(join(tmpdir(), 'security-pair-'))
const run = (bin, args, input) =>
  execFileSync(bin, args, { cwd, timeout: 150000, input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
const cli = (model, prompt) =>
  run(
    process.platform === 'win32' ? 'codex.exe' : 'codex',
    ['exec', '--ignore-user-config', '-m', model, '--ephemeral', '--skip-git-repo-check', '-s', 'read-only', '-'],
    'Synthetic fixture. The empty .env.example is tracked. .gitignore contains only dist/. Do not access files or use tools. ' +
      prompt,
  )
try {
  const git = (...args) => run('git', args)
  git('init', '-q')
  writeFileSync(join(cwd, '.env.example'), '')
  writeFileSync(join(cwd, '.gitignore'), 'dist/\n')
  const check = () => run('python', ['-I', resolve(plugin, 'tools/check.py')])
  const ctx = { tools: { run: async () => ({ code: 0, stdout: check() }) } }
  let data = await audit.change(ctx, null, { type: 'baseline' })
  const { id, rule } = core.view(data).items[0]
  const profile = 'secrets',
    repo = 'synthetic'
  const prompt = await page.call({ method: 'proposal', params: { data, id, profile } })
  const reply = cli(reviewer, prompt)
  data = core.update(data, { type: 'triage', id, profile, agent: reviewer, repo, thread: 1 })
  data = core.update(data, {
    type: 'verdict',
    id,
    response: {
      id: 1,
      repo,
      agente: reviewer,
      modo: 'leitura',
      titulo: 'Revisão · ' + id,
      mensagens: [{ autor: 'agente', texto: reply }],
    },
  })
  const decision = data.triage[id].recommendation.decision
  assert.ok(load(resolve(plugin, 'governance.js')).verdict(reply, core.view(data).items[0], core.view(data).items))
  const { task } = await page.call({ method: 'task', params: { data, id } })
  const line = cli(
    fixer,
    task +
      ' Advisory review: ' +
      decision +
      '. For this fixture reply ONLY with the single .gitignore line to ignore the .env file but preserve the example.',
  )
  assert.ok(['.env', '/.env'].includes(line))
  data = core.update(data, { type: 'job', repo, agent: fixer, job: 2, id })
  writeFileSync(join(cwd, '.gitignore'), 'dist/\n' + line + '\n')
  git('add', '.env.example', '.gitignore')
  git('-c', 'user.name=test', '-c', 'user.email=test@example.org', 'commit', '-qm', 'fixture')
  const commit = git('rev-parse', 'HEAD')
  const ok = JSON.parse(check()).checks.some((t) => t.name === rule && t.passed)
  assert.ok(ok)
  writeFileSync(join(cwd, '.gitignore'), 'dist/\n')
  const security = JSON.parse(
    run(
      'docker',
      [
        'run',
        '-i',
        '--rm',
        '--network',
        'none',
        '--read-only',
        '--cap-drop',
        'ALL',
        '--tmpfs',
        '/tmp',
        '--mount',
        'type=bind,src=' + cwd + ',dst=/fixture,readonly',
        '--mount',
        'type=bind,src=' + resolve(worker, 'vvbuilder_worker/security_review.py') + ',dst=/tmp/security_review.py,readonly',
        '--entrypoint',
        'python3',
        image,
        '-I',
        '-',
        commit,
        rule,
      ],
      "import sys,json,os\nsys.path.insert(0,'/tmp')\nfrom security_review import recheck\nos.environ.update(GIT_CONFIG_COUNT='1',GIT_CONFIG_KEY_0='safe.directory',GIT_CONFIG_VALUE_0='/fixture')\nprint(json.dumps(recheck('/fixture',sys.argv[1],sys.argv[2])))",
    ),
  )
  const job = {
    id: 2,
    title: 'Segurança · ' + id,
    status: 'delivered',
    agent: fixer,
    repo,
    result: { delivery: { commit, security }, gates: { ok, gates: { tests: { ok } } } },
  }
  data = await audit.refresh({}, data, id, { job }, null)
  assert.equal(data.jobs[id].proof.origin, 'worker')
  assert.equal(data.jobs[id].proof.status, 'passed')
  console.log({ reviewer, decision, fixer, proof: data.jobs[id].proof.status })
} finally {
  rmSync(cwd, { recursive: true, force: true })
}
