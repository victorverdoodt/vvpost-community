import { rename as fsRename } from 'node:fs/promises'

/** Os erros com que o Windows recusa trocar um arquivo que outro processo abriu por um instante. */
const BUSY = new Set(['EPERM', 'EACCES', 'EBUSY'])

/**
 * Troca `target` pelo `tmp` já gravado (a gravação atômica de sempre). No Windows o rename por cima de um arquivo que
 * outro processo está lendo naquele instante (o antivírus, o indexador, o observador de arquivos do próprio app
 * relendo o que acabou de mudar) falha com EPERM, EACCES ou EBUSY, e a edição voltava como erro. Ali tenta de novo
 * por até ~2 s, com espera crescente; qualquer outro erro, ou outro sistema, sai na hora.
 */
export async function replaceFile(
  tmp: string,
  target: string,
  options: { platform?: NodeJS.Platform; rename?: (from: string, to: string) => Promise<void>; delays?: readonly number[] } = {}
): Promise<void> {
  const rename = options.rename ?? fsRename
  const delays = (options.platform ?? process.platform) === 'win32' ? (options.delays ?? [20, 50, 100, 200, 400, 600, 800]) : []
  for (let attempt = 0; ; attempt++) {
    try {
      return await rename(tmp, target)
    } catch (err) {
      const delay = delays[attempt]
      if (delay === undefined || !BUSY.has((err as NodeJS.ErrnoException).code ?? '')) throw err
      await new Promise((resolve) => setTimeout(resolve, delay))
    }
  }
}
