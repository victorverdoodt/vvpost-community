// As ferramentas do MCP de UI. Toda ação vai pelo protocolo de depuração (Playwright): clique, tecla e rolagem são
// eventos sintéticos na janela da sessão, nunca o mouse ou o teclado do sistema.
import { mkdirSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { auditFocus, auditInPage, settleInPage } from './audit.mjs'
import { sweep } from './sweep.mjs'
import { closeSession, getSession, inSession, listSessions, MAX_SESSIONS, openSession, UiError, windowOf } from './sessions.mjs'

const SESSION = { session: { type: 'string', description: 'Id da sessão (de ui_open).' } }
const WINDOW = { window: { type: 'integer', description: 'Índice da janela da sessão (0 = principal; ui_sessions lista).' } }
const TIMEOUT = { timeoutMs: { type: 'integer', description: 'Espera máxima em ms (padrão 10000).' } }
/** Como apontar um elemento: o ref do último ui_snapshot é o mais barato e exato. */
const TARGET = {
  ref: { type: 'string', description: 'Ref do último ui_snapshot (ex.: e42, ou f1e3 dentro de um iframe de plugin).' },
  role: { type: 'string', description: 'Papel ARIA (button, textbox, tab, treeitem...), com name.' },
  name: { type: 'string', description: 'Nome acessível, usado com role.' },
  text: { type: 'string', description: 'Texto visível do elemento.' },
  label: { type: 'string', description: 'Rótulo do campo de formulário.' },
  placeholder: { type: 'string', description: 'Placeholder do campo.' },
  selector: { type: 'string', description: 'Seletor CSS (último recurso).' },
  exact: { type: 'boolean', description: 'Casar name/text/label por inteiro.' },
  nth: { type: 'integer', description: 'Qual dos casados (0 = primeiro) quando há mais de um.' },
  frame: { type: 'string', description: 'Seletor CSS do iframe (página de plugin) onde procurar; com ref não precisa.' }
}
const schema = (properties, required = ['session']) => ({ type: 'object', properties, required, additionalProperties: false })

function locate(page, a) {
  if (a.ref) return page.locator(`aria-ref=${a.ref}`)
  const base = a.frame ? page.frameLocator(a.frame) : page
  const exact = a.exact === true
  let found
  if (a.role) found = base.getByRole(a.role, { ...(a.name !== undefined && { name: a.name }), exact })
  else if (a.label !== undefined) found = base.getByLabel(a.label, { exact })
  else if (a.placeholder !== undefined) found = base.getByPlaceholder(a.placeholder, { exact })
  else if (a.text !== undefined) found = base.getByText(a.text, { exact })
  else if (a.selector) found = base.locator(a.selector)
  else throw new UiError('diga o elemento: ref (de ui_snapshot), role+name, text, label, placeholder ou selector')
  return a.nth === undefined ? found : found.nth(a.nth)
}
const hasTarget = (a) => ['ref', 'role', 'label', 'placeholder', 'text', 'selector'].some((k) => a[k] !== undefined)
const timeout = (a) => ({ timeout: a.timeoutMs ?? 10_000 })
const text = (value) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] })

/** Roda a ação na janela e devolve "ok" com os erros de página que ela causou (o agente os vê sem pedir). */
async function act(session, a, fn) {
  const page = windowOf(session, a.window)
  const before = session.logs.length
  const result = await fn(page)
  await page.waitForTimeout(50)
  const errors = session.logs.slice(before).filter((l) => l.kind === 'pageerror' || l.kind === 'crash')
  const lines = [result ?? 'ok', ...errors.map((l) => `[${l.kind}] ${l.text}`)]
  if (a.snapshot) lines.push('', await snapshot(page, {}))
  return text(lines.join('\n'))
}

async function snapshot(page, a) {
  const target = hasTarget(a) ? locate(page, a) : page
  const full = await target.ariaSnapshot({ mode: 'ai', ...(hasTarget(a) && timeout(a)) })
  const max = a.maxChars ?? 30_000
  return full.length > max ? `${full.slice(0, max)}\n… cortado em ${max} de ${full.length} caracteres: aponte uma parte (ref/role/selector) ou aumente maxChars` : full
}

const describe = (s) => ({
  session: s.id,
  locale: s.locale,
  workspace: s.workspace,
  userData: s.userData,
  plugins: s.plugins,
  ...(s.demoApi && { demoApi: s.demoApi.origin }),
  screenshots: s.out,
  windows: s.app.windows().map((w, i) => ({ window: i, url: w.url() }))
})

const SNAPSHOT_AFTER = { snapshot: { type: 'boolean', description: 'Devolver também o ui_snapshot da janela depois da ação.' } }

export const TOOLS = [
  {
    name: 'ui_open',
    description:
      'Abre uma sessão: um VVPost de verdade (o build em out/), isolado, com pasta de dados, cofre e projeto próprios. ' +
      `Várias sessões rodam em paralelo (até ${MAX_SESSIONS}). Devolve o id da sessão, usado nas outras ferramentas.`,
    inputSchema: schema(
      {
        workspace: { type: 'string', description: '"demo" (cópia do projeto de demonstração), o caminho de um projeto, ou vazio para abrir sem projeto (primeiros passos).' },
        copy: { type: 'boolean', description: 'Com um caminho: trabalhar numa cópia temporária, para sessões paralelas não mexerem na mesma pasta (padrão false).' },
        plugins: { type: 'array', items: { type: 'string' }, description: 'Pastas de plugins (com vvpost-plugin.json) a instalar na sessão, por exemplo de vvpost-plugins/official.' },
        locale: { type: 'string', enum: ['pt-BR', 'en'], description: 'Idioma da interface (padrão pt-BR).' },
        width: { type: 'integer', description: 'Largura da janela (padrão 1280).' },
        height: { type: 'integer', description: 'Altura da janela (padrão 800).' },
        demoApi: { type: 'boolean', description: 'Com workspace "demo": sobe a API de mentira do projeto numa porta livre e aponta os ambientes para ela, para os envios terem resposta.' },
        env: { type: 'object', additionalProperties: { type: 'string' }, description: 'Variáveis de ambiente a mais para o app.' },
        userDataDir: { type: 'string', description: 'Pasta de dados que fica de uma sessão para a outra (logins, plugins instalados). Sem ela, uma temporária.' }
      },
      []
    ),
    run: async (a) => text(describe(await openSession(a)))
  },
  {
    name: 'ui_sessions',
    description: 'Lista as sessões abertas, com as janelas de cada uma.',
    inputSchema: schema({}, []),
    run: async () => text(listSessions().map(describe))
  },
  {
    name: 'ui_close',
    description: 'Fecha uma sessão (o app e a pasta temporária dela). As capturas ficam.',
    inputSchema: schema({ ...SESSION }),
    run: async (a) => {
      await closeSession(a.session)
      return text('fechada')
    }
  },
  {
    name: 'ui_snapshot',
    description:
      'O estado da tela como árvore de acessibilidade (papéis, nomes, valores), com um ref por elemento para as outras ferramentas. ' +
      'Inclui o conteúdo dos iframes das páginas de plugin. É a forma barata de ler a tela: use antes de agir; ui_screenshot é para conferir o visual.',
    inputSchema: schema({ ...SESSION, ...WINDOW, ...TARGET, ...TIMEOUT, maxChars: { type: 'integer', description: 'Corte do texto (padrão 30000).' } }),
    run: (a, s) => inSession(s, async () => text(await snapshot(windowOf(s, a.window), a)))
  },
  {
    name: 'ui_screenshot',
    description: 'Captura a janela (ou um elemento) em PNG: devolve a imagem e grava o arquivo. Não depende de a janela estar à frente.',
    inputSchema: schema({
      ...SESSION,
      ...WINDOW,
      ...TARGET,
      ...TIMEOUT,
      path: { type: 'string', description: 'Onde gravar (absoluto, ou relativo à pasta de capturas da sessão). Sem ele, um nome numerado.' },
      inline: { type: 'boolean', description: 'false: só grava o arquivo e devolve o caminho (padrão true).' }
    }),
    run: (a, s) =>
      inSession(s, async () => {
        const page = windowOf(s, a.window)
        const buffer = hasTarget(a) ? await locate(page, a).screenshot(timeout(a)) : await page.screenshot(timeout(a))
        const file = a.path ? (isAbsolute(a.path) ? a.path : resolve(s.out, a.path)) : join(s.out, `captura-${String((s.shots = (s.shots ?? 0) + 1)).padStart(3, '0')}.png`)
        mkdirSync(join(file, '..'), { recursive: true })
        writeFileSync(file, buffer)
        return { content: [{ type: 'text', text: file }, ...(a.inline === false ? [] : [{ type: 'image', data: buffer.toString('base64'), mimeType: 'image/png' }])] }
      })
  },
  {
    name: 'ui_click',
    description: 'Clica num elemento (evento sintético na janela da sessão; o mouse do sistema não se mexe).',
    inputSchema: schema({
      ...SESSION,
      ...WINDOW,
      ...TARGET,
      ...TIMEOUT,
      ...SNAPSHOT_AFTER,
      button: { type: 'string', enum: ['left', 'right', 'middle'], description: 'right abre o menu de contexto.' },
      double: { type: 'boolean', description: 'Clique duplo.' },
      modifiers: { type: 'array', items: { type: 'string', enum: ['Alt', 'Control', 'ControlOrMeta', 'Meta', 'Shift'] } }
    }),
    run: (a, s) =>
      inSession(s, () =>
        act(s, a, async (page) => {
          const options = { ...timeout(a), ...(a.button && { button: a.button }), ...(a.modifiers && { modifiers: a.modifiers }) }
          await (a.double ? locate(page, a).dblclick(options) : locate(page, a).click(options))
        })
      )
  },
  {
    name: 'ui_fill',
    description: 'Escreve num campo. mode "fill" troca o valor de uma vez; "type" digita tecla a tecla (para campos que reagem a cada tecla, como editores de código).',
    inputSchema: schema(
      {
        ...SESSION,
        ...WINDOW,
        ...TARGET,
        ...TIMEOUT,
        ...SNAPSHOT_AFTER,
        value: { type: 'string', description: 'O texto.' },
        mode: { type: 'string', enum: ['fill', 'type'] },
        submit: { type: 'boolean', description: 'Apertar Enter depois.' }
      },
      ['session', 'value']
    ),
    run: (a, s) =>
      inSession(s, () =>
        act(s, a, async (page) => {
          if (!hasTarget(a)) await page.keyboard.type(a.value)
          else if (a.mode === 'type') await locate(page, a).pressSequentially(a.value, timeout(a))
          else await locate(page, a).fill(a.value, timeout(a))
          if (a.submit) await page.keyboard.press('Enter')
        })
      )
  },
  {
    name: 'ui_press',
    description: 'Aperta uma tecla ou atalho (ex.: Enter, Escape, Control+K, Control+Shift+E), no elemento apontado ou no que tem o foco.',
    inputSchema: schema({ ...SESSION, ...WINDOW, ...TARGET, ...TIMEOUT, ...SNAPSHOT_AFTER, key: { type: 'string' } }, ['session', 'key']),
    run: (a, s) => inSession(s, () => act(s, a, async (page) => void (hasTarget(a) ? await locate(page, a).press(a.key, timeout(a)) : await page.keyboard.press(a.key))))
  },
  {
    name: 'ui_hover',
    description: 'Passa o ponteiro (sintético) sobre um elemento, para abrir dicas e menus de hover.',
    inputSchema: schema({ ...SESSION, ...WINDOW, ...TARGET, ...TIMEOUT, ...SNAPSHOT_AFTER }),
    run: (a, s) => inSession(s, () => act(s, a, async (page) => void (await locate(page, a).hover(timeout(a)))))
  },
  {
    name: 'ui_drag',
    description: 'Arrasta um elemento até outro (to), ou por um deslocamento em pixels (dx, dy), como em divisórias e no canvas.',
    inputSchema: schema({
      ...SESSION,
      ...WINDOW,
      ...TARGET,
      ...TIMEOUT,
      ...SNAPSHOT_AFTER,
      to: { type: 'object', properties: TARGET, additionalProperties: false, description: 'O destino, apontado como um elemento.' },
      dx: { type: 'number' },
      dy: { type: 'number' }
    }),
    run: (a, s) =>
      inSession(s, () =>
        act(s, a, async (page) => {
          const from = locate(page, a)
          if (a.to) return void (await from.dragTo(locate(page, a.to), timeout(a)))
          const box = await from.boundingBox(timeout(a))
          if (!box) throw new UiError('o elemento não está visível para arrastar')
          const x = box.x + box.width / 2
          const y = box.y + box.height / 2
          await page.mouse.move(x, y)
          await page.mouse.down()
          await page.mouse.move(x + (a.dx ?? 0), y + (a.dy ?? 0), { steps: 8 })
          await page.mouse.up()
        })
      )
  },
  {
    name: 'ui_scroll',
    description: 'Rola: com dx/dy, a roda sobre o elemento (ou no centro da janela); só com o elemento, traz ele para a vista.',
    inputSchema: schema({ ...SESSION, ...WINDOW, ...TARGET, ...TIMEOUT, ...SNAPSHOT_AFTER, dx: { type: 'number' }, dy: { type: 'number' } }),
    run: (a, s) =>
      inSession(s, () =>
        act(s, a, async (page) => {
          if (hasTarget(a) && a.dx === undefined && a.dy === undefined) return void (await locate(page, a).scrollIntoViewIfNeeded(timeout(a)))
          if (hasTarget(a)) await locate(page, a).hover(timeout(a))
          else {
            const size = await page.evaluate(() => [innerWidth, innerHeight])
            await page.mouse.move(size[0] / 2, size[1] / 2)
          }
          await page.mouse.wheel(a.dx ?? 0, a.dy ?? 0)
        })
      )
  },
  {
    name: 'ui_select',
    description: 'Escolhe opções de um <select> (pelo valor ou pelo rótulo) ou marca/desmarca uma caixa (checked).',
    inputSchema: schema({ ...SESSION, ...WINDOW, ...TARGET, ...TIMEOUT, ...SNAPSHOT_AFTER, values: { type: 'array', items: { type: 'string' } }, checked: { type: 'boolean' } }),
    run: (a, s) =>
      inSession(s, () =>
        act(s, a, async (page) => {
          if (a.checked !== undefined) return void (await locate(page, a).setChecked(a.checked, timeout(a)))
          if (!a.values) throw new UiError('diga values (do select) ou checked (da caixa)')
          return `selecionado: ${(await locate(page, a).selectOption(a.values, timeout(a))).join(', ')}`
        })
      )
  },
  {
    name: 'ui_files',
    description: 'Põe arquivos num <input type="file"> (o diálogo do sistema não abre).',
    inputSchema: schema({ ...SESSION, ...WINDOW, ...TARGET, ...TIMEOUT, paths: { type: 'array', items: { type: 'string' } } }, ['session', 'paths']),
    run: (a, s) => inSession(s, () => act(s, a, async (page) => void (await locate(page, a).setInputFiles(a.paths, timeout(a)))))
  },
  {
    name: 'ui_dialog',
    description:
      'Responde de antemão os diálogos nativos do sistema, que não aparecem na página: open (os caminhos que "Abrir pasta/arquivo" devolve), ' +
      'save (o caminho de "Salvar como") e message (o índice do botão das caixas de mensagem). Vale até ser trocado; null cancela o diálogo. ' +
      'Sem resposta combinada, todo diálogo nativo volta cancelado (nenhuma janela do sistema abre) e fica anotado no ui_logs.',
    inputSchema: schema({
      ...SESSION,
      open: { type: ['array', 'null'], items: { type: 'string' } },
      save: { type: ['string', 'null'] },
      message: { type: ['integer', 'null'] }
    }),
    run: (a, s) =>
      inSession(s, async () => {
        const answers = Object.fromEntries(['open', 'save', 'message'].filter((k) => k in a).map((k) => [k, a[k]]))
        await s.app.evaluate((_electron, r) => {
          globalThis.__uiAnswers = { ...globalThis.__uiAnswers, ...r }
        }, answers)
        return text('ok')
      })
  },
  {
    name: 'ui_wait',
    description: 'Espera uma condição: um texto aparecer (text) ou sumir (gone), um elemento mudar de estado (state), ou um tempo fixo (ms).',
    inputSchema: schema({
      ...SESSION,
      ...WINDOW,
      ...TARGET,
      ...TIMEOUT,
      ...SNAPSHOT_AFTER,
      gone: { type: 'string', description: 'Texto que deve sumir.' },
      state: { type: 'string', enum: ['visible', 'hidden', 'attached', 'detached'], description: 'Estado esperado do elemento apontado (padrão visible).' },
      ms: { type: 'integer', description: 'Só esperar este tempo.' }
    }),
    run: (a, s) =>
      inSession(s, () =>
        act(s, a, async (page) => {
          const base = a.frame ? page.frameLocator(a.frame) : page
          if (a.gone !== undefined) await base.getByText(a.gone).first().waitFor({ state: 'hidden', ...timeout(a) })
          if (hasTarget(a)) await (a.nth === undefined && !a.ref ? locate(page, a).first() : locate(page, a)).waitFor({ state: a.state ?? 'visible', ...timeout(a) })
          if (a.ms) await page.waitForTimeout(Math.min(a.ms, 60_000))
        })
      )
  },
  {
    name: 'ui_read',
    description: 'Lê um dado de um elemento: text (texto visível), value (campo), attribute (com attribute), count (quantos casam), visible, enabled, checked, html ou box (posição e tamanho).',
    inputSchema: schema(
      {
        ...SESSION,
        ...WINDOW,
        ...TARGET,
        ...TIMEOUT,
        what: { type: 'string', enum: ['text', 'value', 'attribute', 'count', 'visible', 'enabled', 'checked', 'html', 'box'] },
        attribute: { type: 'string' }
      },
      ['session', 'what']
    ),
    run: (a, s) =>
      inSession(s, async () => {
        const el = locate(windowOf(s, a.window), a)
        const t = timeout(a)
        const read = {
          text: () => el.innerText(t),
          value: () => el.inputValue(t),
          attribute: () => el.getAttribute(a.attribute ?? '', t),
          count: () => el.count(),
          visible: () => el.isVisible(),
          enabled: () => el.isEnabled(t),
          checked: () => el.isChecked(t),
          html: async () => (await el.evaluate((node) => node.outerHTML, undefined, t)).slice(0, 20_000),
          box: () => el.boundingBox(t)
        }[a.what]
        if (!read) throw new UiError(`what desconhecido: ${a.what}`)
        return text(await read())
      })
  },
  {
    name: 'ui_eval',
    description:
      'Roda JavaScript na sessão e devolve o resultado em JSON. where "page" (padrão): uma expressão na janela (ou no iframe de frame). ' +
      'where "main": o corpo de uma função assíncrona no processo principal do Electron, com o módulo electron na variável electron (use return).',
    inputSchema: schema({ ...SESSION, ...WINDOW, code: { type: 'string' }, where: { type: 'string', enum: ['page', 'main'] }, frame: TARGET.frame }, ['session', 'code']),
    run: (a, s) =>
      inSession(s, async () => {
        const text = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] })
        if (a.where === 'main') return text((await s.app.evaluate((electron, code) => new Function('electron', `return (async () => { ${code} })()`)(electron), a.code)) ?? null)
        const page = windowOf(s, a.window)
        if (!a.frame) return text((await page.evaluate(a.code)) ?? null)
        const frame = await (await page.locator(a.frame).elementHandle(timeout(a)))?.contentFrame()
        if (!frame) throw new UiError(`${a.frame} não é um iframe`)
        return text((await frame.evaluate(a.code)) ?? null)
      })
  },
  {
    name: 'ui_audit',
    description:
      'Confere a tela aberta contra o padrão do design system e devolve só os desvios, com exemplos: cor, raio e fonte fora dos tokens, ' +
      'os estilos de botão e de aba em uso (muitos grupos = variantes à parte do componente dono), texto cortado, controle fora da janela, ' +
      'rolagem horizontal, controle sem nome acessível, alvo menor que 24 px, contraste abaixo de 4,5:1 e rótulo no idioma errado. ' +
      'focus: N aperta Tab N vezes e lista as paradas sem anel de foco (muda o foco da tela). Estado só por cor fica para a captura.',
    inputSchema: schema({
      ...SESSION,
      ...WINDOW,
      scope: { type: 'string', description: 'Seletor CSS da região (padrão: o painel visível do módulo).' },
      frame: TARGET.frame,
      focus: { type: 'integer', description: 'Quantos Tab apertar para conferir o anel de foco (padrão 0: não confere).' },
      examples: { type: 'integer', description: 'Exemplos por desvio (padrão 5).' }
    }),
    run: (a, s) =>
      inSession(s, async () => {
        const page = windowOf(s, a.window)
        const arg = { scope: a.scope ?? null, locale: s.locale, limit: a.examples ?? 5 }
        let target = page
        if (a.frame) {
          target = await (await page.locator(a.frame).elementHandle({ timeout: 5000 }))?.contentFrame()
          if (!target) throw new UiError(`${a.frame} não é um iframe`)
          arg.scope ??= 'body'
          arg.tokens = await page.evaluate(auditInPage, { scope: ':tokens', locale: s.locale, limit: 0 })
        }
        await target.evaluate(settleInPage, 1500)
        const report = await target.evaluate(auditInPage, arg)
        if (a.focus) report.focus = await auditFocus(page, Math.min(a.focus, 200))
        return text(report)
      })
  },
  {
    name: 'ui_sweep',
    description:
      'Clica, um a um, os controles de uma região (botões, abas, links, itens de menu, chaves) e diz o que cada clique mudou: ' +
      'changed (o que entrou na tela), none (nada mudou: candidato a botão morto), error (exceção de página), failed (o clique não completou), ' +
      'selected (aba ou opção já escolhida), disabled, gone (sumiu depois de outro clique) e skipped. Os destrutivos (excluir, remover, limpar, sair, trocar de pasta...) são pulados. ' +
      'Sem região, varre a janela inteira. Com audit, confere também o padrão do que cada clique abriu. reset é o elemento a clicar para voltar a tela quando um clique a trocou (por exemplo o botão do módulo).',
    inputSchema: schema({
      ...SESSION,
      ...WINDOW,
      ...TARGET,
      limit: { type: 'integer', description: 'Máximo de controles (padrão 40).' },
      skip: { type: 'string', description: 'Expressão regular de nomes a pular, além dos destrutivos.' },
      exclude: { type: 'array', items: { type: 'string' }, description: 'Chaves (key de um resultado anterior) a pular: para continuar numa sessão nova os que deram gone.' },
      ignore: { type: 'string', description: 'Expressão regular de linhas do snapshot que mudam sozinhas e não contam como efeito.' },
      reset: { type: 'object', properties: TARGET, additionalProperties: false, description: 'Elemento a clicar para voltar a tela ao ponto de partida.' },
      settleMs: { type: 'integer', description: 'Espera depois de cada clique, em ms (padrão 300).' },
      audit: { type: 'boolean', description: 'Auditar o padrão (como o ui_audit, na janela inteira) depois de cada clique que muda a tela: cada resultado traz em deviations só o desvio que aquele clique trouxe (menu, diálogo, aba, estado de erro).' }
    }),
    run: (a, s) =>
      inSession(s, async () => {
        const page = windowOf(s, a.window)
        return text(
          await sweep(page, s, {
            scope: hasTarget(a) ? locate(page, a) : null,
            limit: a.limit ?? 40,
            skip: a.skip ? new RegExp(a.skip, 'i') : null,
            ignore: a.ignore ? new RegExp(a.ignore, 'i') : null,
            settleMs: a.settleMs ?? 300,
            reset: a.reset ? () => locate(page, a.reset).click({ timeout: 3000 }) : null,
            exclude: new Set(a.exclude ?? []),
            audit: a.audit ? async () => (await page.evaluate(settleInPage, 1500), page.evaluate(auditInPage, { scope: null, locale: s.locale, limit: 200 })) : null,
            outsideCount: () => s.app.evaluate(() => [globalThis.__uiExternal?.length ?? 0, globalThis.__uiDialogs?.length ?? 0])
          })
        )
      })
  },
  {
    name: 'ui_logs',
    description: 'Os erros e avisos do console, as exceções da página, as quedas e os links externos que o app pediu para abrir (nenhum navegador abre) desde a abertura da sessão (ou desde o último clear).',
    inputSchema: schema({ ...SESSION, clear: { type: 'boolean', description: 'Esvaziar depois de ler.' } }),
    run: async (a, s) => {
      const lines = s.logs.map((l) => `${new Date(l.at).toISOString()} [${l.kind}] ${l.text}`)
      for (const url of await s.app.evaluate(() => globalThis.__uiExternal ?? []).catch(() => [])) lines.push(`[link externo] ${url}`)
      for (const call of await s.app.evaluate(() => globalThis.__uiDialogs ?? []).catch(() => [])) lines.push(`[diálogo nativo] ${call}`)
      if (a.clear) s.logs.length = 0
      return text(lines.join('\n') || 'sem erros nem avisos')
    }
  }
]

/** Chama uma ferramenta pelo nome. Erro de uso ou de espera volta como isError, com o texto do Playwright enxuto. */
export async function callTool(name, args) {
  const tool = TOOLS.find((t) => t.name === name)
  if (!tool) return { content: [{ type: 'text', text: `ferramenta desconhecida: ${name}` }], isError: true }
  try {
    const a = args && typeof args === 'object' ? args : {}
    const session = tool.inputSchema.required?.includes('session') ? getSession(a.session) : undefined
    return await tool.run(a, session)
  } catch (err) {
    // O Playwright colore o registro da chamada com códigos ANSI: fora.
    const message = String(err?.message ?? err).replace(/\u001b\[[0-9;]*m/g, '')
    return { content: [{ type: 'text', text: message.slice(0, 4000) }], isError: true }
  }
}
