import { describe, expect, it } from 'vitest'
import { connectorSetupStep, normalizeChatSetup, normalizeChatThreads, normalizeChatView, normalizeExplorerItems, normalizeStatus } from '@vvpost/core/plugins/pages'
import { centralThreads, chatKey, elapsed, setupPending, stepSummary } from '../src/renderer/src/app/shell/plugin-chat-view'

describe('preparo, etapas e tom "rodando" no chat de plugin (auditoria V4, V8, V9, V12)', () => {
  it('chat.threads: setup com até 8 passos, só texto, e a primeira ação que serve', () => {
    const setup = normalizeChatSetup({
      threads: [],
      setup: [
        { id: 'orquestrador', label: 'Orquestrador respondendo', done: true, x: 1 },
        { id: 'worker', label: 'Worker online', done: false, detail: 'Nenhum worker conectado.', action: { label: 'Ver o ao vivo', route: 'aovivo', doc: '' } },
        { id: 'agente', label: 'Agente com login', done: 'sim', action: { label: 'Agentes e login', doc: 'agentes', route: 'x' } },
        { id: 'conector', label: 'Conector', action: { label: 'Importar', import: true } },
        { id: 'tunel', label: 'Relay no ar', action: { label: 'Ligar o túnel', relay: true } },
        { id: 'ruim', label: 'Sem rótulo de ação', action: { route: 'x' } },
        { id: 'worker', label: 'repetido' },
        { label: 'sem id' }
      ]
    })
    expect(setup).toEqual([
      { id: 'orquestrador', label: 'Orquestrador respondendo', done: true },
      { id: 'worker', label: 'Worker online', done: false, detail: 'Nenhum worker conectado.', action: { label: 'Ver o ao vivo', route: 'aovivo' } },
      { id: 'agente', label: 'Agente com login', done: false, action: { label: 'Agentes e login', doc: 'agentes' } },
      { id: 'conector', label: 'Conector', done: false, action: { label: 'Importar', import: true } },
      { id: 'tunel', label: 'Relay no ar', done: false, action: { label: 'Ligar o túnel', relay: true } },
      { id: 'ruim', label: 'Sem rótulo de ação', done: false }
    ])
    expect(normalizeChatSetup({ setup: Array.from({ length: 12 }, (_, i) => ({ id: `s${i}`, label: `S${i}` })) })).toHaveLength(8)
    expect(normalizeChatSetup([{ id: 'a', label: 'A' }])).toEqual([])
  })

  it('o passo do conector: feito quando o workspace o tem; senão, com o que fazer', () => {
    expect(connectorSetupStep('vvbuilder', true)).toEqual({ id: 'connector', label: 'Conector vvbuilder no workspace', done: true })
    const falta = connectorSetupStep('vvbuilder', false)
    expect(falta.done).toBe(false)
    expect(falta.action).toEqual({ label: 'Importar o contrato', import: true })
    expect(falta.detail).toContain('vvbuilder')
  })

  it('setupPending: só quando algum passo não está feito', () => {
    expect(setupPending(undefined)).toBe(false)
    expect(setupPending([])).toBe(false)
    expect(setupPending([{ id: 'a', label: 'A', done: true }])).toBe(false)
    expect(setupPending([{ id: 'a', label: 'A', done: true }, { id: 'b', label: 'B', done: false }])).toBe(true)
  })

  it('tom "rodando" vale no Explorador, no chat e na barra de status; cor desconhecida segue fora', () => {
    expect(normalizeChatThreads([{ id: 'job:1', title: '#1', tone: 'running' }])[0]!.tone).toBe('running')
    expect(normalizeExplorerItems([{ id: 'a', label: 'A', tone: 'running' }])[0]!.tone).toBe('running')
    expect(normalizeStatus({ text: 'VVBuilder: 1 rodando', tone: 'running' })!.tone).toBe('running')
    expect(normalizeChatThreads([{ id: 'job:1', title: '#1', tone: 'roxo' }])[0]!.tone).toBeUndefined()
  })

  it('chat.thread: etapas da esteira (até 12), só estados conhecidos e since que é data', () => {
    const view = normalizeChatView({
      title: '#7',
      messages: [],
      steps: [
        { label: 'Planner', state: 'done' },
        { label: 'Coder', state: 'current', since: '2026-12-09T10:00:00Z' },
        { label: 'Gates', state: 'todo', since: 'ontem' },
        { label: 'Revisor', state: 'quase' },
        { state: 'todo' }
      ]
    })
    expect(view.steps).toEqual([
      { label: 'Planner', state: 'done' },
      { label: 'Coder', state: 'current', since: '2026-12-09T10:00:00Z' },
      { label: 'Gates', state: 'todo' }
    ])
    expect(normalizeChatView({ title: 'T', messages: [], steps: Array.from({ length: 20 }, (_, i) => ({ label: `E${i}`, state: 'todo' })) }).steps).toHaveLength(12)
    expect(normalizeChatView({ title: 'T', messages: [] }).steps).toBeUndefined()
  })

  it('elapsed e stepSummary: o tempo da etapa e a posição dela na esteira', () => {
    const at = Date.parse('2026-12-09T10:00:00Z')
    expect(elapsed('2026-12-09T10:00:00Z', at + 20_000)).toBe('agora')
    expect(elapsed('2026-12-09T10:00:00Z', at + 4 * 60_000)).toBe('4 min')
    expect(elapsed('2026-12-09T10:00:00Z', at + 72 * 60_000)).toBe('1 h 12 min')
    expect(elapsed('2026-12-09T10:00:00Z', at + 120 * 60_000)).toBe('2 h')
    expect(elapsed(undefined, at)).toBeNull()
    expect(stepSummary([{ label: 'Planner', state: 'done' }, { label: 'Coder', state: 'current' }, { label: 'Gates', state: 'todo' }])).toBe('Em Coder (etapa 2 de 3)')
    expect(stepSummary([{ label: 'Planner', state: 'done' }, { label: 'Gates', state: 'failed' }])).toBe('Falhou em Gates (etapa 2 de 2)')
    expect(stepSummary([{ label: 'Planner', state: 'done' }])).toBe('Todas as etapas feitas')
  })

  it('chatKey: uma aba por página de plugin com chat', () => {
    expect(chatKey({ pluginId: 'vvpost-vvbuilder', pageId: 'console' })).toBe('chat:vvpost-vvbuilder/console')
    expect(chatKey({ pluginId: 'outro', pageId: 'console' })).not.toBe(chatKey({ pluginId: 'vvpost-vvbuilder', pageId: 'console' }))
  })
})

it('unifica conversas sem misturar destinos e prioriza as que precisam de resposta', () => {
  const local = [{id:'a', title:'Livre'}, {id:'relay-pareamento', title:'Parear', waiting:true}]
  const rows = centralThreads(local, [
    {id:'a', title:'Execução', tone:'running'},
    {id:'job:3', title:'Aprovar', waiting:true},
    {id:'relay-pareamento', title:'Parear'}
  ])
  expect(rows.map(th => th.id)).toEqual(['relay-pareamento', 'vvbuilder/job:3', 'vvbuilder/a', 'a'])
  expect(local[0]?.id).toBe('a')
})
