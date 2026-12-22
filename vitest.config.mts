import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: [
      { find: '@shared', replacement: resolve(dirname(fileURLToPath(import.meta.url)), 'src/shared') },
      // Os extratores ficam fora do núcleo (packages/extractors): a suíte os registra todos (test/setup-extractors.ts).
      { find: /^@vvpost\/extractors$/, replacement: resolve(dirname(fileURLToPath(import.meta.url)), 'packages/extractors/src/index.ts') },
      { find: /^@vvpost\/extractors\/(.*)$/, replacement: `${resolve(dirname(fileURLToPath(import.meta.url)), 'packages/extractors/src')}/$1.ts` }
    ]
  },
  // Os testes que montam workspace, Git e o CLI passam de 5 s com a suíte inteira em paralelo no Windows. Os hooks fazem
  // o mesmo trabalho (beforeEach que inicia um repositório Git) e ficam com o mesmo prazo: no padrão de 10 s, três
  // processos do git num beforeEach estouraram no runner do Windows (page-review, 22/12).
  // O @vvpost/open-backend vem do repositório próprio e entrega TypeScript: o Vitest transforma, em vez de deixar para o Node.
  test: { server: { deps: { inline: ['@vvpost/open-backend'] } }, include: ['test/**/*.test.ts'], environment: 'node', setupFiles: ['test/setup-git.ts', 'test/setup-vault.ts', 'test/setup-legacy-json.ts', 'test/setup-extractors.ts'], testTimeout: 30_000, hookTimeout: 30_000 }
})
