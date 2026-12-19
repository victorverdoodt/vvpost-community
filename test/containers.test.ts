import { mkdtemp, readFile, rm, stat, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, win32 } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { PluginPageContainers } from '@vvpost/schemas'
import { buildEnv, checkCompose, parseEnv } from '../src/main/containers/compose'
import { cliCandidates, detectRuntime, dockerEnv, type RuntimeProbe } from '../src/main/containers/runtime'
import { ContainerSetup, dockerHome, marcarAntigas, parsePs, portFree, type Exec } from '../src/main/containers/setup'

const SPEC: PluginPageContainers = {
  project: 'vvbuilder-local',
  compose: 'setup/compose.yml',
  images: ['pgvector/pgvector:pg16-trixie', 'ghcr.io/victorverdoodt/vvbuilder-orchestrator:v0.11.0', 'ghcr.io/victorverdoodt/vvbuilder-worker:v0.11.0'],
  secrets: ['POSTGRES_PASSWORD', 'WORKER_TOKEN'],
  port: { variable: 'VVBUILDER_PORT', default: 8090 },
  socketGroup: { variable: 'DOCKER_GID', image: 'ghcr.io/victorverdoodt/vvbuilder-worker:v0.11.0' }
}

const COMPOSE = `name: vvbuilder-local
services:
  db:
    image: pgvector/pgvector:pg16-trixie
    environment:
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD:?}
    volumes:
      - pgdata:/var/lib/postgresql/data
  orchestrator:
    image: ghcr.io/victorverdoodt/vvbuilder-orchestrator:v0.11.0
    ports:
      - "\${VVBUILDER_PORT:-8090}:8090"
  worker:
    image: ghcr.io/victorverdoodt/vvbuilder-worker:v0.11.0
    group_add: ["\${DOCKER_GID:-0}"]
    extra_hosts:
      - "host.docker.internal:host-gateway"
    volumes:
      - worker-data:/data
      - /var/run/docker.sock:/var/run/docker.sock
volumes:
  pgdata:
  worker-data:
`

/** Uma máquina de mentira: arquivos, endpoints da API do Docker e programas que respondem. */
function machine(o: {
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  files?: Record<string, string>
  hosts?: Record<string, { info?: Record<string, unknown>; version?: Record<string, unknown> }>
  programs?: Record<string, (args: string[], env: NodeJS.ProcessEnv) => string | null>
}): RuntimeProbe & { calls: { file: string; args: string[]; env: NodeJS.ProcessEnv }[] } {
  const calls: { file: string; args: string[]; env: NodeJS.ProcessEnv }[] = []
  const files = o.files ?? {}
  const programs = o.programs ?? {}
  return {
    calls,
    platform: o.platform ?? 'linux',
    env: o.env ?? { PATH: '/usr/bin' },
    home: '/home/ana',
    exists: async (p) => p in files || p in programs,
    readText: async (p) => files[p] ?? null,
    get: async (host, path) => {
      const h = o.hosts?.[host]
      if (!h) return null
      if (path === '/_ping') return { status: 200, body: 'OK' }
      if (path === '/info') return { status: 200, body: JSON.stringify(h.info ?? {}) }
      return { status: 200, body: JSON.stringify(h.version ?? {}) }
    },
    run: async (file, args, env) => {
      calls.push({ file, args, env })
      return programs[file]?.(args, env) ?? null
    }
  }
}

const docker = (compose: string | null = 'v2.29.1') => (args: string[]) => (args[0] === 'version' ? '27.3.1' : args[0] === 'compose' ? compose : null)

describe('detectRuntime', () => {
  it('acha o Docker Desktop no Windows pelo named pipe, com o docker do Docker Desktop', async () => {
    const exe = win32.join('C:\\Program Files', 'Docker', 'Docker', 'resources', 'bin', 'docker.exe')
    const probe = machine({
      platform: 'win32',
      env: { ProgramFiles: 'C:\\Program Files', Path: '' },
      hosts: { 'npipe:////./pipe/docker_engine': { info: { OperatingSystem: 'Docker Desktop', NCPU: 8, MemTotal: 16e9 }, version: { Version: '27.3.1', Arch: 'amd64' } } },
      programs: { [exe]: docker() }
    })
    const r = await detectRuntime(probe)
    expect(r.problem).toBeNull()
    expect(r.runtime).toMatchObject({ name: 'Docker Desktop', host: 'npipe:////./pipe/docker_engine', source: 'default', version: '27.3.1', cpus: 8 })
    expect(r.cli).toEqual({ path: exe, compose: 'v2.29.1' })
    expect(probe.calls[0]!.env['DOCKER_HOST']).toBe('npipe:////./pipe/docker_engine')
  })

  it('acha o Rancher Desktop no modo moby pelo ~/.rd/docker.sock do macOS', async () => {
    const r = await detectRuntime(
      machine({
        platform: 'darwin',
        env: { PATH: '' },
        hosts: { 'unix:///home/ana/.rd/docker.sock': { info: { OperatingSystem: 'Alpine Linux v3.20', Name: 'lima-rancher-desktop' } } },
        programs: { '/home/ana/.rd/bin/docker': docker() }
      })
    )
    expect(r.runtime?.name).toBe('Rancher Desktop')
    expect(r.cli?.path).toBe('/home/ana/.rd/bin/docker')
  })

  it('prefere o DOCKER_HOST e depois o contexto ativo do docker', async () => {
    const ctx = 'colima'
    const sha = (await import('node:crypto')).createHash('sha256').update(ctx).digest('hex')
    const base = {
      files: {
        '/home/ana/.docker/config.json': JSON.stringify({ currentContext: ctx }),
        [`/home/ana/.docker/contexts/meta/${sha}/meta.json`]: JSON.stringify({ Endpoints: { docker: { Host: 'unix:///home/ana/.colima/default/docker.sock' } } })
      },
      hosts: { 'unix:///home/ana/.colima/default/docker.sock': {}, 'unix:///var/run/docker.sock': {}, 'tcp://10.0.0.5:2375': {} },
      programs: { '/usr/bin/docker': docker() }
    }
    expect((await detectRuntime(machine(base))).runtime).toMatchObject({ name: 'Colima', source: 'context' })
    expect((await detectRuntime(machine({ ...base, env: { PATH: '/usr/bin', DOCKER_HOST: 'tcp://10.0.0.5:2375' } }))).runtime).toMatchObject({ host: 'tcp://10.0.0.5:2375', source: 'DOCKER_HOST' })
  })

  it('reconhece o Rancher Desktop no modo containerd, sem a API do Docker', async () => {
    const r = await detectRuntime(
      machine({
        platform: 'linux',
        files: { '/opt/rancher-desktop': '', '/home/ana/.config/rancher-desktop/settings.json': JSON.stringify({ containerEngine: { name: 'containerd' } }) }
      })
    )
    expect(r.problem?.code).toBe('containerd')
    expect(r.problem?.hint).toContain('rdctl set --container-engine.name=moby')
    expect(r.installed).toEqual([{ name: 'Rancher Desktop', engine: 'containerd' }])
  })

  it('diz "instalado e parado" e "nada instalado" sem confundir', async () => {
    expect((await detectRuntime(machine({ platform: 'darwin', files: { '/Applications/Docker.app': '' } }))).problem?.code).toBe('stopped')
    expect((await detectRuntime(machine({}))).problem?.code).toBe('no-runtime')
  })

  it('acusa o docker sem compose e o runtime sem o programa docker', async () => {
    const hosts = { 'unix:///var/run/docker.sock': {} }
    expect((await detectRuntime(machine({ hosts, programs: { '/usr/bin/docker': docker(null) } }))).problem?.code).toBe('no-compose')
    expect((await detectRuntime(machine({ hosts }))).problem?.code).toBe('no-cli')
  })

  it('procura o docker fora do PATH do app (Finder) e tira o DOCKER_CONTEXT', () => {
    expect(cliCandidates('darwin', '/Users/ana', { PATH: '/usr/bin' })).toContain('/Applications/Docker.app/Contents/Resources/bin/docker')
    expect(dockerEnv({ DOCKER_CONTEXT: 'x', A: '1' }, 'unix:///s')).toEqual({ A: '1', DOCKER_HOST: 'unix:///s' })
  })
})

describe('checkCompose', () => {
  it('aceita o Compose do modo local do VVBuilder', () => {
    const r = checkCompose(COMPOSE, SPEC)
    expect(r.errors).toEqual([])
    expect(r.services).toEqual(['db', 'orchestrator', 'worker'])
  })

  it.each([
    ['imagem fora do manifesto', COMPOSE.replace('pg16-trixie', 'latest'), 'não está no manifesto'],
    ['build', COMPOSE.replace('  orchestrator:\n', '  orchestrator:\n    build: ./orchestrator\n'), 'build não é aceito'],
    ['caminho da máquina', COMPOSE.replace('worker-data:/data', '/home:/data'), 'só o socket do Docker'],
    ['caminho relativo', COMPOSE.replace('worker-data:/data', './segredos:/data'), 'só o socket do Docker'],
    ['bind longo', COMPOSE.replace('      - worker-data:/data', '      - { type: bind, source: /etc, target: /x }'), 'só o socket do Docker'],
    ['privileged', COMPOSE.replace('  worker:\n', '  worker:\n    privileged: true\n'), 'privileged'],
    ['rede do host', COMPOSE.replace('  worker:\n', '  worker:\n    network_mode: host\n'), 'network_mode'],
    ['env_file', COMPOSE.replace('  worker:\n', '  worker:\n    env_file: ~/.aws/credentials\n'), 'env_file'],
    ['nome de outro projeto', COMPOSE.replace('name: vvbuilder-local', 'name: outro'), 'não é o projeto'],
    ['include', `include:\n  - ../x.yml\n${COMPOSE}`, 'include']
  ])('recusa %s', (_what, text, message) => {
    expect(checkCompose(text, SPEC).errors.join('\n')).toContain(message)
  })

  it('recusa YAML inválido e a porta do manifesto que o arquivo não usa', () => {
    expect(checkCompose('services: [', SPEC).errors[0]).toContain('YAML')
    expect(checkCompose(COMPOSE, { ...SPEC, port: { variable: 'OUTRA', default: 9000 } }).errors.join()).toContain('OUTRA')
  })
})

describe('buildEnv', () => {
  it('gera os segredos uma vez e não troca o que existe', () => {
    let n = 0
    const first = buildEnv('', SPEC, { port: 8091 }, () => `s${++n}`)
    expect(first.generated).toEqual(['POSTGRES_PASSWORD', 'WORKER_TOKEN'])
    const again = buildEnv(first.text + 'ANTHROPIC_API_KEY=minha\n', SPEC, { socketGroup: '998' }, () => 'novo')
    expect(again.generated).toEqual([])
    expect(Object.fromEntries(parseEnv(again.text))).toEqual({ POSTGRES_PASSWORD: 's1', WORKER_TOKEN: 's2', VVBUILDER_PORT: '8091', ANTHROPIC_API_KEY: 'minha', DOCKER_GID: '998' })
  })
})

describe('parsePs', () => {
  it('lê um JSON por linha e a lista do compose antigo', () => {
    const lines = '{"Service":"db","State":"running","Health":"healthy"}\n{"Service":"worker","State":"exited"}'
    expect(parsePs(lines)).toEqual([{ name: 'db', state: 'running', health: 'healthy' }, { name: 'worker', state: 'exited' }])
    expect(parsePs('[{"Service":"db","State":"running"}]')).toEqual([{ name: 'db', state: 'running' }])
    expect(parsePs('')).toEqual([])
  })

  it('traz a imagem e marca a que não é mais do manifesto (plugin atualizado, pilha na versão anterior)', () => {
    const ps = parsePs('{"Service":"worker","State":"running","Image":"ghcr.io/x/worker:v0.16.0"}\n{"Service":"db","State":"running","Image":"pgvector/pgvector:pg16"}')
    expect(ps[0]).toEqual({ name: 'worker', state: 'running', image: 'ghcr.io/x/worker:v0.16.0' })
    expect(marcarAntigas(ps, ['ghcr.io/x/worker:v0.17.1', 'pgvector/pgvector:pg16'])).toEqual([
      { name: 'worker', state: 'running', image: 'ghcr.io/x/worker:v0.16.0', outdated: true },
      { name: 'db', state: 'running', image: 'pgvector/pgvector:pg16' }
    ])
  })
})

describe('ContainerSetup', () => {
  let dir: string
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'vvpost-containers-'))
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  const report = { runtime: { name: 'Docker Desktop', host: 'unix:///var/run/docker.sock', source: 'default' as const, version: '27', os: 'Docker Desktop', arch: 'amd64' }, cli: { path: '/usr/bin/docker', compose: 'v2' }, installed: [], problem: null }

  function fake(options: { ps?: string; gid?: string; pullCode?: number; volumes?: string } = {}) {
    const calls: string[][] = []
    const exec: Exec = async (_file, args, env, onLine) => {
      calls.push(args)
      expect(env['DOCKER_HOST']).toBe('unix:///var/run/docker.sock')
      if (args.includes('ps')) return { code: 0, stdout: options.ps ?? '' }
      if (args[0] === 'volume' && args[1] === 'ls') return { code: 0, stdout: options.volumes ?? '' }
      if (args[0] === 'run') return { code: 0, stdout: `${options.gid ?? '998'}\n` }
      if (args.includes('pull')) {
        const env = await readFile(join(dir, 'vvbuilder-local', '.env'), 'utf8')
        onLine?.(`\u001b[32mPulling worker\u001b[0m ${parseEnv(env).get('WORKER_TOKEN')}`)
        return { code: options.pullCode ?? 0, stdout: '' }
      }
      return { code: 0, stdout: '' }
    }
    return { calls, exec }
  }

  it('sobe: grava o Compose e o .env (600), escolhe a porta livre, lê o grupo do socket e esconde os segredos do log', async () => {
    const { calls, exec } = fake()
    const setup = new ContainerSetup({ stateDir: dir, detect: async () => report, exec, portFree: async (p) => p !== 8090, env: {} })
    await setup.up(SPEC, COMPOSE)
    const op = await setup.settle('vvbuilder-local')
    expect(op).toMatchObject({ kind: 'up', running: false })
    expect(op?.error).toBeUndefined()
    const envFile = join(dir, 'vvbuilder-local', '.env')
    const env = parseEnv(await readFile(envFile, 'utf8'))
    expect(env.get('VVBUILDER_PORT')).toBe('8091')
    expect(env.get('DOCKER_GID')).toBe('998')
    expect(env.get('WORKER_TOKEN')).toMatch(/^[0-9a-f]{64}$/)
    if (process.platform !== 'win32') expect((await stat(envFile)).mode & 0o777).toBe(0o600)
    expect(await readFile(join(dir, 'vvbuilder-local', 'compose.yml'), 'utf8')).toBe(COMPOSE)
    expect(op?.lines.join('\n')).toContain('Pulling worker ***')
    expect(op?.lines.join('\n')).not.toContain(env.get('WORKER_TOKEN'))
    const base = ['compose', '-p', 'vvbuilder-local', '-f', join(dir, 'vvbuilder-local', 'compose.yml'), '--env-file', envFile]
    expect(calls).toContainEqual([...base, 'pull'])
    expect(calls).toContainEqual(['run', '--rm', '--entrypoint', 'stat', '-v', '/var/run/docker.sock:/vvpost.sock', SPEC.socketGroup!.image, '-c', '%g', '/vvpost.sock'])
    expect(calls.at(-1)).toEqual([...base, 'up', '-d', '--remove-orphans'])
    const status = await setup.status(SPEC)
    expect(status).toMatchObject({ configured: true, port: 8091, url: 'http://127.0.0.1:8091' })
  })

  it('depois de subir, liga o conector sozinho com o endereço da porta (sem o segundo clique na página)', async () => {
    const { exec } = fake()
    const setup = new ContainerSetup({ stateDir: dir, detect: async () => report, exec, portFree: async () => true, env: {} })
    const seen: Array<string | null> = []
    await setup.up(SPEC, COMPOSE, [], async (status) => {
      seen.push(status.url)
      return 'Conector vvbuilder ligado nesta máquina.'
    })
    const op = await setup.settle('vvbuilder-local')
    expect(op?.error).toBeUndefined()
    expect(op?.step).toBe('pronto')
    expect(seen).toEqual(['http://127.0.0.1:8090'])
    expect(op?.lines.join('\n')).toContain('Conector vvbuilder ligado nesta máquina.')
  })

  it('se ligar o conector falha, a subida fica de pé e a falha vai para o log', async () => {
    const { exec } = fake()
    const setup = new ContainerSetup({ stateDir: dir, detect: async () => report, exec, portFree: async () => true, env: {} })
    await setup.up(SPEC, COMPOSE, [], async () => {
      throw new Error('sem workspace')
    })
    const op = await setup.settle('vvbuilder-local')
    expect(op?.error).toBeUndefined()
    expect(op?.lines.join('\n')).toContain('sem workspace')
  })

  it('se a subida falha, não tenta ligar o conector', async () => {
    const { exec } = fake({ pullCode: 1 })
    const setup = new ContainerSetup({ stateDir: dir, detect: async () => report, exec, portFree: async () => true, env: {} })
    let called = false
    await setup.up(SPEC, COMPOSE, [], async () => {
      called = true
      return null
    })
    expect((await setup.settle('vvbuilder-local'))?.error).toBeTruthy()
    expect(called).toBe(false)
  })

  it('numa pasta de dados própria, o projeto Compose leva o sufixo e não toca a pilha da instalação padrão', async () => {
    const { calls, exec } = fake()
    const setup = new ContainerSetup({ stateDir: dir, detect: async () => report, exec, env: {}, suffix: 'abc123' })
    expect(setup.name(SPEC)).toBe('vvbuilder-local-abc123')
    await mkdir(join(dir, 'vvbuilder-local-abc123'), { recursive: true })
    await writeFile(join(dir, 'vvbuilder-local-abc123', '.env'), 'VVBUILDER_PORT=8096\n')
    const status = await setup.status(SPEC, report)
    expect(status.project).toBe('vvbuilder-local-abc123')
    expect(calls.find((c) => c.includes('ps'))?.slice(0, 3)).toEqual(['compose', '-p', 'vvbuilder-local-abc123'])
    expect(new ContainerSetup({ stateDir: dir, detect: async () => report, exec, env: {} }).name(SPEC)).toBe('vvbuilder-local')
  })

  it('confere a fila depois do build e evita trocar o worker se surgir trabalho', async () => {
    const { exec, calls } = fake()
    const setup = new ContainerSetup({ stateDir: dir, detect: async () => report, exec, portFree: async () => true, env: {} })
    await setup.up(SPEC, COMPOSE, [], undefined, async () => { throw new Error('worker ocupado') })
    const op = await setup.settle('vvbuilder-local')
    expect(op?.error).toContain('worker ocupado')
    expect(calls.some(args => args.includes('pull'))).toBe(true)
    expect(calls.some(args => args.includes('up') || args.includes('stop') || args.includes('down'))).toBe(false)
  })

  it('subir de novo mantém os segredos e a porta do projeto que já roda', async () => {
    const { exec } = fake({ ps: '{"Service":"orchestrator","State":"running"}' })
    const setup = new ContainerSetup({ stateDir: dir, detect: async () => report, exec, portFree: async () => false, env: {} })
    await mkdir(join(dir, 'vvbuilder-local'))
    await writeFile(join(dir, 'vvbuilder-local', '.env'), 'POSTGRES_PASSWORD=antiga\nWORKER_TOKEN=t\nVVBUILDER_PORT=8095\n')
    await setup.up(SPEC, COMPOSE)
    const op = await setup.settle('vvbuilder-local')
    expect(op?.error).toBeUndefined()
    const env = parseEnv(await readFile(join(dir, 'vvbuilder-local', '.env'), 'utf8'))
    expect([env.get('POSTGRES_PASSWORD'), env.get('VVBUILDER_PORT')]).toEqual(['antiga', '8095'])
  })

  it('não sobe sem runtime, com o Compose recusado ou com outra operação em andamento', async () => {
    const { calls, exec } = fake()
    const none = new ContainerSetup({ stateDir: dir, detect: async () => ({ ...report, runtime: null, problem: { code: 'no-runtime' as const, message: 'nada' } }), exec, env: {} })
    await none.up(SPEC, COMPOSE)
    expect((await none.settle('vvbuilder-local'))?.error).toBe('nada')
    const setup = new ContainerSetup({ stateDir: dir, detect: async () => report, exec, portFree: async () => true, env: {} })
    await setup.up(SPEC, COMPOSE.replace('pg16-trixie', 'latest'))
    expect((await setup.settle('vvbuilder-local'))?.error).toContain('recusado')
    expect(calls.some((c) => c.includes('pull'))).toBe(false)
    const slow = new ContainerSetup({ stateDir: dir, detect: () => new Promise((r) => setTimeout(() => r(report), 50)), exec, portFree: async () => true, env: {} })
    await slow.up(SPEC, COMPOSE)
    await expect(slow.stop(SPEC)).rejects.toThrow('em andamento')
    await slow.settle('vvbuilder-local')
  })

  it('falha do pull vira o erro da operação; parar e remover usam o mesmo projeto, sem apagar volumes', async () => {
    const { calls, exec } = fake({ pullCode: 1 })
    const setup = new ContainerSetup({ stateDir: dir, detect: async () => report, exec, portFree: async () => true, env: {} })
    await setup.up(SPEC, COMPOSE)
    expect((await setup.settle('vvbuilder-local'))?.error).toContain('baixar as imagens')
    await setup.stop(SPEC)
    expect((await setup.settle('vvbuilder-local'))?.error).toBeUndefined()
    await setup.down(SPEC)
    expect((await setup.settle('vvbuilder-local'))?.error).toBeUndefined()
    const ops = calls.filter((c) => !c.includes('ps'))
    expect(ops.at(-2)?.slice(-1)).toEqual(['stop'])
    expect(ops.at(-1)?.slice(-2)).toEqual(['down', '--remove-orphans'])
    expect(calls.flat()).not.toContain('-v')
  })

  it('sem o .env e com os volumes de antes, não sobe com senhas novas; reset() apaga tudo e recomeça', async () => {
    const { calls, exec } = fake({ volumes: 'vvbuilder-local_pgdata\nvvbuilder-local_worker-data\n' })
    const setup = new ContainerSetup({ stateDir: dir, detect: async () => report, exec, portFree: async () => true, env: {} })
    await setup.up(SPEC, COMPOSE)
    const op = await setup.settle('vvbuilder-local')
    expect(op?.code).toBe('stale-volumes')
    expect(op?.error).toContain('vvbuilder-local_pgdata')
    expect(calls.some((c) => c.includes('pull'))).toBe(false)
    await setup.reset(SPEC)
    expect((await setup.settle('vvbuilder-local'))?.error).toBeUndefined()
    expect(calls.filter((c) => c[0] === 'volume' && c[1] === 'rm').map((c) => c[2])).toEqual(['vvbuilder-local_pgdata', 'vvbuilder-local_worker-data'])
  })

  describe('login das CLIs da máquina', () => {
    const LOGIN = {
      ...SPEC,
      login: {
        home: 'WORKER_LOGIN_HOME',
        agents: 'WORKER_LOGIN_CLI',
        options: [
          { id: 'claude-code', dir: '.claude', label: 'Claude Code' },
          { id: 'opencode', dir: '.local/share/opencode', label: 'OpenCode' },
          { id: 'codex', dir: '.codex', label: 'Codex' }
        ]
      }
    } satisfies PluginPageContainers
    const home = win32.join('C:\\', 'Users', 'ana')
    const found = new Set([join(home, '.claude'), join(home, '.local', 'share', 'opencode')])
    const make = () =>
      new ContainerSetup({ stateDir: dir, detect: async () => report, exec: fake().exec, portFree: async () => true, env: {}, home, exists: async (p) => found.has(p) })

    it('mostra o que achou na home e grava a escolha no .env, com a home como o Docker lê e sem os segredos', async () => {
      const setup = make()
      expect((await setup.status(LOGIN)).login).toEqual([
        { id: 'claude-code', label: 'Claude Code', found: true, chosen: false },
        { id: 'opencode', label: 'OpenCode', found: true, chosen: false },
        { id: 'codex', label: 'Codex', found: false, chosen: false }
      ])
      const status = await setup.login(LOGIN, ['claude-code', 'opencode'])
      expect(status.login?.filter((o) => o.chosen).map((o) => o.id)).toEqual(['claude-code', 'opencode'])
      const env = parseEnv(await readFile(join(dir, 'vvbuilder-local', '.env'), 'utf8'))
      expect(env.get('WORKER_LOGIN_HOME')).toBe('C:/Users/ana')
      expect(env.get('WORKER_LOGIN_CLI')).toBe('claude-code,opencode')
      // Os segredos nascem no primeiro up, depois de conferir os volumes de outra instalação.
      expect(env.has('POSTGRES_PASSWORD')).toBe(false)
    })

    it('regressão: o login escolhido antes do primeiro up não esconde os volumes de outra instalação', async () => {
      const { calls, exec } = fake({ volumes: 'vvbuilder-local_pgdata\n' })
      const setup = new ContainerSetup({ stateDir: dir, detect: async () => report, exec, portFree: async () => true, env: {}, home, exists: async (p) => found.has(p) })
      await setup.login(LOGIN, ['claude-code'])
      await setup.up(LOGIN, COMPOSE)
      const op = await setup.settle('vvbuilder-local')
      expect(op?.code).toBe('stale-volumes')
      expect(op?.error).toContain('vvbuilder-local_pgdata')
      expect(calls.some((c) => c.includes('pull'))).toBe(false)
    })

    it('recusa CLI sem login na máquina ou fora do manifesto, e a lista vazia desliga sem perder os segredos', async () => {
      const setup = make()
      await expect(setup.login(LOGIN, ['codex'])).rejects.toThrow(/Codex/)
      await expect(setup.login(LOGIN, ['gemini'])).rejects.toThrow(/gemini/)
      await setup.up(LOGIN, COMPOSE)
      expect((await setup.settle('vvbuilder-local'))?.error).toBeUndefined()
      await setup.login(LOGIN, ['claude-code'])
      const senha = parseEnv(await readFile(join(dir, 'vvbuilder-local', '.env'), 'utf8')).get('POSTGRES_PASSWORD')
      expect(senha).toMatch(/^[0-9a-f]{64}$/)
      const status = await setup.login(LOGIN, [])
      expect(status.login?.some((o) => o.chosen)).toBe(false)
      const env = parseEnv(await readFile(join(dir, 'vvbuilder-local', '.env'), 'utf8'))
      expect(env.has('WORKER_LOGIN_HOME')).toBe(false)
      expect(env.get('POSTGRES_PASSWORD')).toBe(senha)
    })

    it('sem login no manifesto, status não traz login e login() recusa', async () => {
      const setup = make()
      expect((await setup.status(SPEC)).login).toBeNull()
      await expect(setup.login(SPEC, ['claude-code'])).rejects.toThrow()
    })

    it('a home do Windows vira barras normais', () => {
      expect(dockerHome('C:\\Users\\ana\\')).toBe('C:/Users/ana')
      expect(dockerHome('/home/ana')).toBe('/home/ana')
    })
  })
})

describe('portFree', () => {
  it('a porta presa só em 127.0.0.1 (como o Docker Desktop prende no Windows) não está livre', async () => {
    const { createServer } = await import('node:net')
    const server = createServer()
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
    const port = (server.address() as { port: number }).port
    try {
      expect(await portFree(port)).toBe(false)
    } finally {
      await new Promise((r) => server.close(r))
    }
    expect(await portFree(port)).toBe(true)
  })
})
