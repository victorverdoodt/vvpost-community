// Entrada do `out/main/agent.js` (cli.ts tem o uso).
import { principal } from './cli'

principal(process.argv.slice(2)).then(
  (c) => process.exit(c),
  (e) => {
    process.stderr.write(`${(e as Error).stack ?? e}\n`)
    process.exit(1)
  }
)
