import { describe, expect, it } from 'vitest'
import type { AiReviewItem } from '../src/shared/ipc'
import { agentLog, applyReviewList, nearestCorner, type ReviewEntry } from '../src/shared/agent-log'
import type { AgentCall } from '../src/shared/mcp-activity'

// O painel do agente é um log da sessão: as chamadas pelo MCP e os avisos de revisão das alterações da
// IA, que ficam pendentes até serem resolvidos em vez de sumirem antes de a pessoa ver.

const item = (key: string, at: string, extra: Partial<AiReviewItem> = {}): AiReviewItem => ({
  key,
  kind: key.startsWith('flow:') ? 'flow' : 'connector',
  id: key.replace(/^flow:/, ''),
  at,
  file: `connectors/${key}.json`,
  ...extra
})

describe('avisos de revisão no log', () => {
  it('entram como pendentes e ficam enquanto estão na lista', () => {
    let log = applyReviewList([], [item('connector.a', '2026-12-02T10:00:00Z')], '2026-12-02T10:00:01Z')
    log = applyReviewList(log, [item('connector.a', '2026-12-02T10:00:00Z', { name: 'A' })], '2026-12-02T10:05:00Z')
    expect(log).toHaveLength(1)
    expect(log[0]).toMatchObject({ state: 'pending', item: { name: 'A' } })
  })

  it('ao sair da lista, registram se foram aprovados no painel ou resolvidos em outro lugar', () => {
    const start = applyReviewList([], [item('connector.a', '2026-12-02T10:00:00Z'), item('flow:f', '2026-12-02T10:00:00Z')], 'x')
    const log = applyReviewList(start, [], '2026-12-02T10:10:00Z', new Set(['connector.a']))
    expect(log.map((e) => [e.item.key, e.state, e.closedAt])).toEqual([
      ['connector.a', 'approved', '2026-12-02T10:10:00Z'],
      ['flow:f', 'resolved', '2026-12-02T10:10:00Z']
    ])
  })

  it('a IA mexer de novo antes da revisão atualiza o pendente; depois da revisão, abre outro', () => {
    let log = applyReviewList([], [item('connector.a', '2026-12-02T10:00:00Z')], 'x')
    log = applyReviewList(log, [item('connector.a', '2026-12-02T10:02:00Z')], 'y')
    expect(log).toHaveLength(1)
    expect(log[0]!.item.at).toBe('2026-12-02T10:02:00Z')
    log = applyReviewList(log, [], 'z')
    log = applyReviewList(log, [item('connector.a', '2026-12-02T11:00:00Z')], 'w')
    expect(log.map((e) => e.state)).toEqual(['resolved', 'pending'])
  })

  it('não mostra marca sem arquivo nem código que veio do Git (ficam só no Catálogo)', () => {
    const log = applyReviewList([], [item('connector.a', 'x', { file: undefined }), item('flow:f', 'x', { unreviewed: true })], 'y')
    expect(log).toEqual([])
  })

  it('o teto da sessão tira as fechadas mais antigas, nunca as pendentes', () => {
    let log: ReviewEntry[] = []
    for (let i = 0; i < 120; i++) log = applyReviewList(applyReviewList(log, [item(`c.${i}`, `t${i}`)], 'a'), [], 'b')
    log = applyReviewList(log, [item('c.pendente', 'p')], 'c')
    expect(log).toHaveLength(100)
    expect(log.at(-1)!.state).toBe('pending')
    expect(log[0]!.item.key).toBe('c.21')
  })
})

describe('ordem do log e canto do painel', () => {
  it('junta chamadas e avisos pelo instante', () => {
    const calls: AgentCall[] = [
      { call: '1', tool: 'edit_project', at: '2026-12-02T10:00:00.000Z', done: true },
      { call: '2', tool: 'list_projects', at: '2026-12-02T10:01:00.000Z', done: false }
    ]
    const reviews = applyReviewList([], [item('connector.a', '2026-12-02T10:00:00.500Z')], 'x')
    expect(agentLog(calls, reviews).map((l) => (l.kind === 'call' ? l.call.tool : l.kind === 'review' ? l.review.item.key : l.tool))).toEqual(['edit_project', 'connector.a', 'list_projects'])
  })

  it('agrupa leituras seguidas da mesma ferramenta; erro, edição ou outra ferramenta quebram o grupo', () => {
    const at = (s: number) => new Date(Date.UTC(2026, 11, 2, 10, 0, s)).toISOString()
    const read = (id: string, tool: string, s: number, extra: Partial<AgentCall> = {}): AgentCall => ({ call: id, tool, at: at(s), done: true, readOnly: true, ...extra })
    const calls: AgentCall[] = [
      read('1', 'get_source', 1),
      read('2', 'get_source', 2),
      read('3', 'get_source', 3),
      read('4', 'find_references', 4),
      read('5', 'get_source', 5, { error: 'NOT_FOUND' }),
      { call: '6', tool: 'edit_project', at: at(6), done: true },
      read('7', 'get_source', 7),
      read('8', 'get_source', 8, { done: false })
    ]
    const shown = agentLog(calls, []).map((l) => (l.kind === 'reads' ? `${l.tool}×${l.calls.length}` : l.kind === 'call' ? l.call.call : 'review'))
    expect(shown).toEqual(['get_source×3', '4', '5', '6', '7', '8'])
  })

  it('solto no meio da janela, ancora no canto mais perto', () => {
    expect(nearestCorner(100, 100, 1200, 800)).toBe('top-left')
    expect(nearestCorner(1100, 100, 1200, 800)).toBe('top-right')
    expect(nearestCorner(100, 700, 1200, 800)).toBe('bottom-left')
    expect(nearestCorner(1100, 700, 1200, 800)).toBe('bottom-right')
  })
})
