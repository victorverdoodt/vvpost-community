import { describe, expect, it } from 'vitest'
import { nextPageQuery } from '../src/main/mcp/paging'

// As páginas da conta do execute_dry_run: só segue quando a resposta se mostra paginada.
describe('nextPageQuery', () => {
  const all = () => true
  it('offset com total: até o total', () => {
    expect(nextPageQuery({ pagination: { offset: 0, limit: 25, total: 90 } }, 25, 25, {}, all)).toEqual({ offset: '25' })
    expect(nextPageQuery({ pagination: { offset: 75, limit: 25, total: 90 } }, 15, 90, { offset: '75' }, all)).toBeUndefined()
  })
  it('sem total, pelo limite: a página com menos linhas é a última', () => {
    expect(nextPageQuery({ items: [], limit: 10 }, 10, 10, {}, all)).toEqual({ offset: '10' })
    expect(nextPageQuery({ items: [], limit: 10 }, 4, 14, {}, all)).toBeUndefined()
  })
  it('page com totalPages ou total', () => {
    const pageOnly = (n: string) => n === 'page'
    expect(nextPageQuery({ meta: { page: 1, totalPages: 3 } }, 10, 10, {}, pageOnly)).toEqual({ page: '2' })
    expect(nextPageQuery({ meta: { page: 3, totalPages: 3 } }, 10, 30, { page: '3' }, pageOnly)).toBeUndefined()
    expect(nextPageQuery({ total: 20 }, 10, 20, { page: '2' }, pageOnly)).toBeUndefined()
  })
  it('sem sinal de paginação, sem parâmetro de página ou página vazia: não segue', () => {
    expect(nextPageQuery([1, 2, 3], 3, 3, {}, all)).toBeUndefined()
    expect(nextPageQuery({ total: 90 }, 25, 25, {}, () => false)).toBeUndefined()
    expect(nextPageQuery({ total: 90 }, 0, 25, {}, all)).toBeUndefined()
  })
})
