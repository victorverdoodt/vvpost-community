// O Open Backend vem do repositório próprio (github.com/victorverdoodt/open-backend), instalado em node_modules pelo
// npm install. A bancada importa o TypeScript dele pelo jiti, módulo a módulo.
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..')
const SRC = join(RAIZ, 'node_modules', '@vvpost', 'open-backend', 'src')

/** Um módulo do @vvpost/open-backend (`notation`, `openapi`...), pelo jiti de quem chama. */
export async function openBackend(jiti, modulo) {
  const arquivo = join(SRC, `${modulo}.ts`)
  if (!existsSync(arquivo)) {
    throw new Error(`O @vvpost/open-backend não está em node_modules (${arquivo}): rode npm install na raiz do vvpost-community.`)
  }
  return jiti.import(arquivo)
}
