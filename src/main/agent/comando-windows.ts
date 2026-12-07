/**
 * Como o `rodar` executa um argv no Windows sem que o cmd.exe reinterprete os argumentos.
 *
 * Com `shell: true` o Node junta o argv com espaço e sem aspas: `curl -H "Authorization: Token abc" "http://x/a?l=1&o=0"`
 * chegava ao curl como `Authorization:`, `Token`, `abc`, `http://x/a?l=1` e o cmd ainda tentava rodar `o=0`. Aqui o
 * executável é achado pelo PATH e pelo PATHEXT: `.exe`/`.com` rodam direto (sem shell); `.cmd`/`.bat` (npm, npx, yarn)
 * vão por `cmd.exe /d /s /c` com cada argumento entre aspas e os metacaracteres escapados, como faz o cross-spawn.
 */
import { existsSync } from 'node:fs'
import { win32 } from 'node:path'

export interface ComandoWindows {
  cmd: string
  args: string[]
  /** windowsVerbatimArguments: o Node não cita de novo o que já foi citado aqui. */
  verbatim: boolean
}

const META = /([()\][%!^"`<>&|;, *?])/g

/**
 * Um argumento para o `cmd /s /c`: entre aspas, `"` e barras antes dele dobradas, metacaracteres com ^. O shim de
 * node_modules/.bin repassa por `%*`, que o cmd lê de novo: ali o ^ vai duas vezes (a mesma regra do cross-spawn).
 */
export function citarArgumento(arg: string, dobrar = false): string {
  let a = arg.replace(/(?=(\\+?)?)\1"/g, '$1$1\\"').replace(/(?=(\\+?)?)\1$/, '$1$1')
  a = `"${a}"`.replace(META, '^$1')
  return dobrar ? a.replace(META, '^$1') : a
}

const SHIM = /node_modules[\\/]\.bin[\\/][^\\/]+\.cmd$/i

const variavel = (env: NodeJS.ProcessEnv, nome: string): string | undefined => {
  const k = Object.keys(env).find((x) => x.toUpperCase() === nome)
  return k ? env[k] : undefined
}

/** O caminho do executável pelo PATH e PATHEXT, ou null. Nome com caminho ou extensão é procurado como está, antes. */
export function acharExecutavel(nome: string, env: NodeJS.ProcessEnv, cwd: string, existe: (p: string) => boolean = existsSync): string | null {
  const exts = (variavel(env, 'PATHEXT') ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)
  const comExt = (base: string) => [...(win32.extname(base) ? [base] : []), ...exts.map((e) => base + e.toLowerCase())]
  const temCaminho = /[\\/]/.test(nome)
  const pastas = temCaminho ? [''] : [cwd, ...(variavel(env, 'PATH') ?? '').split(';').filter(Boolean)]
  for (const pasta of pastas) {
    for (const c of comExt(pasta ? win32.join(pasta, nome) : win32.resolve(cwd, nome))) if (existe(c)) return c
  }
  return null
}

export function comandoWindows(argv: string[], env: NodeJS.ProcessEnv, cwd: string, existe: (p: string) => boolean = existsSync): ComandoWindows {
  const exe = acharExecutavel(argv[0]!, env, cwd, existe)
  if (exe && /\.(exe|com)$/i.test(exe)) return { cmd: exe, args: argv.slice(1), verbatim: false }
  // .cmd/.bat, ou não achado (o cmd dá a mensagem de "não é reconhecido").
  const alvo = (exe ?? argv[0]!).replace(META, '^$1')
  const linha = [alvo, ...argv.slice(1).map((a) => citarArgumento(a, !!exe && SHIM.test(exe)))].join(' ')
  return { cmd: variavel(env, 'COMSPEC') ?? 'cmd.exe', args: ['/d', '/s', '/c', `"${linha}"`], verbatim: true }
}
