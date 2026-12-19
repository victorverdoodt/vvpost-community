import { centralOptions } from '../src/main/central/chat'
import { RELAY_CLI } from '../src/main/central/clis'
import { esteiraPromptLocal, esteiraInstrucaoRelay } from '../src/main/central/esteira'
import { expect, test } from 'vitest'
import { nativeArgs } from '../src/main/mcp/english-contract'

test('MCP starts a conversation unless a pipeline is explicitly requested', () => {
  const schema = { properties: { sem_esteira: { type: 'boolean' } } }
  expect(nativeArgs('vvbuilder_start_project', schema, {})).toEqual({ sem_esteira: true })
  expect(nativeArgs('vvbuilder_start_project', schema, { skip_pipeline: false })).toEqual({ sem_esteira: false })
})

test('plan and question are explicit and the agent picker shows activity', () => {
  const choices = centralOptions([RELAY_CLI], { cli: 'relay' }, 'sem', 'pedir', [{ id: 'abcdef123456', name: 'Muse', active: true }])
  expect(choices.find(o => o.id === 'destino')?.choices.at(-1)?.label).toContain('Muse · ')
  expect(esteiraPromptLocal('plan')).toContain('Não faça alterações')
  expect(esteiraInstrucaoRelay('question', 1)).toContain('read-only')
})
