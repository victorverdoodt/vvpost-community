import { describe, expect, it } from 'vitest'
import { keyOf } from '../src/main/mcp/lint-tools'

// Rodada de backend de 4/12: uma migration nova punha um achado de drift antes dos outros, e os erros de código que já
// existiam voltavam na escrita como "novos" (o caminho $.drift[n] tinha andado).
describe('a chave do achado do lint entre duas leituras', () => {
  it('regressão: o achado de drift não muda de chave quando outro entra antes dele', () => {
    const achado = { code: 'code-error-uncataloged', file: '../src/app.js', message: 'o código devolve o erro X' }
    expect(keyOf({ ...achado, path: '$.drift[0].message' })).toBe(keyOf({ ...achado, path: '$.drift[3].message' }))
    expect(keyOf({ ...achado, path: '$.connectors[0]' })).not.toBe(keyOf({ ...achado, path: '$.connectors[1]' }))
  })
})
