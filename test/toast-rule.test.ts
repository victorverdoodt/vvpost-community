import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Regra do design system (P4 da auditoria de experiência): o que a pessoa precisa copiar ou abrir depois não vai num
 * aviso que some sozinho. Aviso com caminho fora do workspace ({path}: o arquivo salvo ou exportado) ou com comando
 * ({command}, {cmd}) leva `copy`, que traz o botão Copiar e deixa o aviso até a pessoa dispensar.
 */

const RENDERER = join(__dirname, '../src/renderer/src')
const PRECISA_COPIAR = /\{(path|command|cmd)\}/

function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap((nome) => {
    const caminho = join(dir, nome)
    if (statSync(caminho).isDirectory()) return nome === 'i18n' ? [] : arquivos(caminho)
    return /\.tsx?$/.test(nome) && !/\.test\.tsx?$/.test(nome) ? [caminho] : []
  })
}

/** Nomes que o arquivo dá ao useToast() (notify, toast...). */
function avisos(fonte: string): string[] {
  return [...fonte.matchAll(/const (\w+) = useToast\(\)/g)].map((m) => m[1]!)
}

/** O texto da chamada que começa em `inicio` (do nome até o parêntese que fecha). */
function chamada(fonte: string, inicio: number): string {
  let nivel = 0
  for (let i = fonte.indexOf('(', inicio); i < fonte.length; i++) {
    if (fonte[i] === '(') nivel++
    else if (fonte[i] === ')' && --nivel === 0) return fonte.slice(inicio, i + 1)
  }
  return fonte.slice(inicio)
}

function violacoes(fonte: string): string[] {
  return avisos(fonte).flatMap((nome) =>
    [...fonte.matchAll(new RegExp(`\\b${nome}\\(t\\(`, 'g'))]
      .map((m) => chamada(fonte, m.index!))
      .filter((c) => PRECISA_COPIAR.test(c.slice(0, c.indexOf(',') > 0 ? c.indexOf(',') : undefined)) && !/\bcopy:/.test(c))
  )
}

describe('aviso que some sozinho', () => {
  it('a verificação pega o aviso com caminho sem copy e aceita o que tem', () => {
    const sem = "const toast = useToast()\ntoast(t('Relatório salvo em {path}', { path: r.path }), 'success')"
    const com = "const toast = useToast()\ntoast(t('Relatório salvo em {path}', { path: r.path }), 'success', { copy: r.path })"
    const outro = "const notify = useToast()\nnotify(t('{file} atualizado.', { file }), 'success')"
    expect(violacoes(sem)).toHaveLength(1)
    expect(violacoes(com)).toEqual([])
    expect(violacoes(outro)).toEqual([])
  })

  it('regressão P4: aviso com caminho salvo ou comando leva copy', () => {
    const achados = arquivos(RENDERER).flatMap((arquivo) =>
      violacoes(readFileSync(arquivo, 'utf8')).map((c) => `${relative(RENDERER, arquivo)}: ${c.split('\n')[0]}`)
    )
    expect(achados).toEqual([])
  })
})
