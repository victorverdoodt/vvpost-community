import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { mermaidThemeVariables, parseColorTokens } from '../src/renderer/src/design-system/content/mermaid-theme'

const tokens = parseColorTokens(readFileSync(join(__dirname, '../src/renderer/src/design-system/tokens/tokens.css'), 'utf8'))

function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const ch = (i: number) => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * ch(1) + 0.7152 * ch(3) + 0.0722 * ch(5)
  }
  const [x, y] = [lum(a), lum(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

// R10 da auditoria de UX (25/10): os diagramas do Catálogo e da Documentação saíam com as caixas
// cinza do tema escuro do Mermaid, fora dos tokens.
describe('tema do Mermaid no app', () => {
  const vars = mermaidThemeVariables(tokens, 'system-ui')

  it('regressão R10: toda cor do tema é um token do design system', () => {
    const palette = new Set(Object.values(tokens))
    const colors = Object.entries(vars).filter(([k, v]) => typeof v === 'string' && k !== 'fontFamily')
    expect(colors.length).toBeGreaterThan(20)
    expect(colors.filter(([, v]) => !palette.has(v as string))).toEqual([])
    expect(vars.primaryColor).toBe(tokens.elevated)
    expect(vars.primaryBorderColor).toBe(tokens.accent)
  })

  it('o texto das caixas, notas e atores passa no AA sobre o fundo deles', () => {
    const pairs: [string, string][] = [
      ['primaryTextColor', 'primaryColor'],
      ['nodeTextColor', 'mainBkg'],
      ['actorTextColor', 'actorBkg'],
      ['noteTextColor', 'noteBkgColor'],
      ['labelTextColor', 'labelBoxBkgColor'],
      ['textColor', 'background']
    ]
    for (const [text, bg] of pairs) {
      expect(contrast(vars[text] as string, vars[bg] as string), `${text} sobre ${bg}`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('token que sumiu do tokens.css falha alto, em vez de virar cor padrão', () => {
    expect(() => mermaidThemeVariables({ ...tokens, accent: '' }, 'x')).toThrow('--color-accent')
  })
})
