// ui_sweep: clica, um a um, os controles não destrutivos de uma região e diz o que cada clique mudou na tela. Controle
// que não muda nada, não abre nada e não dá erro é candidato a botão morto; exceção de página no clique é defeito.
// Os controles vêm do snapshot de acessibilidade (papel e nome como o leitor de tela os dá), não do HTML.

const ROLES = 'button|tab|link|menuitem|menuitemcheckbox|menuitemradio|switch|checkbox|radio|treeitem|option'
// - button "Nome" [selected] [ref=e12]   |   - 'button "Conta: root" [ref=e26]': R
const LINE = new RegExp(`^\\s*- '?(${ROLES})(?: "((?:[^"\\\\]|\\\\.)*)")?([^\\n]*?)\\[ref=(\\w+)\\]`)
/** Não se clica numa varredura: apaga, sai ou troca o projeto. O roteiro da frente confere a confirmação à parte. */
export const DESTRUCTIVE =
  /excluir|remover|apagar|limpar|descartar|desinstalar|revogar|restaurar|reverter|desfazer tudo|\bsair\b|trocar de pasta|fechar (o )?projeto|delete|remove|\bclear\b|discard|uninstall|revoke|restore|revert|\breset\b|sign out|log ?out|change folder|close project/i
const VOLATILE = /Mem[oó]ria|Memory/

/** Os controles de um snapshot, na ordem da tela, com a ocorrência de cada papel+nome (para reencontrar depois). */
export function controlsOf(snapshot) {
  const seen = new Map()
  const controls = []
  for (const line of snapshot.split('\n')) {
    const m = LINE.exec(line)
    if (!m) continue
    const [, role, rawName = '', flags, ref] = m
    const name = rawName.replace(/\\(.)/g, '$1')
    const id = `${role}|${name}`
    const nth = seen.get(id) ?? 0
    seen.set(id, nth + 1)
    controls.push({ role, name, nth, ref, key: `${id}|${nth}`, disabled: /\[disabled\]/.test(flags), selected: /\[(selected|checked)\]/.test(flags) && /^(tab|radio|option|menuitemradio)$/.test(role) })
  }
  return controls
}

/** As linhas do snapshot sem o que muda sozinho (refs, memória na barra de status). */
const stable = (snapshot, ignore) =>
  snapshot
    .split('\n')
    .filter((l) => !VOLATILE.test(l) && !(ignore && ignore.test(l)))
    .map((l) => l.replace(/ \[ref=\w+\]/g, '').replace(/ \[(cursor=pointer|active)\]/g, '').trim())

/** O que entrou e o que saiu entre dois snapshots, em poucas linhas. */
function diff(before, after) {
  const a = new Set(before)
  const b = new Set(after)
  const added = after.filter((l) => !a.has(l)).map((l) => l.trim())
  const removed = before.filter((l) => !b.has(l)).map((l) => l.trim())
  return { added, removed }
}

/** Os desvios de um relatório do ui_audit, um por elemento, com uma identidade que ignora a posição na tela. */
function deviationsOf(report) {
  if (!report) return []
  const out = []
  for (const [kind, value] of Object.entries(report)) {
    if (!value || !Array.isArray(value.examples) || kind === 'buttonStyles' || kind === 'tabStyles') continue
    for (const e of value.examples) out.push({ id: `${kind}|${e.el}|${e.name}|${e.value ?? ''}`, kind, el: e.el, name: e.name, ...(e.value !== undefined && { value: e.value }), ...(e.ratio !== undefined && { ratio: e.ratio }), box: e.box })
  }
  return out
}

/**
 * options: audit (função que devolve o relatório do ui_audit da janela), scope (locator da região), limit, skip (RegExp a mais), ignore (RegExp de linhas a ignorar no diff),
 * reset (função que volta a tela ao ponto de partida), exclude (chaves a pular), outsideCount (função: quantos links
 * externos e diálogos nativos o app pediu).
 */
export async function sweep(page, session, options) {
  const scopeSnapshot = () => (options.scope ?? page).ariaSnapshot({ mode: 'ai', timeout: 5000 })
  const full = async () => stable(await page.ariaSnapshot({ mode: 'ai' }), options.ignore)
  const first = controlsOf(await scopeSnapshot())
  const plan = first.filter((c) => !options.exclude.has(c.key)).slice(0, options.limit)
  const results = []
  // Com audit, cada clique que muda a tela passa pela auditoria de padrão, e só o desvio que o clique trouxe é contado
  // (o que a tela já tinha antes da varredura fica de fora, e cada desvio aparece uma vez só).
  const known = new Set(options.audit ? deviationsOf(await options.audit().catch(() => null)).map((d) => d.id) : [])
  for (const target of plan) {
    const label = { key: target.key, role: target.role, name: target.name }
    if (options.exclude.has(target.key)) continue
    if (DESTRUCTIVE.test(target.name) || options.skip?.test(target.name)) {
      results.push({ ...label, effect: 'skipped', why: 'destrutivo ou pedido para pular' })
      continue
    }
    const find = async () => controlsOf(await scopeSnapshot().catch(() => '')).find((c) => c.role === target.role && c.name === target.name && c.nth === target.nth)
    let now = await find()
    if (!now) {
      // Um clique anterior abriu algo por cima ou trocou a tela: Escape e, se preciso, a volta pedida pelo agente.
      await page.keyboard.press('Escape')
      await page.waitForTimeout(150)
      now = await find()
      if (!now && options.reset) {
        await options.reset().catch(() => {})
        await page.waitForTimeout(250)
        now = await find()
      }
    }
    if (!now) {
      results.push({ ...label, effect: 'gone', why: 'sumiu depois de um clique anterior (passe reset para voltar a tela)' })
      continue
    }
    if (now.disabled || now.selected) {
      results.push({ ...label, effect: now.disabled ? 'disabled' : 'selected' })
      continue
    }
    let before = await full()
    const logs = session.logs.length
    const windows = session.app.windows().length
    const [external, dialogs] = await options.outsideCount()
    const click = async () => {
      const fresh = await find()
      if (!fresh) return 'sumiu antes do clique'
      try {
        await page.locator(`aria-ref=${fresh.ref}`).click({ timeout: 2000 })
        return null
      } catch (err) {
        // O registro do Playwright diz quem ficou por cima ("... intercepts pointer events").
        const log = String(err?.message ?? err).replace(/\u001b\[[0-9;]*m/g, '')
        return (/- (<[^\n]*intercepts pointer events)/.exec(log)?.[1] ?? log.split('\n')[0]).slice(0, 240)
      }
    }
    let failure = await click()
    if (failure) {
      // Algo de um clique anterior ficou por cima: fecha, volta a tela e tenta uma vez mais.
      await page.keyboard.press('Escape')
      if (options.reset) await options.reset().catch(() => {})
      await page.waitForTimeout(250)
      before = await full()
      failure = await click()
    }
    await page.waitForTimeout(options.settleMs)
    const after = await full()
    const { added, removed } = diff(before, after)
    const errors = session.logs.slice(logs).filter((l) => l.kind === 'pageerror' || l.kind === 'crash' || l.kind === 'error')
    const [externalNow, dialogsNow] = await options.outsideCount()
    const opened = [session.app.windows().length > windows && 'janela nova', externalNow > external && 'link externo', dialogsNow > dialogs && 'diálogo nativo'].filter(Boolean)
    const effect = failure ? 'failed' : errors.some((l) => l.kind !== 'error') ? 'error' : added.length || removed.length || opened.length ? 'changed' : 'none'
    let deviations = []
    if (options.audit && effect === 'changed') {
      deviations = deviationsOf(await options.audit().catch(() => null)).filter((d) => !known.has(d.id))
      for (const d of deviations) known.add(d.id)
    }
    results.push({
      ...label,
      effect,
      ...(deviations.length && { deviations: deviations.slice(0, 6).map(({ id, ...d }) => d), ...(deviations.length > 6 && { deviationsMore: deviations.length - 6 }) }),
      ...(failure && { why: failure }),
      ...(opened.length && { opened }),
      ...(added.length && { added: added.slice(0, 4), ...(added.length > 4 && { addedMore: added.length - 4 }) }),
      ...(removed.length && !added.length && { removed: removed.slice(0, 3) }),
      ...(errors.length && { errors: errors.map((l) => `[${l.kind}] ${l.text}`.slice(0, 300)).slice(0, 3) })
    })
  }
  const count = (effect) => results.filter((r) => r.effect === effect).length
  return {
    controls: first.length,
    swept: plan.length,
    ...(first.length > plan.length && { note: `há ${first.length - plan.length} controle(s) além do limit` }),
    summary: { changed: count('changed'), none: count('none'), error: count('error'), failed: count('failed'), selected: count('selected'), disabled: count('disabled'), skipped: count('skipped'), gone: count('gone') },
    dead: results.filter((r) => r.effect === 'none').map((r) => `${r.role} "${r.name}"`),
    ...(options.audit && { deviations: results.reduce((n, r) => n + (r.deviations?.length ?? 0) + (r.deviationsMore ?? 0), 0) }),
    results
  }
}
