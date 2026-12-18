import { describe, expect, it } from 'vitest'
import { normalizeChatView } from '@vvpost/core/plugins/pages'
import { chatBlocks, chatSpans } from '../src/renderer/src/app/shell/chat-markdown'
import { noticeOf } from '../src/renderer/src/app/shell/plugin-chat-view'

describe('balão: texto dos agentes legível, o agora da execução e trocar para a branch entregue', () => {
  it('o markdown dos agentes vira blocos: parágrafo, título, listas (com continuação) e bloco de código', () => {
    const blocks = chatBlocks(
      '## Achados\nO corpo do **POST** é lido.\n\n- `baseUrl` só no ambiente\n  e não no conector\n- O MCP com `startApi`\n\n1. primeiro\n2) segundo\n\n```js\nconst a = 1\n```'
    )
    expect(blocks).toEqual([
      { kind: 'h', text: 'Achados' },
      { kind: 'p', text: 'O corpo do **POST** é lido.' },
      { kind: 'ul', items: ['`baseUrl` só no ambiente e não no conector', 'O MCP com `startApi`'] },
      { kind: 'ol', items: ['primeiro', 'segundo'] },
      { kind: 'code', text: 'const a = 1' }
    ])
  })

  it('trechos: código fica literal, negrito e itálico, e asterisco solto continua texto', () => {
    expect(chatSpans('**Becos sem saída:** use `a**b*` e *só* isso, 2 * 3')).toEqual([
      { kind: 'b', text: 'Becos sem saída:' },
      { kind: 'text', text: ' use ' },
      { kind: 'code', text: 'a**b*' },
      { kind: 'text', text: ' e ' },
      { kind: 'i', text: 'só' },
      { kind: 'text', text: ' isso, 2 * 3' }
    ])
    expect(chatSpans('arquivo_com_sublinhado.js')).toEqual([{ kind: 'text', text: 'arquivo_com_sublinhado.js' }])
  })

  it('chat.thread: live com texto curto, data válida e até 30 arquivos sem repetir; sem texto, nada', () => {
    const files = Array.from({ length: 40 }, (_, i) => `src/f${i}.js`)
    const view = normalizeChatView({ title: '#2', messages: [], actions: [], live: { text: 'Coder: editando src/app.js', at: '2026-12-09T20:50:00Z', files: ['src/app.js', 'src/app.js', 3, '', ...files] } })
    expect(view.live?.text).toBe('Coder: editando src/app.js')
    expect(view.live?.at).toBe('2026-12-09T20:50:00Z')
    expect(view.live?.files?.slice(0, 3)).toEqual(['src/app.js', '3', 'src/f0.js'])
    expect(view.live?.files).toHaveLength(30)
    expect(normalizeChatView({ title: 'x', messages: [], actions: [], live: { at: 'ontem' } }).live).toBeUndefined()
    expect(normalizeChatView({ title: 'x', messages: [], actions: [], live: { text: 'ok', at: 'ontem' } }).live).toEqual({ text: 'ok' })
  })

  it('a branch trazida vira um aviso com a branch (e o projeto), mesmo com a mensagem do plugin', () => {
    expect(noticeOf({ message: 'Trouxe.', received: { branch: 'vvbuilder/job-2', head: 'abc', bytes: 1 } })).toEqual({ text: 'Trouxe.', tone: 'success', branch: { name: 'vvbuilder/job-2' } })
    expect(noticeOf({ received: { branch: 'vvbuilder/job-3', project: 'api' } })?.branch).toEqual({ name: 'vvbuilder/job-3', project: 'api' })
    expect(noticeOf({})).toBeNull()
  })

  it('Trazer para o projeto num clique: juntou diz em que branch entrou, sem botões; o que não entrou é aviso com a branch', () => {
    expect(noticeOf({ message: 'No balão, clique em Juntar.', received: { branch: 'vvbuilder/principal', into: 'main', merged: true } })).toEqual({
      text: 'vvbuilder/principal entrou em main: o Explorador já mostra o que chegou.',
      tone: 'success'
    })
    expect(noticeOf({ message: 'Trouxe.', received: { branch: 'vvbuilder/job-6', into: 'main', mergeError: 'vvbuilder/job-6 entrou em main com conflito em doc.md' } })).toEqual({
      text: 'vvbuilder/job-6 entrou em main com conflito em doc.md',
      tone: 'warning',
      branch: { name: 'vvbuilder/job-6' }
    })
  })

  it('regressão (job #7): no Git da pasta do job, o aviso diz o repositório e oferece abrir esse Git no painel', () => {
    const path = 'E:/Work/Zappts/elfa-medalhao-esmeralda'
    expect(noticeOf({ message: 'Troque para ela.', received: { branch: 'vvbuilder/job-7', path, into: 'master', merged: true } })).toEqual({
      text: `vvbuilder/job-7 entrou em master no repositório ${path}: o Explorador já mostra o que chegou.`,
      tone: 'success',
      branch: { name: 'vvbuilder/job-7', path, merged: true }
    })
    // Num VVPost que só trouxe (sem merge), a branch segue com a pasta, e o balão oferece abrir o Git dela.
    expect(noticeOf({ received: { branch: 'vvbuilder/job-7', path } })?.branch).toEqual({ name: 'vvbuilder/job-7', path })
  })
})
