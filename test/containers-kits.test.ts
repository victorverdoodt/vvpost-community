import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'yaml'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { PluginPageContainers } from '@vvpost/schemas'
import { checkCompose } from '../src/main/containers/compose'
import { buildCause, hashKit, kitRepo, parseKit, planKits, scanKits, swapImage } from '../src/main/containers/kits'
import { ContainerSetup, type Exec } from '../src/main/containers/setup'
import { kitsCommand } from '../src/main/cli/plugin-containers'
import type { PluginPageEntry } from '@vvpost/core/plugins/manager'

const WORKER = 'ghcr.io/victorverdoodt/vvbuilder-worker:v0.19.1'
const ORQ = 'ghcr.io/victorverdoodt/vvbuilder-orchestrator:v0.19.1'

const SPEC: PluginPageContainers = {
  project: 'vvbuilder-local',
  compose: 'setup/compose.yml',
  images: [ORQ, WORKER],
  secrets: ['WORKER_TOKEN'],
  kits: { base: WORKER }
}

const COMPOSE = `name: vvbuilder-local
services:
  orchestrator:
    image: ${ORQ}
    environment:
      VVBUILDER_WORKER_IMAGE: ${WORKER}
  worker:
    image: ${WORKER}
    environment:
      WORKER_TOKEN: \${WORKER_TOKEN:?}
      VVBUILDER_SANDBOX_IMAGE: ${WORKER}
    volumes:
      - worker-data:/data
      - /var/run/docker.sock:/var/run/docker.sock
volumes:
  worker-data:
`

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'vvpost-kits-'))
})
afterEach(() => rm(dir, { recursive: true, force: true }))

/** Uma pasta de kits como a do vvbuilder: kits/<id>/kit.json e Dockerfile, o de PS1 com o ferramental à parte. */
async function kitsRepo(root = join(dir, 'repo')) {
  const put = async (path: string, text: string) => {
    await mkdir(join(root, path, '..'), { recursive: true })
    await writeFile(join(root, path), text)
  }
  await put('kits/video/kit.json', JSON.stringify({ id: 'video', nome: 'Kit de vídeo', versao: '1.0.0', descricao: 'Remotion e ffmpeg', ferramentas: { ffmpeg: 'converte', 'nome com espaço': 'fora' } }))
  await put('kits/video/Dockerfile', 'ARG KIT=nao\nFROM base AS kit-sim\n')
  await put('kits/video/vv-falar', '#!/bin/sh\n')
  await put('kits/ps1/kit.json', JSON.stringify({ id: 'ps1', nome: 'Kit de PS1', ferramentas: { 'pcsx-redux': 'o emulador' }, build: { contextos: { ps1: { dockerfile: 'toolchain.Dockerfile', target: 'kit' } } } }))
  await put('kits/ps1/Dockerfile', 'FROM base AS kit-sim\nCOPY --from=ps1 /ghidra /opt/ghidra\n')
  await put('kits/ps1/toolchain.Dockerfile', 'FROM scratch AS kit\n')
  await put('kits/torto/kit.json', JSON.stringify({ id: 'outro' }))
  await put('kits/torto/Dockerfile', 'FROM base\n')
  await put('kits/sem-docker/kit.json', JSON.stringify({ id: 'sem-docker' }))
  await put('kits/fora/kit.json', JSON.stringify({ id: 'fora', build: { contextos: { x: { dockerfile: '../../etc/Dockerfile' } } } }))
  await put('kits/fora/Dockerfile', 'FROM base\n')
  return root
}

describe('kits da imagem', () => {
  it('lê a pasta com kits/ ou a própria kits/, com as regras do worker, e diz o que recusou', async () => {
    const root = await kitsRepo()
    const scan = await scanKits(root)
    expect(scan.root).toBe(root)
    expect(scan.kits.map((k) => k.id)).toEqual(['ps1', 'video'])
    expect(scan.kits.find((k) => k.id === 'video')).toMatchObject({ name: 'Kit de vídeo', version: '1.0.0', tools: ['ffmpeg'], contexts: [] })
    expect(scan.kits.find((k) => k.id === 'ps1')?.contexts).toEqual([{ name: 'ps1', dockerfile: 'toolchain.Dockerfile', target: 'kit' }])
    expect(scan.problems.join('\n')).toMatch(/torto: .*outro/)
    expect(scan.problems.join('\n')).toMatch(/sem-docker: .*Dockerfile/)
    expect(scan.problems.join('\n')).toMatch(/fora: .*dentro da pasta do kit/)
    expect((await scanKits(join(root, 'kits'))).root).toBe(root)
    expect(await scanKits(join(dir, 'nada'))).toMatchObject({ root: null, kits: [] })
    expect(parseKit('x', '{')).toMatch(/JSON/)
  })

  it('monta em ordem de id, cada kit sobre o anterior, e o ferramental só muda com o próprio Dockerfile', async () => {
    const root = await kitsRepo()
    const { kits } = await scanKits(root)
    const ps1 = kits.find((k) => k.id === 'ps1')!
    const video = kits.find((k) => k.id === 'video')!
    const plan = planKits('vvbuilder-local', WORKER, [
      { kit: video, root, hash: 'v1' },
      { kit: ps1, root, hash: 'p1', contextHashes: { ps1: 't1' } }
    ])
    expect(plan.steps.map((s) => [s.kit, s.context])).toEqual([['ps1', 'ps1'], ['ps1', null], ['video', null]])
    const [tool, layer1, layer2] = plan.steps
    expect(tool!.args).toEqual(['build', '-t', tool!.tag, '-f', join(root, 'kits', 'ps1', 'toolchain.Dockerfile'), '--target', 'kit', join(root, 'kits', 'ps1')])
    expect(layer1!.args).toContain(`base=docker-image://${WORKER}`)
    expect(layer1!.args).toContain(`ps1=docker-image://${tool!.tag}`)
    expect(layer1!.args).toEqual(expect.arrayContaining(['--build-arg', 'KIT=sim']))
    expect(layer1!.args.at(-1)).toBe(root)
    expect(layer2!.args).toContain(`base=docker-image://${layer1!.tag}`)
    expect(plan.image).toBe(layer2!.tag)
    expect(plan.image).toMatch(new RegExp(`^${kitRepo('vvbuilder-local')}:[a-f0-9]{16}$`))
    // Outro arquivo do kit de PS1: a camada muda, o ferramental (horas de compilação) não.
    const again = planKits('vvbuilder-local', WORKER, [{ kit: video, root, hash: 'v1' }, { kit: ps1, root, hash: 'p2', contextHashes: { ps1: 't1' } }])
    expect(again.steps[0]!.tag).toBe(tool!.tag)
    expect(again.image).not.toBe(plan.image)
    // Outra base (plugin atualizado): outra imagem.
    expect(planKits('vvbuilder-local', ORQ, [{ kit: video, root, hash: 'v1' }]).image).not.toBe(planKits('vvbuilder-local', WORKER, [{ kit: video, root, hash: 'v1' }]).image)
    expect(await hashKit(root, 'video')).toMatch(/^[a-f0-9]{64}$/)
  })

  it('depende: a camada da ferramenta vem antes da do kit que a estende; fora da escolha ou em ciclo, erro', () => {
    const kit = (id: string, depende?: string[]) => {
      const k = parseKit(id, JSON.stringify({ id, ...(depende && { depende }) }))
      if (typeof k === 'string') throw new Error(k)
      return { kit: k, root: '/k', hash: id }
    }
    expect(kit('ps1', ['re']).kit.depends).toEqual(['re'])
    expect(parseKit('ps1', JSON.stringify({ id: 'ps1', depende: ['ps1'] }))).toMatch(/depende/)
    expect(parseKit('ps1', JSON.stringify({ id: 'ps1', depende: 're' }))).toMatch(/depende/)
    // a-ps1 viria antes de re pela ordem de id; com depende, re vem antes.
    const plan = planKits('vvbuilder-local', WORKER, [kit('a-ps1', ['re']), kit('re'), kit('blender')])
    expect(plan.steps.map((s) => s.kit)).toEqual(['re', 'a-ps1', 'blender'])
    expect(() => planKits('vvbuilder-local', WORKER, [kit('a-ps1', ['re'])])).toThrow(/depende de re, que não está escolhido/)
    expect(() => planKits('vvbuilder-local', WORKER, [kit('x', ['y']), kit('y', ['x'])])).toThrow(/ciclo: x → y → x/)
  })

  it('a cópia do Compose troca a base no serviço e no sandbox dele, e deixa a imagem que outras máquinas baixam', () => {
    const doc = parse(swapImage(COMPOSE, WORKER, 'vvpost-kits/vvbuilder-local:0123456789abcdef'))
    expect(doc.services.worker.image).toBe('vvpost-kits/vvbuilder-local:0123456789abcdef')
    expect(doc.services.worker.environment.VVBUILDER_SANDBOX_IMAGE).toBe('vvpost-kits/vvbuilder-local:0123456789abcdef')
    expect(doc.services.worker.environment.WORKER_TOKEN).toBe('${WORKER_TOKEN:?}')
    expect(doc.services.orchestrator.environment.VVBUILDER_WORKER_IMAGE).toBe(WORKER)
  })

  it('o Compose precisa usar a base declarada, e ela precisa estar na lista', () => {
    expect(checkCompose(COMPOSE, SPEC).errors).toEqual([])
    expect(checkCompose(COMPOSE, { ...SPEC, kits: { base: 'outra:1' } }).errors.join('\n')).toMatch(/base dos kits/)
  })
})

describe('ContainerSetup com kits', () => {
  const report = { runtime: { name: 'Docker Desktop', host: 'unix:///var/run/docker.sock', source: 'default' as const, version: '27', os: 'Docker Desktop', arch: 'amd64' }, cli: { path: '/usr/bin/docker', compose: 'v2' }, installed: [], problem: null }

  function fake(built = new Set<string>()) {
    const calls: string[][] = []
    const exec: Exec = async (_file, args) => {
      calls.push(args)
      if (args[0] === 'image' && args[1] === 'inspect') return { code: built.has(args.at(-1)!) ? 0 : 1, stdout: '' }
      if (args[0] === 'build') {
        built.add(args[2]!)
        return { code: 0, stdout: '' }
      }
      if (args.includes('ps')) {
        // O worker roda a imagem que a cópia do Compose manda (o arquivo pode estar no meio da gravação da subida).
        const compose = parse(await readFile(args[args.indexOf('-f') + 1]!, 'utf8').catch(() => 'services: {}'))
        return { code: 0, stdout: JSON.stringify({ Service: 'worker', State: 'running', Image: compose?.services?.worker?.image ?? WORKER }) }
      }
      return { code: 0, stdout: '' }
    }
    return { calls, exec, built }
  }

  it('escolhe a pasta e os kits, monta na subida, sobe com a imagem montada e não monta de novo o que já existe', async () => {
    const root = await kitsRepo()
    const state = join(dir, 'state')
    const { calls, exec } = fake()
    const setup = new ContainerSetup({ stateDir: state, detect: async () => report, exec, env: {} })
    expect(await setup.kits(SPEC)).toMatchObject({ base: WORKER, source: null, available: [], chosen: [], image: null })
    await expect(setup.kitsChoose(SPEC, ['video'])).rejects.toThrow(/pasta/)
    await expect(setup.kitsSource(SPEC, join(dir, 'nada'))).rejects.toThrow(/kits\/<id>/)
    const listed = await setup.kitsSource(SPEC, root)
    expect(listed.available.map((k) => [k.id, k.chosen])).toEqual([['ps1', false], ['video', false]])
    await expect(setup.kitsChoose(SPEC, ['torto'])).rejects.toThrow(/não é um kit/)
    expect((await setup.kitsChoose(SPEC, ['video', 'ps1'])).chosen).toEqual(['ps1', 'video'])

    await setup.up(SPEC, COMPOSE)
    const op = await setup.settle('vvbuilder-local')
    expect(op?.error).toBeUndefined()
    const builds = calls.filter((c) => c[0] === 'build')
    expect(builds).toHaveLength(3)
    const pull = calls.findIndex((c) => c.includes('pull'))
    expect(pull).toBeLessThan(calls.indexOf(builds[0]!))
    const kits = await setup.kits(SPEC)
    expect(kits.built).toEqual(['ps1', 'video'])
    expect(kits.image).toMatch(/^vvpost-kits\/vvbuilder-local:[a-f0-9]{16}$/)
    const written = parse(await readFile(join(state, 'vvbuilder-local', 'compose.yml'), 'utf8'))
    expect(written.services.worker.image).toBe(kits.image)
    expect(calls.at(-1)).toContain('up')
    // A imagem montada conta como uma das do manifesto: o worker não aparece como "imagem antiga".
    const status = await setup.status(SPEC)
    expect(status.kitImage).toBe(kits.image)
    expect(status.services.find((s) => s.name === 'worker')?.outdated).toBeUndefined()

    calls.length = 0
    await setup.up(SPEC, COMPOSE)
    await setup.settle('vvbuilder-local')
    expect(calls.filter((c) => c[0] === 'build')).toEqual([])

    // Sem kits, a subida volta ao Compose como o plugin mandou.
    await setup.kitsChoose(SPEC, [])
    await setup.up(SPEC, COMPOSE)
    await setup.settle('vvbuilder-local')
    expect(await readFile(join(state, 'vvbuilder-local', 'compose.yml'), 'utf8')).toBe(COMPOSE)
    expect((await setup.kits(SPEC)).image).toBeNull()
  })

  it('a rede do build só entra por escolha explícita e pode ser retirada', async () => {
    const root = join(dir, 'network', 'kits')
    for (const id of ['build-network', 'outro-manual']) {
      const folder = join(root, id)
      await mkdir(folder, { recursive: true })
      await writeFile(join(folder, 'kit.json'), JSON.stringify({ id, nome: id, manual: id !== 'build-network' }))
      await writeFile(join(folder, 'Dockerfile'), 'ARG KIT=nao\nFROM base AS kit-sim\n')
    }
    const plugins = [{ pluginId: 'vvpost-vvbuilder', pluginName: 'VVBuilder', root }]
    const setup = new ContainerSetup({ stateDir: join(dir, 'state'), detect: async () => report, exec: fake().exec, env: {} })
    expect((await setup.kits(SPEC, plugins)).chosen).toEqual([])
    expect((await setup.kitsChoose(SPEC, ['build-network'], plugins)).chosen).toEqual(['build-network'])
    await setup.kitsChoose(SPEC, [], plugins)
    expect((await setup.kits(SPEC, plugins)).chosen).toEqual([])
  })

  it('os kits dos plugins instalados entram escolhidos sem pasta, cada um com a pasta do plugin como contexto, e o tirado não volta', async () => {
    const cli = join(dir, 'plugins', 'vvbuilder-cli-codex')
    await mkdir(join(cli, 'kits', 'cli-codex'), { recursive: true })
    await writeFile(join(cli, 'kits', 'cli-codex', 'kit.json'), JSON.stringify({ id: 'cli-codex', nome: 'Codex CLI', versao: '1.0.0' }))
    await writeFile(join(cli, 'kits', 'cli-codex', 'Dockerfile'), 'ARG KIT=nao\nFROM base AS kit-sim\n')
    const plugins = [{ pluginId: 'vvbuilder-cli-codex', pluginName: 'Codex CLI para o VVBuilder', root: join(cli, 'kits') }]
    const root = await kitsRepo()
    const state = join(dir, 'state')
    const { calls, exec } = fake()
    const setup = new ContainerSetup({ stateDir: state, detect: async () => report, exec, env: {} })
    const listed = await setup.kits(SPEC, plugins)
    expect(listed.available).toEqual([expect.objectContaining({ id: 'cli-codex', chosen: true, plugin: { id: 'vvbuilder-cli-codex', name: 'Codex CLI para o VVBuilder' } })])
    expect(listed.chosen).toEqual(['cli-codex'])
    // Com a pasta escolhida também: os dois juntos, cada camada com o contexto dela.
    await setup.kitsSource(SPEC, root, plugins)
    expect((await setup.kitsChoose(SPEC, ['cli-codex', 'video'], plugins)).chosen).toEqual(['cli-codex', 'video'])
    await setup.up(SPEC, COMPOSE, plugins)
    expect((await setup.settle('vvbuilder-local'))?.error).toBeUndefined()
    const builds = calls.filter((c) => c[0] === 'build')
    expect(builds.map((b) => b.at(-1))).toEqual([cli, root])
    expect(builds[0]).toContain(join(cli, 'kits', 'cli-codex', 'Dockerfile'))
    expect((await setup.kits(SPEC, plugins)).built).toEqual(['cli-codex', 'video'])
    // Tirado pela pessoa, o kit do plugin fica fora mesmo com o plugin instalado.
    expect((await setup.kitsChoose(SPEC, ['video'], plugins)).chosen).toEqual(['video'])
    expect((await setup.kits(SPEC, plugins)).chosen).toEqual(['video'])
    // Desinstalado o plugin, o kit some da lista sem erro.
    expect((await setup.kits(SPEC, [])).available.map((k) => k.id)).toEqual(['ps1', 'video'])
  })

  it('build que falha vira o erro da subida, sem subir; sem kits no manifesto, tudo recusa', async () => {
    const root = await kitsRepo()
    const calls: string[][] = []
    const exec: Exec = async (_f, args) => {
      calls.push(args)
      return { code: args[0] === 'build' ? 1 : args[0] === 'image' ? 1 : 0, stdout: '' }
    }
    const setup = new ContainerSetup({ stateDir: join(dir, 'state'), detect: async () => report, exec, env: {} })
    await setup.kitsSource(SPEC, root)
    await setup.kitsChoose(SPEC, ['video'])
    await setup.up(SPEC, COMPOSE)
    const op = await setup.settle('vvbuilder-local')
    expect(op?.error).toMatch(/video/)
    expect(calls.some((c) => c.includes('up'))).toBe(false)
    const plain = { ...SPEC, kits: undefined }
    await expect(setup.kits(plain)).rejects.toThrow(/kits/)
    await expect(setup.kitsChoose(plain, [])).rejects.toThrow(/kits/)
  })

  it('regressão: o erro da montagem diz a causa (npm error), não só o fim do log com a pilha do Node', async () => {
    // O que a montagem do kit do Claude Code mostrou atrás de um proxy com inspeção de TLS: a causa ficava 20 linhas acima.
    const log = [
      '#7 [kit-sim 2/3] RUN node /opt/vvbuilder/instalar_cli.mjs /tmp/kit',
      '#7 71.12 npm error code SELF_SIGNED_CERT_IN_CHAIN',
      '#7 71.12 npm error errno SELF_SIGNED_CERT_IN_CHAIN',
      '#7 71.12 npm error request to https://registry.npmjs.org/@anthropic-ai%2fclaude-code failed, reason: self-signed certificate in certificate chain',
      '#7 71.12 npm error A complete log of this run can be found in: /root/.npm/_logs/x.log',
      '#7 71.13 Error: Command failed: npm install -g --no-audit --no-fund @anthropic-ai/claude-code@2.1.311',
      ...Array.from({ length: 30 }, (_, i) => `#7 71.13     at frame${i} (node:internal/errors:986:15)`),
      '#7 ERROR: process "/bin/sh -c node /opt/vvbuilder/instalar_cli.mjs /tmp/kit" did not complete successfully: exit code: 1',
      'ERROR: failed to build: failed to solve: process did not complete successfully: exit code: 1'
    ]
    expect(buildCause(log)).toEqual([
      'npm error code SELF_SIGNED_CERT_IN_CHAIN',
      'npm error errno SELF_SIGNED_CERT_IN_CHAIN',
      'npm error request to https://registry.npmjs.org/@anthropic-ai%2fclaude-code failed, reason: self-signed certificate in certificate chain'
    ])
    // Sem linha específica, fica o resumo do Docker; sem erro nenhum, nada.
    expect(buildCause(['#3 DONE', 'ERROR: failed to build: failed to solve: x'])).toEqual(['ERROR: failed to build: failed to solve: x'])
    expect(buildCause(['#3 DONE'])).toEqual([])

    const root = await kitsRepo()
    const exec: Exec = async (_f, args, _env, onLine) => {
      if (args[0] === 'build') for (const l of log) onLine?.(l)
      return { code: args[0] === 'build' ? 1 : args[0] === 'image' ? 1 : 0, stdout: '' }
    }
    const setup = new ContainerSetup({ stateDir: join(dir, 'state'), detect: async () => report, exec, env: {} })
    await setup.kitsSource(SPEC, root)
    await setup.kitsChoose(SPEC, ['video'])
    await setup.up(SPEC, COMPOSE)
    const op = await setup.settle('vvbuilder-local')
    expect(op?.error).toMatch(/Causa: npm error code SELF_SIGNED_CERT_IN_CHAIN/)
  })

  it('pelo terminal: vvpost <namespace> containers kits --source e --use', async () => {
    const root = await kitsRepo()
    const out: string[] = []
    const io = { stdout: (s: string) => out.push(s), stderr: (s: string) => out.push(s) }
    const page = { pluginId: 'vvpost-vvbuilder', id: 'console', title: 'VVBuilder', containers: SPEC } as unknown as PluginPageEntry
    const deps = { userData: join(dir, 'user'), env: {} }
    expect((await kitsCommand(page, { source: root, use: ['video'] }, io, deps, false)).kits?.chosen).toEqual(['video'])
    expect(out.join('')).toMatch(/\[x\] video/)
    expect(out.join('')).toMatch(/\[ \] ps1/)
    expect((await kitsCommand(page, { use: [] }, io, deps, true)).kits?.chosen).toEqual([])
    expect((await kitsCommand(page, { clear: true }, io, deps, true)).kits?.source).toBeNull()
    expect((await kitsCommand({ ...page, containers: { ...SPEC, kits: undefined } } as PluginPageEntry, {}, io, deps, false)).code).toBe(2)
  })
})
