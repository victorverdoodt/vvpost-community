// Uma stack RealWorld no ar: banco novo, construção, processo e a suíte hurl oficial contra ele. Usado pela
// homologação (o código original) e pela correção (o código que o agente deixou).
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { bancoPg, DEFINICOES } from './stacks.mjs'

export const portaLivre = () =>
  new Promise((ok, erro) => {
    const s = createServer()
    s.once('error', erro)
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address()
      s.close(() => ok(port))
    })
  })

let seq = 0
/** O contexto de uma subida: porta, banco só dela e segredo novo. `base` é a pasta temporária da rodada. */
export async function contexto(stack, base, cache) {
  const def = DEFINICOES[stack]
  const porta = await portaLivre()
  const nome = `rw_${stack}_${process.pid}_${Date.now().toString(36)}_${seq++}`
  const ctx = { porta, base, venv: join(cache, 'venv'), segredo: randomBytes(32).toString('hex'), arquivoBanco: join(base, `${nome}.sqlite`), urlBanco: null, nomeBanco: nome }
  if (def.banco === 'postgres') ctx.urlBanco = bancoPg(nome)
  ctx.env = def.ambiente(ctx)
  return ctx
}

/** Constrói o código em `dir`. Devolve { ok, erro } em vez de lançar: build quebrado é um resultado da rodada. */
export function construir(stack, dir, ctx) {
  try {
    DEFINICOES[stack].construir(dir, ctx)
    return { ok: true }
  } catch (e) {
    return { ok: false, erro: e.message.slice(-2500) }
  }
}

/** Sobe o app e espera o GET /api/tags responder. */
// A saída do app vai para um arquivo, não para um pipe: a suíte e a construção rodam com spawnSync, que para o laço
// de eventos, e um pipe cheio travaria o app no meio da suíte.
export async function subir(stack, dir, ctx, { log = join(ctx.base, `app-${ctx.porta}.log`) } = {}) {
  const s = DEFINICOES[stack].servir(dir, ctx)
  const fd = openSync(log, 'w')
  const p = spawn(s.cmd, s.args, { cwd: dir, env: { ...process.env, ...s.env }, stdio: ['ignore', fd, fd] })
  closeSync(fd)
  const saida = () => (existsSync(log) ? readFileSync(log, 'utf8').slice(-20_000) : '')
  const url = `http://127.0.0.1:${ctx.porta}`
  let pronto = false
  const vivo = () => p.exitCode === null && p.signalCode === null
  for (let i = 0; i < 600 && vivo(); i++) {
    try {
      const r = await fetch(`${url}/api/tags`)
      if (r.status < 500) {
        pronto = true
        break
      }
    } catch {
      // ainda subindo
    }
    await new Promise((ok) => setTimeout(ok, 250))
  }
  const fechar = async () => {
    if (vivo()) {
      await new Promise((ok) => {
        p.once('exit', ok)
        if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(p.pid), '/t', '/f'])
        else p.kill('SIGTERM')
        setTimeout(() => vivo() && p.kill('SIGKILL'), 10_000)
      })
    }
    if (ctx.urlBanco) {
      try {
        bancoPg(ctx.nomeBanco, { apagar: true })
      } catch {
        // o banco fica; não muda o resultado
      }
    }
  }
  return { url, pronto, fechar, saida }
}

const hurl = () => process.env.RW_HURL ?? 'hurl'

/**
 * A suíte hurl oficial contra `url`, cada requisição avaliada por si (`--continue-on-error`). Uma entrada passa quando
 * foi enviada e todas as asserções dela passaram. Devolve as chaves `arquivo:linha` das que passaram e o total.
 */
export function suite(suiteDir, url, pasta) {
  rmSync(pasta, { recursive: true, force: true })
  mkdirSync(pasta, { recursive: true })
  const arquivos = readdirSync(suiteDir).filter((f) => f.endsWith('.hurl')).sort().map((f) => join(suiteDir, f))
  const r = spawnSync(hurl(), ['--test', '--continue-on-error', '--jobs', '1', '--variable', `host=${url}`, '--variable', `uid=${Date.now()}${process.pid}`, '--report-json', pasta, ...arquivos], { encoding: 'utf8', timeout: 10 * 60_000 })
  const rel = join(pasta, 'report.json')
  if (!existsSync(rel)) throw new Error(`hurl não gerou o relatório: ${(r.error?.message ?? '') + (r.stderr ?? '').slice(-1500)}`)
  const relatorio = JSON.parse(readFileSync(rel, 'utf8'))
  const passaram = []
  let total = 0
  for (const f of relatorio) {
    const arq = f.filename.split(/[/\\]/).pop()
    for (const e of f.entries) {
      total++
      if (e.calls.length && e.asserts.length && e.asserts.every((a) => a.success)) passaram.push(`${arq}:${e.line}`)
    }
  }
  rmSync(join(pasta, 'store'), { recursive: true, force: true })
  return { passaram, total }
}
