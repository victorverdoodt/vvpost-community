#!/usr/bin/env node
// API de mentira do projeto de demonstração (examples/demo-workspace). O servidor fica em
// src/main/demo/demo-api.mjs, o mesmo que o app sobe ao abrir o projeto de demonstração.
// Uso: node scripts/demo-server.mjs [porta]   (padrão 4010)
import { demoServer } from '../src/main/demo/demo-api.mjs'

export { demoServer }

const port = Number(process.argv[2] ?? process.env.PORT ?? 4010)

if (import.meta.url === `file://${process.argv[1]}`) {
  demoServer().listen(port, '127.0.0.1', () => console.log(`API de demonstração em http://127.0.0.1:${port}`))
}
