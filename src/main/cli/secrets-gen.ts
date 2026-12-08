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
const HELP_PT = `Uso: vvpost secrets gen <ambiente> <VAR> [--format <receita>] [--size <n>] [--rotate]

Gera um valor aleatório e grava no cofre local, sem mostrar: para a chave que o próprio projeto define (assinatura
de JWT, token interno, senha do banco de dev) não travar o trabalho esperando alguém preencher. O agente usa pelo
MCP (vvpost_cli) do mesmo jeito.

Recusa variável que o ambiente não declara com "isSecret": true, ambiente protegido (produção), segredo que já tem
valor gravado pela pessoa e segredo que um conector manda para fora desta máquina (credencial de terceiro: a pessoa
grava com vvpost secrets set). O secrets list mostra o gerado como "gerado".

  --format <f>     a receita (padrão hex):
                     hex, base64url, base64     bytes aleatórios (--size 16 a 256, padrão 32)
                     password                   letras, dígitos e -_.~ (--size 16 a 128 caracteres, padrão 32)
                     uuid                       UUID v4
                     hmac-sha256|384|512        chave de HMAC/JWT HS* em base64url (--size em bytes, mínimo o do hash)
                     aes                        chave AES em base64 (--size 128, 192 ou 256 bits, padrão 256)
                     rsa                        chave privada RSA em PEM (--size 2048, 3072 ou 4096, padrão 3072)
                     ec                         chave privada EC em PEM (--size 256, 384 ou 521: P-256, P-384, P-521)
                     ed25519                    chave privada Ed25519 em PEM
                   Nas chaves privadas, a pública (não é segredo) sai na tela e no JSON, para quem verifica.
  --size <n>       o tamanho, na unidade da receita
  --rotate         troca um valor que o VVPost gerou antes (nunca o que a pessoa gravou)
  --workspace, --project, --json -   como nos outros comandos
`

// i18n-ignore-next-line: a ajuda em inglês.
const HELP_EN = `Usage: vvpost secrets gen <environment> <VAR> [--format <recipe>] [--size <n>] [--rotate]

Generates a random value and saves it to the local vault without showing it: for keys the project itself defines
(JWT signing key, internal token, dev database password), so work doesn't stall waiting for someone to fill them
in. The agent uses it through the MCP (vvpost_cli) the same way.

Refuses a variable the environment doesn't declare with "isSecret": true, a protected (production) environment,
a secret that already has a value saved by a person, and a secret a connector sends off this machine (a third
party's credential: the person saves it with vvpost secrets set). secrets list shows it as "generated".

  --format <f>     the recipe (default hex):
                     hex, base64url, base64     random bytes (--size 16 to 256, default 32)
                     password                   letters, digits and -_.~ (--size 16 to 128 characters, default 32)
                     uuid                       UUID v4
                     hmac-sha256|384|512        HMAC/JWT HS* key in base64url (--size in bytes, at least the hash's)
                     aes                        AES key in base64 (--size 128, 192 or 256 bits, default 256)
                     rsa                        RSA private key in PEM (--size 2048, 3072 or 4096, default 3072)
                     ec                         EC private key in PEM (--size 256, 384 or 521: P-256, P-384, P-521)
                     ed25519                    Ed25519 private key in PEM
                   For private keys, the public key (not a secret) is printed and in the JSON, for the verifier.
  --size <n>       the size, in the recipe's unit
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
    io.stderr(`vvpost secrets gen: ${t('use vvpost secrets gen <ambiente> <VAR> [--format <receita>] [--size <n>]')}\n`)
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
  if (result.publicKey) io.stdout(`\n${t('Chave pública (não é segredo):')}\n${result.publicKey}`)
  return 0
}
