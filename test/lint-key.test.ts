import { describe, expect, it } from 'vitest'
import { keyOf, keysOf } from '../src/main/mcp/lint-tools'

// Rodada de backend de 4/12: uma migration nova punha um achado de drift antes dos outros, e os erros de código que já
// existiam voltavam na escrita como "novos" (o caminho $.drift[n] tinha andado).
describe('a chave do achado do lint entre duas leituras', () => {
  it('regressão: o achado de drift não muda de chave quando outro entra antes dele', () => {
    const achado = { code: 'code-error-uncataloged', file: '../src/app.js', message: 'o código devolve o erro X' }
    expect(keyOf({ ...achado, path: '$.drift[0].message' })).toBe(keyOf({ ...achado, path: '$.drift[3].message' }))
  })

  // Rodada de backend de 4/12 (segunda análise): o rename avisaja → zapnotifica mudava a ordem dos conectores, e os
  // achados de todos os outros (entregaja sem descrição) vinham na resposta como novos.
  it('regressão: o achado de um conector não muda de chave quando outro conector muda de lugar na lista', () => {
    const achado = { code: 'endpoint-description', file: 'flows/entregaja/cotarFrete.flow.vvpost.json', message: 'endpoint sem descrição' }
    expect(keyOf({ ...achado, path: '$.connectors[1].endpoints[0]' })).toBe(keyOf({ ...achado, path: '$.connectors[0].endpoints[0]' }))
  })

  it('dois achados iguais em itens diferentes do mesmo arquivo contam como dois', () => {
    const achado = { code: 'x', file: 'a.json', message: 'm' }
    const antes = new Set(keysOf([{ ...achado, path: '$.itens[0]' }]))
    const depois = keysOf([{ ...achado, path: '$.itens[0]' }, { ...achado, path: '$.itens[1]' }])
    expect(depois.filter((k) => !antes.has(k))).toHaveLength(1)
  })
})
