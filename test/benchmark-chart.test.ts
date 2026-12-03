import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { arquivos, dados } from '../scripts/benchmark-chart.mjs'

const root = join(__dirname, '..')

describe('gráfico do benchmark', () => {
  it('lê as 13 tarefas, a chave e o PDF das duas versões da doc, com os mesmos números', () => {
    const pt = dados('pt-BR')
    const en = dados('en')
    expect(pt.tarefas).toHaveLength(13)
    const numeros = (d: typeof pt) => ({ ...d, tarefas: d.tarefas.map(({ nome: _nome, diferenca: _d, ...r }) => r) })
    expect(numeros(en)).toEqual(numeros(pt))
  })

  it('os SVGs comitados batem com as tabelas da doc', () => {
    // Falhou? Rode npm run site:benchmark (scripts/benchmark-chart.mjs) e comite os SVGs.
    for (const [rel, conteudo] of Object.entries(arquivos())) {
      expect(readFileSync(join(root, rel), 'utf8'), rel).toBe(conteudo)
    }
  })
})
