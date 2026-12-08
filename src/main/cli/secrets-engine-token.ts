import { existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { enclosingProjectDir, projectDir } from '@vvpost/core/projects'
import { engineContainerToken } from '@vvpost/core/vault'
import { inLocale } from './help-en'
import { t } from '../i18n'
import { workspaceFor } from './call'
import type { Io } from './index'

// i18n-ignore-next-line: a ajuda em inglês fica logo abaixo.
const HELP_PT = `Uso: vvpost secrets engine-token [--rotate]

Mostra o token com que um contêiner desta máquina lê o Secret Engine (com "containers": true no
.vvpost/secrets-engine.json): o worker do VVBuilder no modo local recebe em VVPOST_SECRETS_ENGINE_TOKEN. O token
fica no cofre local da pasta e é criado na primeira vez. Com ele, o contêiner só lê, só pela API do HashiCorp Vault.

  --rotate         troca o token (o anterior para de valer quando o engine religar)
  --workspace, --project   como nos outros comandos
`

// i18n-ignore-next-line: a ajuda em inglês.
const HELP_EN = `Usage: vvpost secrets engine-token [--rotate]

Prints the token a container on this machine uses to read the Secret Engine (with "containers": true in
.vvpost/secrets-engine.json): the VVBuilder worker in local mode takes it in VVPOST_SECRETS_ENGINE_TOKEN. The token
lives in the folder's local vault and is created the first time. With it, the container can only read, only through
the HashiCorp Vault API.

  --rotate         replaces the token (the old one stops working when the engine restarts)
  --workspace, --project   as in the other commands
`

export const secretsEngineTokenHelp = (): string => inLocale(HELP_PT, HELP_EN)

const OPTIONS = {
  workspace: { type: 'string' },
  project: { type: 'string' },
  rotate: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' }
} as const

export async function secretsEngineTokenCommand(argv: string[], io: Io): Promise<number> {
  let parsed
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: false, strict: true })
  } catch (err) {
    io.stderr(`vvpost secrets engine-token: ${(err as Error).message}\n`)
    return 2
  }
  const { values } = parsed
  if (values.help) {
    io.stdout(secretsEngineTokenHelp())
    return 0
  }
  // A mesma pasta que o vvpost secrets set resolve: o cofre é por pasta.
  const folder = resolve(io.cwd, values.workspace ?? io.env['VVPOST_WORKSPACE'] ?? '.')
  if (!existsSync(folder) || !statSync(folder).isDirectory()) {
    io.stderr(`vvpost secrets engine-token: ${t('workspace não encontrado: {folder}', { folder })}\n`)
    return 2
  }
  let dir: string
  try {
    const base = values.workspace === undefined && io.env['VVPOST_WORKSPACE'] === undefined && !enclosingProjectDir(folder) ? workspaceFor(folder) : folder
    const projectId = values.project ?? io.env['VVPOST_PROJECT']
    dir = projectId ? projectDir(enclosingProjectDir(base) ?? base, projectId) : (enclosingProjectDir(base) ?? base)
  } catch (err) {
    io.stderr(`vvpost secrets engine-token: ${(err as Error).message}\n`)
    return 2
  }
  io.stdout(`${await engineContainerToken(dir, { rotate: values.rotate === true }, io.env)}\n`)
  return 0
}
