import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { linhas, tabelaJson } from '../bench/agentes/numeros.mjs'

const root = join(__dirname, '..')

/** As linhas da primeira tabela da seção, sem cabeçalho e separador. */
function tabela(doc: string, secao: string): string[] {
  const md = readFileSync(join(root, doc), 'utf8').replace(/\r\n/g, '\n')
  const inicio = md.indexOf(`\n## ${secao}\n`)
  expect(inicio, secao).toBeGreaterThan(0)
  const corpo = md.slice(inicio).split('\n').slice(2)
  const de = corpo.findIndex((l) => l.startsWith('|'))
  const fim = corpo.findIndex((l, i) => i > de && !l.startsWith('|'))
  return corpo.slice(de + 2, fim)
}

describe('o número de cada tarefa', () => {
  it('a tabela da doc é a dos resultados brutos (rode node bench/agentes/numeros.mjs e copie)', () => {
    expect(tabela('docs/benchmark-agentes.pt-BR.md', 'O número de cada tarefa')).toEqual(linhas('pt'))
    expect(tabela('docs/benchmark-agentes.md', 'The number for each task')).toEqual(linhas('en'))
  })

  it('o numeros.tabela.json, de onde a doc e o README tiram a tabela, é o dos resultados (rode node bench/agentes/numeros.mjs --write)', () => {
    expect(readFileSync(join(root, 'bench/agentes/numeros.tabela.json'), 'utf8')).toBe(tabelaJson())
  })
})
