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
  // Os testes que montam workspace, Git e o CLI passam de 5 s com a suíte inteira em paralelo no Windows.
  test: { include: ['test/**/*.test.ts'], environment: 'node', setupFiles: ['test/setup-vault.ts', 'test/setup-extractors.ts'], testTimeout: 30_000 }
})
