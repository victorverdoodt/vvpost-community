import { existsSync } from 'node:fs'
import { cp, mkdir, readdir, writeFile } from 'node:fs/promises'
import type { Server } from 'node:http'
import { join } from 'node:path'
import type { Locale } from '@shared/locale'
import { t } from '../i18n'

/**
 * O projeto de demonstração como quarta porta da tela inicial (auditoria de experiência, P1): o
 * instalador leva `examples/demo-workspace` (e a versão em inglês) em resources/demo, o app copia a
 * pasta para Documentos/VVPost, preenche o segredo de Development e sobe a API de mentira na porta
 * 4010, só em loopback, enquanto o projeto de demonstração estiver aberto.
 *
 * A cópia leva a marca `.vvpost/demo.json`: é por ela que o app reconhece o projeto ao reabrir
 * (depois de reiniciar o app, ou pelo Abrir pasta) e sobe a API de novo. Uma pasta com o nome da
 * demonstração e sem a marca nunca é sobrescrita: a cópia vai para o nome seguinte.
 */

export const DEMO_MARKER = join('.vvpost', 'demo.json')
export const DEMO_PORT = 4010
/** O segredo que a API de mentira aceita; é público, está no README do projeto. */
export const DEMO_SECRET = { environmentId: 'env.dev', variable: 'CLIENT_SECRET', value: 'demo-secret' }

// O nome da pasta segue o idioma do projeto copiado (o `locale` passado), não o do t().
const FOLDER: Record<Locale, string> = { 'pt-BR': 'Projeto de demonstração', en: 'Demo project' } // i18n-ignore: nome da pasta

/** A pasta do projeto que vem com o app: resources/demo/<idioma> no instalado, examples/ no código. */
export function demoSource(locale: Locale, base: { packaged: boolean; resourcesPath: string; appPath: string }): string {
  if (base.packaged) return join(base.resourcesPath, 'demo', locale === 'en' ? 'en' : 'pt-BR')
  return join(base.appPath, 'examples', locale === 'en' ? 'demo-workspace-en' : 'demo-workspace')
}

export const isDemoProject = (dir: string): boolean => existsSync(join(dir, DEMO_MARKER))

/**
 * A cópia em `<parent>/<nome>`: a que já tem a marca é reaberta como está (o que a pessoa mudou
 * fica); uma pasta de outra coisa com o mesmo nome leva ao nome seguinte ("… 2", "… 3").
 */
export async function ensureDemoCopy(source: string, parent: string, locale: Locale): Promise<{ dir: string; created: boolean }> {
  if (!existsSync(join(source, 'vvpost.docs.json'))) throw new Error(t('O projeto de demonstração não está em {path}: reinstale o VVPost.', { path: source }))
  const name = FOLDER[locale] ?? FOLDER['pt-BR']
  for (let n = 1; n < 100; n++) {
    const dir = join(parent, n === 1 ? name : `${name} ${n}`)
    if (isDemoProject(dir)) return { dir, created: false }
    if (existsSync(dir) && (await readdir(dir)).length > 0) continue
    // A pasta está vazia ou não existe: nada a sobrescrever.
    await cp(source, dir, { recursive: true, force: false })
    await mkdir(join(dir, '.vvpost'), { recursive: true })
    await writeFile(join(dir, DEMO_MARKER), `${JSON.stringify({ api: `http://127.0.0.1:${DEMO_PORT}` }, null, 2)}\n`)
    // O segredo vai para o cofre local; o .gitignore é o mesmo dos modelos de projeto novo.
    await writeFile(join(dir, '.gitignore'), '.vvpost/secrets.local.json\n')
    return { dir, created: true }
  }
  throw new Error(t('Não há pasta livre para o projeto de demonstração em {path}.', { path: parent }))
}

/** started: o app subiu agora; running: já respondia (o app ou `node scripts/demo-server.mjs`); busy: outra coisa na porta. */
export type DemoApiState = 'started' | 'running' | 'busy'

let server: Server | null = null

/** Uma API de mentira na porta responde ao token com o segredo da demonstração. */
async function answersLikeDemo(port: number): Promise<boolean> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/oauth/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: `grant_type=client_credentials&client_id=vvpost-demo&client_secret=${DEMO_SECRET.value}`,
      signal: AbortSignal.timeout(1500)
    })
    const body = (await res.json()) as { access_token?: unknown }
    return res.ok && body.access_token === 'demo-access-token'
  } catch {
    return false
  }
}

export async function startDemoApi(port = DEMO_PORT): Promise<DemoApiState> {
  if (server) return 'running'
  const { demoServer } = await import('./demo-api.mjs')
  const next = demoServer()
  const outcome = await new Promise<'started' | 'in-use'>((resolve, reject) => {
    next.once('error', (err: NodeJS.ErrnoException) => (err.code === 'EADDRINUSE' ? resolve('in-use') : reject(err)))
    next.listen(port, '127.0.0.1', () => resolve('started'))
  })
  if (outcome === 'started') {
    server = next
    // Não segura o processo: o CLI e os testes saem sem esperar a API.
    next.unref()
    return 'started'
  }
  return (await answersLikeDemo(port)) ? 'running' : 'busy'
}

export async function stopDemoApi(): Promise<void> {
  const running = server
  server = null
  if (!running) return
  running.closeAllConnections()
  await new Promise<void>((resolve) => running.close(() => resolve()))
}

export const demoApiRunning = (): boolean => server !== null

/** Segue o workspace aberto: o projeto de demonstração tem a API; qualquer outro, não. */
export async function followWorkspace(dir: string | null): Promise<DemoApiState | null> {
  if (dir && isDemoProject(dir)) return startDemoApi()
  await stopDemoApi()
  return null
}
