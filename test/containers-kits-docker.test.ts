import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { PluginPageContainers } from '@vvpost/schemas'
import { detectRuntime, dockerEnv, dockerGet } from '../src/main/containers/runtime'
import { ContainerSetup, execFile } from '../src/main/containers/setup'

/**
 * Kits montados com um Docker de verdade (VVPOST_E2E_DOCKER_KITS=1): dois kits sobre o alpine, um deles com um contexto
 * construído à parte (FROM scratch), como o de PS1 do VVBuilder. Sobe, confere que o serviço roda a imagem montada com
 * os manifestos dos dois kits e a ferramenta do contexto, sobe de novo sem construir nada e remove.
 */
const on = process.env['VVPOST_E2E_DOCKER_KITS'] === '1'
const BASE = 'alpine:3.20'

describe.skipIf(!on)('kits com Docker de verdade', () => {
  it('monta os kits por cima da base e sobe com a imagem montada', { timeout: 600_000 }, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'vvpost-kits-docker-'))
    const project = `vvpost-kits-e2e-${process.pid}`
    const spec: PluginPageContainers = { project, compose: 'compose.yml', images: [BASE], kits: { base: BASE } }
    const compose = `name: ${project}\nservices:\n  app:\n    image: ${BASE}\n    command: ["sleep", "300"]\n    environment:\n      MINHA_IMAGEM: ${BASE}\n`
    const put = async (path: string, text: string) => {
      await mkdir(join(dir, 'repo', path, '..'), { recursive: true })
      await writeFile(join(dir, 'repo', path), text)
    }
    await put('kits/eco/kit.json', JSON.stringify({ id: 'eco', nome: 'Eco', ferramentas: { 'vv-eco': 'diz oi' } }))
    await put('kits/eco/vv-eco', '#!/bin/sh\necho oi\n')
    await put('kits/eco/Dockerfile', 'ARG KIT=nao\nFROM base AS kit-sim\nCOPY kits/eco/vv-eco /usr/local/bin/vv-eco\nRUN chmod +x /usr/local/bin/vv-eco\nCOPY kits/eco/kit.json /opt/vvbuilder-kits/eco/kit.json\nFROM base AS kit-nao\nFROM kit-${KIT}\n')
    await put('kits/pesado/kit.json', JSON.stringify({ id: 'pesado', nome: 'Pesado', build: { contextos: { ferramental: { dockerfile: 'toolchain.Dockerfile', target: 'kit' } } } }))
    await put('kits/pesado/toolchain.Dockerfile', 'FROM alpine:3.20 AS compila\nRUN mkdir -p /saida && echo compilado > /saida/ferramenta\nFROM scratch AS kit\nCOPY --from=compila /saida /ferramental\n')
    await put('kits/pesado/Dockerfile', 'FROM base\nCOPY --from=ferramental /ferramental /opt/pesado\nCOPY kits/pesado/kit.json /opt/vvbuilder-kits/pesado/kit.json\n')
    const { access } = await import('node:fs/promises')
    const detect = () =>
      detectRuntime({
        platform: process.platform,
        env: process.env,
        home: process.env['HOME'] ?? '/root',
        exists: (p) => access(p).then(() => true, () => false),
        readText: (p) => readFile(p, 'utf8').catch(() => null),
        get: (h, p) => dockerGet(h, p),
        run: async (f, a, e) => {
          const o = await execFile(f, a, e)
          return o.code === 0 ? o.stdout : null
        }
      })
    const report = await detect()
    expect(report.problem).toBeNull()
    const env = dockerEnv(process.env, report.runtime!.host)
    const docker = (...args: string[]) => execFile(report.cli!.path, args, env)
    const setup = new ContainerSetup({ stateDir: join(dir, 'state'), detect })
    try {
      await setup.kitsSource(spec, join(dir, 'repo'))
      await setup.kitsChoose(spec, ['eco', 'pesado'])
      await setup.up(spec, compose)
      const op = await setup.settle(project, 590_000)
      expect(op?.error, op?.lines.join('\n')).toBeUndefined()
      const kits = await setup.kits(spec)
      expect(kits.built).toEqual(['eco', 'pesado'])
      const ps = await docker('compose', '-p', project, '-f', join(dir, 'state', project, 'compose.yml'), '--env-file', join(dir, 'state', project, '.env'), 'exec', '-T', 'app', 'sh', '-c', 'vv-eco; cat /opt/pesado/ferramenta; ls /opt/vvbuilder-kits; echo $MINHA_IMAGEM')
      expect(ps.code).toBe(0)
      expect(ps.stdout.split('\n')).toEqual(expect.arrayContaining(['oi', 'compilado', 'eco', 'pesado', kits.image!]))
      const status = await setup.status(spec)
      expect(status.services.find((s) => s.name === 'app')).toMatchObject({ state: 'running', image: kits.image })
      expect(status.services.find((s) => s.name === 'app')?.outdated).toBeUndefined()

      await setup.up(spec, compose)
      const again = await setup.settle(project, 120_000)
      expect(again?.error).toBeUndefined()
      expect(again?.lines.filter((l) => l.endsWith('já montada') || l.endsWith('already built'))).toHaveLength(3)
    } finally {
      await setup.down(spec)
      await setup.settle(project, 120_000)
      const images = await docker('image', 'ls', '--format', '{{.Repository}}:{{.Tag}}', `vvpost-kits/${project}*`)
      for (const image of images.stdout.split('\n').filter(Boolean)) await docker('image', 'rm', '-f', image)
      await rm(dir, { recursive: true, force: true })
    }
  })
})
