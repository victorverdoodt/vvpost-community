/**
 * Diagramas Mermaid do app (Catálogo, Documentação) nas cores dos tokens, pelo tema `base`, em vez
 * do tema escuro padrão do Mermaid (caixas cinza). Auditoria de UX R10. O PDF e o site usam o modelo
 * do projeto (`@vvpost/core/docs/theme`); aqui é a tela do app, escura.
 */

/** Cores de tokens.css, `--color-<nome>: #rrggbb`. */
export function parseColorTokens(css: string): Record<string, string> {
  return Object.fromEntries([...css.matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1]!, m[2]!.toLowerCase()]))
}

export function mermaidThemeVariables(color: Record<string, string>, fontFamily: string): Record<string, string | boolean> {
  const c = (name: string) => {
    const value = color[name]
    if (!value) throw new Error(`missing --color-${name} in tokens.css`)
    return value
  }
  return {
    darkMode: true,
    fontFamily,
    background: c('panel'),
    textColor: c('fg'),
    lineColor: c('muted'),
    // Caixas (fluxograma, estado, classe, ER, arquitetura).
    primaryColor: c('elevated'),
    primaryBorderColor: c('accent'),
    primaryTextColor: c('fg'),
    secondaryColor: c('panel'),
    secondaryBorderColor: c('border'),
    secondaryTextColor: c('fg'),
    tertiaryColor: c('surface'),
    tertiaryBorderColor: c('border'),
    tertiaryTextColor: c('fg'),
    mainBkg: c('elevated'),
    nodeBorder: c('accent'),
    nodeTextColor: c('fg'),
    clusterBkg: c('surface'),
    clusterBorder: c('border'),
    titleColor: c('fg'),
    edgeLabelBackground: c('elevated'),
    // Sequência.
    actorBkg: c('elevated'),
    actorBorder: c('accent'),
    actorTextColor: c('fg'),
    actorLineColor: c('muted'),
    signalColor: c('muted'),
    signalTextColor: c('fg'),
    labelBoxBkgColor: c('elevated'),
    labelBoxBorderColor: c('border'),
    labelTextColor: c('fg'),
    loopTextColor: c('fg'),
    activationBkgColor: c('border'),
    activationBorderColor: c('muted'),
    sequenceNumberColor: c('surface'),
    // Notas.
    noteBkgColor: c('elevated'),
    noteBorderColor: c('warning'),
    noteTextColor: c('fg')
  }
}
