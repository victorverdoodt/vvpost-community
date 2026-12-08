import { generateKeyPair, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { checkSecretSize, sizeRange, type SecretFormat } from './secret-recipes'
import { t } from './i18n'

export { SECRET_FORMATS, SECRET_RECIPES, isSecretFormat, type SecretFormat } from './secret-recipes'

/**
 * Valores aleatórios para segredos que o próprio projeto define (chave de assinatura, token interno, senha
 * do banco de dev, chave privada de dev): `vvpost secrets gen` e o botão Gerar do app gravam um deles no cofre sem
 * que ninguém, nem o agente, veja o valor. Credencial de terceiro (token de API externa) não sai daqui: o
 * fornecedor é quem emite. As receitas e os tamanhos estão em secret-recipes.ts.
 */

/** O tamanho pedido (ou o padrão) da receita; fora do que ela aceita, o texto do erro. */
export function secretSize(format: SecretFormat, size: number | undefined): { size: number | null } | { error: string } {
  const r = checkSecretSize(format, size)
  if (r.ok) return { size: r.size }
  const range = sizeRange(format)
  return { error: range ? t('{format}: tamanho {range}', { format, range }) : t('{format} tem tamanho fixo', { format }) }
}

/** Letras, dígitos e símbolos que não pedem escape em URL de conexão, .env nem shell entre aspas. */
const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789-_.~'

const PKCS8 = { privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } } as const

/** Par de chaves em PEM, fora da thread principal (RSA 4096 leva ~1 s). */
function keyPair(format: 'rsa' | 'ec' | 'ed25519', size: number | null): Promise<{ privateKey: string; publicKey: string }> {
  return new Promise((resolve, reject) => {
    const done = (err: Error | null, publicKey: string, privateKey: string) => (err ? reject(err) : resolve({ privateKey, publicKey }))
    if (format === 'rsa') generateKeyPair('rsa', { modulusLength: size!, ...PKCS8 }, done)
    else if (format === 'ec') generateKeyPair('ec', { namedCurve: CURVES[size!]!, ...PKCS8 }, done)
    else generateKeyPair('ed25519', PKCS8, done)
  })
}
const CURVES: Record<number, string> = { 256: 'P-256', 384: 'P-384', 521: 'P-521' }

/** Um valor novo, com o gerador criptográfico do sistema. `size` já validado por secretSize. */
export async function generateSecretValue(format: SecretFormat, size: number | null): Promise<string> {
  return (await generateSecret(format, size)).value
}

/**
 * O valor e, nas chaves assimétricas (rsa, ec, ed25519), a chave pública em PEM (SPKI). A pública não é segredo: volta
 * para quem pediu, para configurar quem verifica a assinatura.
 */
export async function generateSecret(format: SecretFormat, size: number | null): Promise<{ value: string; publicKey?: string }> {
  if (format === 'rsa' || format === 'ec' || format === 'ed25519') {
    const pair = await keyPair(format, size)
    return { value: pair.privateKey, publicKey: pair.publicKey }
  }
  return { value: randomValue(format, size) }
}

function randomValue(format: Exclude<SecretFormat, 'rsa' | 'ec' | 'ed25519'>, size: number | null): string {
  switch (format) {
    case 'hex':
      return randomBytes(size!).toString('hex')
    case 'base64url':
    case 'hmac-sha256':
    case 'hmac-sha384':
    case 'hmac-sha512':
      return randomBytes(size!).toString('base64url')
    case 'base64':
      return randomBytes(size!).toString('base64')
    case 'aes':
      return randomBytes(size! / 8).toString('base64')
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
