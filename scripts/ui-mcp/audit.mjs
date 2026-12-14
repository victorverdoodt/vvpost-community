// ui_audit: as conferências de padrão da tela aberta, medidas no DOM desenhado e comparadas com os tokens do design
// system (as variáveis --color-*, --radius-* e --font-* do build). Devolve só os desvios, com exemplos, para todas as
// frentes de QA medirem igual. Roda na página (ou num iframe de plugin): a função abaixo é serializada.

/**
 * Roda na página, antes do auditInPage: espera as transições e animações finitas terminarem (até `ms`), para a auditoria
 * medir a tela parada. Um clique que troca a variante de um botão (Cancelar secundário → Rodar primário) faz a cor do
 * texto e a do fundo atravessarem uma à outra por ~150 ms; medida nesse meio, a razão de contraste dá perto de 1:1.
 * As animações sem fim (pulso, spinner) não contam. Devolve quantas ainda corriam no fim da espera.
 */
export async function settleInPage(ms = 1500) {
  const finite = (a) => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming?.().endTime)
  const frame = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  const until = performance.now() + ms
  for (;;) {
    // Dois quadros depois do clique: a transição que a mudança de classe dispara já existe quando a lista é lida.
    await frame()
    const running = document.getAnimations().filter(finite)
    const left = until - performance.now()
    if (!running.length || left <= 0) return running.length
    await Promise.race([Promise.all(running.map((a) => a.finished.catch(() => {}))), new Promise((done) => setTimeout(done, left))])
  }
}

/** Roda na página. scope: seletor CSS da região (padrão: o painel visível do módulo, ou o documento). */
export function auditInPage({ scope, locale, limit, tokens }) {
  const root = (scope && scope !== ':tokens' && document.querySelector(scope)) || document.querySelector('main > div:not([hidden])') || document.body
  const all = [...root.querySelectorAll('*')]
  // Texto só para leitor de tela (sr-only: 1 px recortado) não é tela: fica fora das medidas.
  const visible = (el) => {
    if (!el.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true })) return false
    const r = el.getBoundingClientRect()
    return r.width > 1 && r.height > 1
  }
  const shown = all.filter(visible)
  const name = (el) => (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 60)
  const where = (el) => {
    const r = el.getBoundingClientRect()
    const id = el.id ? `#${el.id}` : ''
    const test = el.getAttribute('data-testid') ? `[data-testid="${el.getAttribute('data-testid')}"]` : ''
    return { el: `${el.tagName.toLowerCase()}${id}${test}`, name: name(el), box: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] }
  }
  const sample = (els, extra) => ({ count: els.length, examples: els.slice(0, limit).map((el) => ({ ...where(el), ...(extra ? extra(el) : {}) })) })

  // Os tokens: toda variável do :root, resolvida pelo navegador para cor, raio e fonte.
  const probe = document.createElement('span')
  probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none'
  document.body.appendChild(probe)
  const names = new Set()
  for (const sheet of document.styleSheets) {
    let rules
    try {
      rules = sheet.cssRules
    } catch {
      continue
    }
    const walk = (list) => {
      for (const rule of list) {
        if (rule.cssRules) walk(rule.cssRules)
        if (rule.style) for (const prop of rule.style) if (prop.startsWith('--')) names.add(prop)
      }
    }
    walk(rules)
  }
  const rgb = (value) => {
    const m = /rgba?\(([^)]+)\)/.exec(value)
    if (!m) return null
    const p = m[1].split(/[\s,/]+/).map(Number)
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }
  }
  const key = (c) => `${c.r},${c.g},${c.b}`
  const palette = new Set(['0,0,0', '255,255,255'])
  const radii = new Set(['0px'])
  for (const prop of names) {
    if (prop.startsWith('--color-')) {
      probe.style.color = `var(${prop})`
      const c = rgb(getComputedStyle(probe).color)
      if (c) palette.add(key(c))
    } else if (prop.startsWith('--radius-')) {
      probe.style.borderTopLeftRadius = `var(${prop})`
      radii.add(getComputedStyle(probe).borderTopLeftRadius)
    }
  }
  probe.style.fontFamily = 'var(--font-sans)'
  let sans = getComputedStyle(probe).fontFamily
  probe.style.fontFamily = 'var(--font-mono)'
  let mono = getComputedStyle(probe).fontFamily
  probe.remove()
  // Num iframe de plugin os tokens não estão no CSS da página: valem os do app, lidos na janela de fora.
  if (tokens) {
    for (const c of tokens.palette) palette.add(c)
    for (const r of tokens.radii) radii.add(r)
    sans = tokens.sans
    mono = tokens.mono
  }
  if (scope === ':tokens') return { palette: [...palette], radii: [...radii], sans, mono }
  // Raio de dentro de uma caixa com borda é o do token menos a borda e o respiro (1 ou 2 px): também é do sistema.
  for (const r of [...radii]) for (const less of [1, 2]) if (parseFloat(r) - less > 0) radii.add(`${parseFloat(r) - less}px`)
  const family = (value) => value.split(',')[0].trim().replace(/["']/g, '').toLowerCase()
  const fonts = new Set([family(sans), family(mono)])

  // Editores e canvas de terceiros (Monaco, React Flow, Mermaid) têm o próprio desenho: fora da conferência de tokens.
  const foreign = (el) => !!el.closest('.monaco-editor, .react-flow__renderer, svg, .mermaid, [data-audit-skip]')
  const own = shown.filter((el) => !foreign(el))
  const hasText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())

  // Cor sólida fora da paleta (as com transparência são tons de um token).
  const offColor = []
  const offRadius = []
  const offFont = []
  for (const el of own) {
    const s = getComputedStyle(el)
    const uses = [
      hasText(el) ? ['color', s.color] : null,
      ['background', s.backgroundColor],
      s.borderTopWidth !== '0px' ? ['border', s.borderTopColor] : null
    ].filter(Boolean)
    // Cor no meio de uma transição (hover que o último clique deixou) ainda não é a do token.
    const moving = el.getAnimations?.().some((a) => a.playState === 'running') ?? false
    for (const [prop, value] of moving ? [] : uses) {
      const c = rgb(value)
      if (c && c.a === 1 && !palette.has(key(c))) {
        offColor.push([el, `${prop} ${value}`])
        break
      }
    }
    const radius = s.borderTopLeftRadius
    const boxed = s.borderTopWidth !== '0px' || (rgb(s.backgroundColor)?.a ?? 0) > 0
    // Pílulas e círculos (raio de metade ou "cheio") fazem parte do sistema.
    const pill = parseFloat(radius) >= Math.min(el.offsetWidth, el.offsetHeight) / 2 - 1 || radius.includes('%') || parseFloat(radius) > 999
    if (boxed && !radii.has(radius) && !pill) offRadius.push([el, radius])
    if (hasText(el) && !fonts.has(family(s.fontFamily))) offFont.push([el, s.fontFamily.slice(0, 60)])
  }
  const tagged = (pairs, label) => ({ count: pairs.length, examples: pairs.slice(0, limit).map(([el, v]) => ({ ...where(el), [label]: v })) })

  // Botões e abas: os estilos em uso. Um componente dono dá poucos grupos; muitos grupos são variantes à parte.
  const style = (el) => {
    const s = getComputedStyle(el)
    return [`h${Math.round(el.getBoundingClientRect().height)}`, `${parseFloat(s.fontSize)}px/${s.fontWeight}`, `r${s.borderTopLeftRadius}`, (rgb(s.backgroundColor)?.a ?? 0) === 0 ? 'sem fundo' : `fundo ${s.backgroundColor}`, s.borderTopWidth === '0px' ? 'sem borda' : `borda ${s.borderTopColor}`].join(' · ')
  }
  const group = (els) => {
    const map = {}
    for (const el of els) (map[style(el)] ??= []).push(name(el))
    return Object.entries(map)
      .map(([k, v]) => ({ style: k, count: v.length, examples: [...new Set(v)].slice(0, 3) }))
      .sort((a, b) => b.count - a.count)
  }
  const buttons = own.filter((el) => el.tagName === 'BUTTON' && el.textContent.trim())
  const tabs = own.filter((el) => el.getAttribute('role') === 'tab')

  // Layout: texto cortado sem reticências, controle fora da janela, rolagem horizontal da página.
  const clipped = own.filter((el) => {
    const s = getComputedStyle(el)
    return el.children.length === 0 && el.textContent.trim() && (s.overflowX === 'hidden' || s.overflowX === 'clip') && el.scrollWidth > el.clientWidth + 1 && s.textOverflow !== 'ellipsis'
  })
  // Controle espremido: o texto escolhido do select ou o placeholder do campo vazio não cabe (o navegador corta sem
  // reticências, e o scrollWidth não acusa). Auditoria de UX R9: o filtro e a busca do Webhooks em 125%.
  const measure = document.createElement('canvas').getContext('2d')
  const clippedControl = []
  for (const el of own) {
    if (!el.matches('select, input[type="search"], input[type="text"][placeholder], input:not([type])[placeholder]') || el.disabled) continue
    const s = getComputedStyle(el)
    const text = el.tagName === 'SELECT' ? (el.selectedOptions[0]?.textContent ?? '') : el.value ? '' : el.placeholder
    // Com reticências o corte é de propósito (o seletor de contexto compacto, com o nome inteiro no title).
    if (!text.trim() || s.textOverflow === 'ellipsis') continue
    measure.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`
    // O select nativo guarda uns 16 px para a seta (o vestido, com appearance: none, já a tem no padding).
    // O campo de busca do Chromium reserva o lugar do botão de limpar mesmo vazio.
    const arrow = (el.tagName === 'SELECT' && s.appearance !== 'none') || el.type === 'search' ? 16 : 0
    const room = el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) - arrow
    const need = measure.measureText(text).width
    if (need > room + 1) clippedControl.push([el, `${Math.round(need)} > ${Math.round(room)} px`])
  }

  // Dois estados vazios lado a lado: o do módulo e o do inspector, ao mesmo tempo. O inspector sem nada escolhido mostra
  // uma linha no topo (InspectorHint) ou um resumo, não outro vazio centrado (auditoria de UX R12).
  const empties = shown.filter((el) => el.hasAttribute('data-empty-state'))
  const inInspector = (el) => !!el.closest('aside[data-inspector-mode]')
  const doubleEmpty = empties.some((el) => !inInspector(el)) ? empties.filter(inInspector) : []

  const interactive = shown.filter((el) => el.matches('button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="tab"], [role="menuitem"], [role="switch"], [role="checkbox"]') && !foreign(el))
  // Fora da janela só conta quando não há rolagem que traga o controle: o que está abaixo da dobra de uma lista rolável é normal.
  const scrollable = (el) => {
    for (let node = el.parentElement; node; node = node.parentElement) {
      const s = getComputedStyle(node)
      if (/(auto|scroll)/.test(s.overflowY) && node.scrollHeight > node.clientHeight + 1) return true
      if (/(auto|scroll)/.test(s.overflowX) && node.scrollWidth > node.clientWidth + 1) return true
    }
    return false
  }
  const outside = interactive.filter((el) => {
    const r = el.getBoundingClientRect()
    // A página inteira rola na vertical (comum numa página de plugin): abaixo ou acima da dobra também se alcança.
    const pageScrolls = document.scrollingElement.scrollHeight > innerHeight + 1
    const sideways = r.right > innerWidth + 1 || r.left < -1
    const vertical = r.bottom > innerHeight + 1 || r.top < -1
    return (sideways || (vertical && !pageScrolls)) && !scrollable(el)
  })

  // Acessibilidade: nome, tamanho do alvo e contraste do texto.
  const unnamed = interactive.filter((el) => !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby') && !el.labels?.length && !el.textContent.trim() && !el.getAttribute('title') && !el.getAttribute('placeholder'))
  const small = interactive.filter((el) => {
    const r = el.getBoundingClientRect()
    if (r.width >= 24 && r.height >= 24) return false
    if (el.matches('input[type="checkbox"], input[type="radio"]') || getComputedStyle(el).display === 'inline') return false
    // Com atalho de teclado declarado (aria-keyshortcuts) a função tem um caminho equivalente: a alça fina de um painel passa.
    if (el.hasAttribute('aria-keyshortcuts')) return false
    // Opção de um grupo segmentado: o alvo é a faixa do grupo, que inclui a borda e o respiro em volta da opção.
    const group = el.closest('[role="radiogroup"], [role="tablist"]')
    return !(group && group.getBoundingClientRect().height >= 24 && r.width >= 24)
  })
  const lum = (c) => {
    const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b)
  }
  const over = (top, base) => ({ r: top.r * top.a + base.r * (1 - top.a), g: top.g * top.a + base.g * (1 - top.a), b: top.b * top.a + base.b * (1 - top.a), a: 1 })
  // Texto ou fundo no meio de uma transição: a cor medida é a de um quadro, não a da tela. O settleInPage espera antes
  // da auditoria; o que ainda corre (uma transição que começou depois) fica fora da conta, como na conferência de cor.
  const changing = (node) => node.getAnimations?.().some((a) => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming?.().endTime)) ?? false
  const backdrop = (el) => {
    const layers = []
    for (let node = el; node; node = node.parentElement) {
      if (changing(node)) return null
      const s = getComputedStyle(node)
      if (s.backgroundImage !== 'none') return null
      const c = rgb(s.backgroundColor)
      if (c && c.a > 0) layers.push(c)
      if (c && c.a === 1) break
    }
    let base = { r: 11, g: 12, b: 15, a: 1 }
    for (const layer of layers.reverse()) base = over(layer, base)
    return base
  }
  const lowContrast = []
  for (const el of own) {
    if (!hasText(el) || el.closest('[disabled], [aria-disabled="true"], [aria-hidden="true"]')) continue
    const s = getComputedStyle(el)
    const fg = rgb(s.color)
    const bg = backdrop(el)
    if (!fg || !bg || parseFloat(s.opacity) < 1) continue
    const text = over(fg, bg)
    const [hi, lo] = [lum(text), lum(bg)].sort((a, b) => b - a)
    const ratio = (hi + 0.05) / (lo + 0.05)
    const large = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.66 && Number(s.fontWeight) >= 700)
    if (ratio < (large ? 3 : 4.5)) lowContrast.push([el, Math.round(ratio * 100) / 100])
  }

  // Idioma: rótulo no idioma errado para a interface aberta.
  const english = /^(send|run|save|cancel|delete|remove|add|new|open|close|search|settings|loading|error|success|failed|none|edit|copy|export|import|retry|refresh|back|next|apply|discard)\b/i
  const portuguese = /^(enviar|rodar|salvar|cancelar|excluir|remover|adicionar|novo|nova|abrir|fechar|buscar|configura|carregando|erro|sucesso|falhou|nenhum|editar|copiar|exportar|importar|tentar|atualizar|voltar|aplicar|descartar)/i
  const wrong = locale === 'en' ? portuguese : english
  const labels = own.filter((el) => el.matches('button, [role="tab"], label, th, h1, h2, h3, [role="menuitem"]'))
  const wrongLanguage = labels.filter((el) => wrong.test(name(el)))

  return {
    scope: scope || (root === document.body ? 'body' : 'main > div:not([hidden])'),
    elements: shown.length,
    horizontalScroll: document.scrollingElement.scrollWidth > innerWidth + 1,
    offTokenColor: tagged(offColor, 'value'),
    offTokenRadius: tagged(offRadius, 'value'),
    offTokenFont: tagged(offFont, 'value'),
    buttonStyles: group(buttons),
    tabStyles: group(tabs),
    clippedText: sample(clipped),
    clippedControl: tagged(clippedControl, 'value'),
    doubleEmpty: sample(doubleEmpty),
    outsideWindow: sample(outside),
    unnamedControl: sample(unnamed, (el) => ({ html: el.outerHTML.slice(0, 120) })),
    smallTarget: sample(small),
    lowContrast: tagged(lowContrast, 'ratio'),
    wrongLanguage: sample(wrongLanguage)
  }
}

/**
 * O anel de foco pelo teclado: aperta Tab até `steps` vezes e confere, em cada parada, se o elemento com foco mostra
 * contorno ou sombra. Roda fora da página (precisa do teclado da sessão) e muda o foco da tela.
 */
export async function auditFocus(page, steps) {
  const missing = []
  const seen = new Set()
  for (let i = 0; i < steps; i++) {
    await page.keyboard.press('Tab')
    const stop = await page.evaluate(() => {
      const el = document.activeElement
      if (!el || el === document.body) return null
      const s = getComputedStyle(el)
      const ring = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none'
      const r = el.getBoundingClientRect()
      const name = (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60)
      return { key: `${el.tagName}|${name}|${Math.round(r.x)}|${Math.round(r.y)}`, el: el.tagName.toLowerCase(), name, ring, inFrame: el.tagName === 'IFRAME' }
    })
    if (!stop || seen.has(stop.key)) continue
    seen.add(stop.key)
    if (!stop.ring && !stop.inFrame) missing.push({ el: stop.el, name: stop.name })
  }
  return { stops: seen.size, withoutRing: missing }
}
