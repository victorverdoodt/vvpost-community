import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { pinnedReleaseKeys, SUMS_FILE, SUMS_SIGNATURE_FILE, verifyReleaseDir, type TrustedReleaseKeys } from '@vvpost/core/release-sums'
import { inLocale } from './help-en'
import { t } from '../i18n'
import type { Io } from './index'

// i18n-ignore-next-line: a ajuda em inglês fica logo abaixo.
const HELP_PT = `Uso: vvpost release verify <pasta> [--json -]

Confere o que você baixou de uma release do VVPost: a assinatura do ${SUMS_FILE} (${SUMS_SIGNATURE_FILE}, Ed25519 e
ML-DSA-65, as duas exigidas) contra a chave de release fixada no VVPost, e o SHA-256 de cada arquivo da pasta que as
somas listam. Sai com 0 quando a assinatura confere e nenhum arquivo diverge; com 1 se não.

A pasta precisa ter ${SUMS_FILE}, ${SUMS_SIGNATURE_FILE} e o instalador baixado.
`

// i18n-ignore-next-line: texto em inglês da ajuda.
const HELP_EN = `Usage: vvpost release verify <folder> [--json -]

Checks what you downloaded from a VVPost release: the signature of ${SUMS_FILE} (${SUMS_SIGNATURE_FILE}, Ed25519 and
ML-DSA-65, both required) against the release key pinned in VVPost, and the SHA-256 of every file in the folder that
the sums list. Exits 0 when the signature checks out and no file differs; 1 otherwise.

The folder needs ${SUMS_FILE}, ${SUMS_SIGNATURE_FILE} and the downloaded installer.
`

export const releaseHelp = (): string => inLocale(HELP_PT, HELP_EN)

const OPTIONS = { json: { type: 'string' }, help: { type: 'boolean', short: 'h' } } as const

/** As chaves de release: as fixadas, ou as de VVPOST_RELEASE_KEYS (JSON com publicKey e publicKeyPq; fork ou teste). */
async function trustedKeys(io: Io): Promise<TrustedReleaseKeys | null> {
  const file = io.env['VVPOST_RELEASE_KEYS']
  if (!file) return pinnedReleaseKeys()
  const doc = JSON.parse(await readFile(resolve(io.cwd, file), 'utf8')) as Partial<TrustedReleaseKeys>
  if (typeof doc.publicKey !== 'string' || typeof doc.publicKeyPq !== 'string') throw new Error(t('VVPOST_RELEASE_KEYS precisa ter publicKey e publicKeyPq'))
  return { publicKey: doc.publicKey, publicKeyPq: doc.publicKeyPq }
}

export async function releaseCommand(argv: string[], io: Io): Promise<number> {
  let parsed
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true })
  } catch (err) {
    io.stderr(`vvpost release: ${(err as Error).message}\n`)
    return 2
  }
  const { values, positionals } = parsed
  if (values.help || positionals.length === 0) {
    io.stdout(releaseHelp())
    return values.help ? 0 : 2
  }
  if (positionals[0] !== 'verify' || positionals.length !== 2) {
    io.stderr(`vvpost release: ${t('use vvpost release verify <pasta>')}\n`)
    return 2
  }
  const json = values.json === '-'
  try {
    const keys = await trustedKeys(io)
    if (!keys) throw new Error(t('esta versão do VVPost ainda não tem a chave de release fixada'))
    const check = await verifyReleaseDir(resolve(io.cwd, positionals[1]!), keys)
    const ok = check.mismatched.length === 0 && check.matched.length > 0
    if (json) io.stdout(`${JSON.stringify({ ok, signature: 'valid', ...check })}\n`)
    else {
      io.stdout(`${t('Assinatura das somas: confere (Ed25519 e ML-DSA-65)')}\n`)
      for (const f of check.matched) io.stdout(`  ✓ ${f}\n`)
      for (const f of check.mismatched) io.stdout(`  ✗ ${f}: ${t('o SHA-256 não bate com as somas')}\n`)
      if (check.matched.length === 0 && check.mismatched.length === 0) io.stdout(`${t('Nenhum arquivo da pasta aparece nas somas: baixe o instalador para a mesma pasta')}\n`)
    }
    return ok ? 0 : 1
  } catch (err) {
    if (json) io.stdout(`${JSON.stringify({ ok: false, signature: 'invalid', error: (err as Error).message })}\n`)
    else io.stderr(`vvpost release: ${(err as Error).message}\n`)
    return 1
  }
}
