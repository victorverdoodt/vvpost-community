import { existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { enclosingProjectDir, projectDir } from '@vvpost/core/projects'
import { isSecretFormat, SECRET_FORMATS } from '@vvpost/core/secret-gen'
import { inLocale } from './help-en'
import { t } from '../i18n'
import { workspaceFor } from './call'
import type { Io } from './index'

// i18n-ignore-next-line: a ajuda em inglês fica logo abaixo.
const HELP_PT = `Uso: vvpost secrets gen <ambiente> <VAR> [--format hex|base64url|password|uuid] [--size <n>] [--rotate]

Gera um valor aleatório e grava no cofre local, sem mostrar: para a chave que o próprio projeto define (assinatura
de JWT, token interno, senha do banco de dev) não travar o trabalho esperando alguém preencher. O agente usa pelo
MCP (vvpost_cli) do mesmo jeito.

Recusa variável que o ambiente não declara com "isSecret": true, ambiente protegido (produção), segredo que já tem
valor gravado pela pessoa e segredo que um conector manda para fora desta máquina (credencial de terceiro: a pessoa
grava com vvpost secrets set). O secrets list mostra o gerado como "gerado".

  --format <f>     hex (padrão), base64url, password ou uuid
  --size <n>       bytes de entropia em hex e base64url (padrão 32), caracteres em password (padrão 32)
  --rotate         troca um valor que o VVPost gerou antes (nunca o que a pessoa gravou)
  --workspace, --project, --json -   como nos outros comandos
`

// i18n-ignore-next-line: a ajuda em inglês.
const HELP_EN = `Usage: vvpost secrets gen <environment> <VAR> [--format hex|base64url|password|uuid] [--size <n>] [--rotate]

Generates a random value and saves it to the local vault without showing it: for keys the project itself defines
(JWT signing key, internal token, dev database password), so work doesn't stall waiting for someone to fill them
in. The agent uses it through the MCP (vvpost_cli) the same way.

Refuses a variable the environment doesn't declare with "isSecret": true, a protected (production) environment,
a secret that already has a value saved by a person, and a secret a connector sends off this machine (a third
party's credential: the person saves it with vvpost secrets set). secrets list shows it as "generated".

  --format <f>     hex (default), base64url, password or uuid
  --size <n>       bytes of entropy for hex and base64url (default 32), characters for password (default 32)
  --rotate         replaces a value VVPost generated before (never one a person saved)
  --workspace, --project, --json -   as in the other commands
`

export const secretsGenHelp = (): string => inLocale(HELP_PT, HELP_EN)

const OPTIONS = {
  workspace: { type: 'string' },
  project: { type: 'string' },
  format: { type: 'string' },
  size: { type: 'string' },
  rotate: { type: 'boolean' },
  json: { type: 'string' },
  help: { type: 'boolean', short: 'h' }
} as const

export async function secretsGenCommand(argv: string[], io: Io): Promise<number> {
  let parsed
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true })
  } catch (err) {
    io.stderr(`vvpost secrets gen: ${(err as Error).message}\n`)
    return 2
  }
  const { values, positionals } = parsed
  if (values.help) {
    io.stdout(secretsGenHelp())
    return 0
  }
  if (positionals.length !== 2) {
    io.stderr(`vvpost secrets gen: ${t('use vvpost secrets gen <ambiente> <VAR> [--format hex|base64url|password|uuid]')}\n`)
    return 2
  }
  const [envId, variable] = positionals as [string, string]
  const format = values.format ?? 'hex'
  if (!isSecretFormat(format)) {
    io.stderr(`vvpost secrets gen: ${t('--format é um de {formats}', { formats: SECRET_FORMATS.join(', ') })}\n`)
    return 2
  }
  const size = values.size === undefined ? undefined : Number(values.size)

  // A mesma pasta que o vvpost secrets set resolve: o cofre é por pasta.
  const folder = resolve(io.cwd, values.workspace ?? io.env['VVPOST_WORKSPACE'] ?? '.')
  if (!existsSync(folder) || !statSync(folder).isDirectory()) {
    io.stderr(`vvpost secrets gen: ${t('workspace não encontrado: {folder}', { folder })}\n`)
    return 2
  }
  let dir: string
  try {
    const base = values.workspace === undefined && io.env['VVPOST_WORKSPACE'] === undefined && !enclosingProjectDir(folder) ? workspaceFor(folder) : folder
    const projectId = values.project ?? io.env['VVPOST_PROJECT']
    dir = projectId ? projectDir(enclosingProjectDir(base) ?? base, projectId) : (enclosingProjectDir(base) ?? base)
  } catch (err) {
    io.stderr(`vvpost secrets gen: ${(err as Error).message}\n`)
    return 2
  }

  const [{ loadWorkspace }, { generateSecret, GenerateSecretError }] = await Promise.all([import('@vvpost/core/connectors/workspace'), import('../project/generated-secrets')])
  const ws = await loadWorkspace(dir)
  const vaultProblem = ws.issues.find((i) => /cofre|secrets\.local\.json/.test(i.file))
  if (vaultProblem) {
    io.stderr(`vvpost secrets gen: ${vaultProblem.message}\n`)
    return 2
  }
  let result
  try {
    result = await generateSecret(ws, { environmentId: envId, variable, format, ...(size !== undefined && { size }), ...(values.rotate && { rotate: true }) })
  } catch (err) {
    if (!(err instanceof GenerateSecretError)) throw err
    io.stderr(`vvpost secrets gen: ${err.message}\n`)
    return 2
  }
  if (values.json === '-') {
    io.stdout(`${JSON.stringify({ ...result, generated: true }, null, 2)}\n`)
    return 0
  }
  io.stdout(
    `${envId}/${variable}: ${result.rotated ? t('novo valor gerado no cofre local ({format}, {length} caracteres)', { format, length: result.length }) : t('gerado no cofre local ({format}, {length} caracteres)', { format, length: result.length })}\n`
  )
  return 0
}
