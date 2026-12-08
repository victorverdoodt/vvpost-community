/**
 * As receitas de `vvpost secrets gen` e do botão Gerar do módulo Secrets: o que cada uma produz e os tamanhos que
 * aceita. Sem dependência do Node: o app mostra as mesmas opções que o CLI valida. Quem gera é secret-gen.ts.
 */
export type SizeUnit = 'bytes' | 'chars' | 'bits'

export interface SecretRecipe {
  /** O que sai: texto aleatório ou chave privada em PEM (PKCS#8). */
  output: 'hex' | 'base64url' | 'base64' | 'password' | 'uuid' | 'pem'
  /** Sem tamanho (uuid, ed25519): null. */
  size: null | { unit: SizeUnit; default: number } & ({ min: number; max: number } | { options: readonly number[] })
}

export const SECRET_RECIPES = {
  hex: { output: 'hex', size: { unit: 'bytes', default: 32, min: 16, max: 256 } },
  base64url: { output: 'base64url', size: { unit: 'bytes', default: 32, min: 16, max: 256 } },
  base64: { output: 'base64', size: { unit: 'bytes', default: 32, min: 16, max: 256 } },
  password: { output: 'password', size: { unit: 'chars', default: 32, min: 16, max: 128 } },
  uuid: { output: 'uuid', size: null },
  /** Chave de HMAC (JWT HS256/384/512, assinatura de webhook): ao menos o tamanho do hash. */
  'hmac-sha256': { output: 'base64url', size: { unit: 'bytes', default: 32, min: 32, max: 256 } },
  'hmac-sha384': { output: 'base64url', size: { unit: 'bytes', default: 48, min: 48, max: 256 } },
  'hmac-sha512': { output: 'base64url', size: { unit: 'bytes', default: 64, min: 64, max: 256 } },
  /** Chave de AES em base64. */
  aes: { output: 'base64', size: { unit: 'bits', default: 256, options: [128, 192, 256] } },
  /** Chave privada RSA (RS256, PS256, TLS de dev). */
  rsa: { output: 'pem', size: { unit: 'bits', default: 3072, options: [2048, 3072, 4096] } },
  /** Chave privada de curva elíptica: P-256 (ES256), P-384 (ES384) ou P-521 (ES512). */
  ec: { output: 'pem', size: { unit: 'bits', default: 256, options: [256, 384, 521] } },
  /** Chave privada Ed25519 (EdDSA). */
  ed25519: { output: 'pem', size: null }
} as const satisfies Record<string, SecretRecipe>

export type SecretFormat = keyof typeof SECRET_RECIPES
export const SECRET_FORMATS = Object.keys(SECRET_RECIPES) as SecretFormat[]

export const isSecretFormat = (value: string): value is SecretFormat => Object.hasOwn(SECRET_RECIPES, value)

/** Os tamanhos que a receita aceita, para mensagem e interface: "16 a 256" ou "2048, 3072, 4096". */
export function sizeRange(format: SecretFormat): string | null {
  const size = (SECRET_RECIPES[format] as SecretRecipe).size
  if (!size) return null
  return 'options' in size ? size.options.join(', ') : `${size.min}-${size.max}`
}

/** O tamanho pedido (ou o padrão) dentro do que a receita aceita; fora disso, null. undefined: a receita não tem tamanho. */
export function checkSecretSize(format: SecretFormat, size: number | undefined): { ok: true; size: number | null } | { ok: false } {
  const spec = (SECRET_RECIPES[format] as SecretRecipe).size
  if (!spec) return size === undefined ? { ok: true, size: null } : { ok: false }
  const value = size ?? spec.default
  if (!Number.isInteger(value)) return { ok: false }
  const fits = 'options' in spec ? spec.options.includes(value) : value >= spec.min && value <= spec.max
  return fits ? { ok: true, size: value } : { ok: false }
}
