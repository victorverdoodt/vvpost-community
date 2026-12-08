import { randomBytes, randomInt, randomUUID } from 'node:crypto'
import { t } from './i18n'

/**
 * Valores aleatórios para segredos que o próprio projeto define (chave de assinatura, token interno, senha
 * do banco de dev): `vvpost secrets gen` grava um deles no cofre sem que ninguém, nem o agente, veja o valor.
 * Credencial de terceiro (token de API externa) não sai daqui: o fornecedor é quem emite.
 */
export const SECRET_FORMATS = ['hex', 'base64url', 'password', 'uuid'] as const
export type SecretFormat = (typeof SECRET_FORMATS)[number]

/** Tamanho padrão e limites: bytes de entropia em hex e base64url, caracteres em password; uuid não tem. */
export const SECRET_SIZES: Record<Exclude<SecretFormat, 'uuid'>, { default: number; min: number; max: number }> = {
  hex: { default: 32, min: 16, max: 256 },
  base64url: { default: 32, min: 16, max: 256 },
  password: { default: 32, min: 16, max: 128 }
}

/** Letras, dígitos e símbolos que não pedem escape em URL de conexão, .env nem shell entre aspas. */
const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789-_.~'

export const isSecretFormat = (value: string): value is SecretFormat => (SECRET_FORMATS as readonly string[]).includes(value)

/** O tamanho pedido (ou o padrão) dentro dos limites do formato; fora deles, o texto do erro. */
export function secretSize(format: SecretFormat, size: number | undefined): { size: number | null } | { error: string } {
  if (format === 'uuid') return size === undefined ? { size: null } : { error: t('uuid tem tamanho fixo') }
  const limits = SECRET_SIZES[format]
  const value = size ?? limits.default
  if (!Number.isInteger(value) || value < limits.min || value > limits.max) return { error: t('{format}: tamanho de {min} a {max}', { format, min: limits.min, max: limits.max }) }
  return { size: value }
}

/** Um valor novo, com o gerador criptográfico do sistema. `size` já validado por secretSize. */
export function generateSecretValue(format: SecretFormat, size: number | null): string {
  switch (format) {
    case 'hex':
      return randomBytes(size!).toString('hex')
    case 'base64url':
      return randomBytes(size!).toString('base64url')
    case 'uuid':
      return randomUUID()
    case 'password': {
      let out = ''
      // randomInt sorteia sem viés de módulo.
      for (let i = 0; i < size!; i++) out += PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)]
      return out
    }
  }
}
