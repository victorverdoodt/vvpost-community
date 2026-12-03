import { defineConfig } from 'vitest/config'

// Medida interna da documentação (bench/docs/README.md): roda só pedida, fora da suíte.
export default defineConfig({ test: { include: ['bench/docs/medir.bench.ts'], environment: 'node', testTimeout: 120_000 } })
