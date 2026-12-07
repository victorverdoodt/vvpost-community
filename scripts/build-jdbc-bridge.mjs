#!/usr/bin/env node
/**
 * Compila a ponte JDBC (drivers/ponte-jdbc/VVPostJdbc.java) com `javac --release 11` e grava as classes,
 * em base64, em packages/core/src/database/jdbc-bridge.gen.ts: o app e o CLI levam a ponte sem pedir
 * um JDK na máquina da pessoa (o Java do DBeaver é só JRE). O SHA-256 da fonte vai junto: o teste
 * test/database-jdbc.test.ts falha se a fonte mudou e as classes não foram geradas de novo.
 *
 *   node scripts/build-jdbc-bridge.mjs           # precisa do javac 11 ou mais novo
 *   node scripts/build-jdbc-bridge.mjs --check   # só confere o hash da fonte
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const source = join(root, 'drivers', 'ponte-jdbc', 'VVPostJdbc.java')
const target = join(root, 'packages', 'core', 'src', 'database', 'jdbc-bridge.gen.ts')
const sha = createHash('sha256').update(readFileSync(source)).digest('hex')

if (process.argv.includes('--check')) {
  const current = /JDBC_BRIDGE_SOURCE_SHA256 = '([0-9a-f]{64})'/.exec(readFileSync(target, 'utf8'))?.[1]
  if (current !== sha) {
    console.error('a ponte JDBC mudou: rode node scripts/build-jdbc-bridge.mjs e commite o jdbc-bridge.gen.ts')
    process.exit(1)
  }
  console.log('ponte JDBC em dia')
  process.exit(0)
}

const out = mkdtempSync(join(tmpdir(), 'vvpost-ponte-'))
try {
  execFileSync('javac', ['--release', '11', '-encoding', 'UTF-8', '-d', out, source], { stdio: 'inherit' })
  const classes = readdirSync(out).filter((f) => f.endsWith('.class')).sort()
  const lines = classes.map((f) => `  ${JSON.stringify(f)}: '${readFileSync(join(out, f)).toString('base64')}'`)
  writeFileSync(
    target,
    `// Gerado por scripts/build-jdbc-bridge.mjs a partir de drivers/ponte-jdbc/VVPostJdbc.java. Não edite.\n` +
      `export const JDBC_BRIDGE_SOURCE_SHA256 = '${sha}'\n\n` +
      `/** As classes da ponte (javac --release 11), em base64. */\n` +
      `export const JDBC_BRIDGE_CLASSES: Readonly<Record<string, string>> = {\n${lines.join(',\n')}\n}\n`
  )
  console.log(`${classes.length} classe(s) em ${target}`)
} finally {
  rmSync(out, { recursive: true, force: true })
}
