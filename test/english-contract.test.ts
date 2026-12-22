import { describe, expect, it } from 'vitest'
import { CONTRACT_FIELDS, englishData, upgradeArgs } from '../src/main/mcp/english-contract'
import { LEGACY_TOOL_NAMES } from '../src/main/mcp/legacy-names'
import { TOOL_TEXT } from '../src/main/mcp/tools'

describe('englishData', () => {
  it('não perde valor quando dois campos em português viram o mesmo nome em inglês', () => {
    // Todos os grupos que colidem no mapa: cada valor tem que sair, com o nome em inglês ou o de origem.
    const groups = new Map<string, string[]>()
    for (const [pt, en] of Object.entries(CONTRACT_FIELDS)) groups.set(en, [...(groups.get(en) ?? []), pt])
    const colliding = [...groups.entries()].filter(([, pts]) => pts.length > 1)
    expect(colliding.length).toBeGreaterThan(0)
    for (const [en, pts] of colliding) {
      const input = Object.fromEntries(pts.map((pt, i) => [pt, `v${i}`]))
      const out = englishData(input) as Record<string, unknown>
      expect(Object.values(out).sort(), `${pts.join(', ')} → ${en}`).toEqual(pts.map((_, i) => `v${i}`).sort())
      expect(out[en]).toBe('v0')
    }
  })

  it('pulados e ignorados juntos, também aninhados: o primeiro vira skipped e o outro fica com o nome de origem', () => {
    expect(englishData({ x: { pulados: ['a'], ignorados: ['b'] } })).toEqual({ x: { skipped: ['a'], ignorados: ['b'] } })
    expect(englishData({ ignorados: 'só um' })).toEqual({ skipped: 'só um' })
  })

  it('um campo em inglês que já veio na resposta não é sobrescrito pela tradução', () => {
    expect(englishData({ empty: true, vazia: false, vazio: 0 })).toEqual({ empty: true, vazia: false, vazio: 0 })
    expect(englishData({ vazia: false, empty: true })).toEqual({ vazia: false, empty: true })
  })

  it('mantém as chaves símbolo da resposta (texto pronto e imagens)', () => {
    const out = englishData({ texto: 'oi', [TOOL_TEXT]: 'pronto' }) as Record<string | symbol, unknown>
    expect(out[TOOL_TEXT]).toBe('pronto')
    expect(out['text']).toBe('oi')
  })
})

describe('upgradeArgs', () => {
  const schema = {
    type: 'object',
    properties: {
      text: { type: 'string' },
      mode: { type: 'string', enum: ['code', 'documentation'] },
      files: { type: 'array', items: { type: 'object', properties: { path: { type: 'string' }, text: { type: 'string' } } } }
    }
  }

  it('troca chaves e valores em português pelos do contrato e diz o que trocou', () => {
    const { args, renamed } = upgradeArgs('start_project', schema, { texto: 'oi', modo: 'codigo', arquivos: [{ caminho: 'a.md', texto: 'x' }] })
    expect(args).toEqual({ text: 'oi', mode: 'code', files: [{ path: 'a.md', text: 'x' }] })
    expect(renamed).toEqual(expect.arrayContaining(['texto → text', 'modo → mode', 'mode: "codigo" → "code"', 'files[].caminho → files[].path']))
  })

  it('não mexe no que o esquema já conhece nem quando os dois nomes vieram', () => {
    expect(upgradeArgs('x', schema, { text: 'a', texto: 'b' })).toEqual({ args: { text: 'a', texto: 'b' }, renamed: [] })
    expect(upgradeArgs('x', schema, { text: 'a', outro: 1 })).toEqual({ args: { text: 'a', outro: 1 }, renamed: [] })
  })
})

describe('LEGACY_TOOL_NAMES', () => {
  it('cobre as ferramentas renomeadas no contrato em inglês', () => {
    expect(LEGACY_TOOL_NAMES).toMatchObject({
      enviar_arquivo: 'upload_file',
      iniciar_projeto: 'start_project',
      juntar_resultado: 'merge_result',
      proximo_pedido: 'relay_receive',
      baixar_anexo: 'relay_download_attachment',
      vvbuilder_pegar_tarefa: 'vvbuilder_claim_task',
      vvbuilder_entregar: 'vvbuilder_submit_task'
    })
    // Nenhum nome antigo aponta para outro antigo.
    for (const now of Object.values(LEGACY_TOOL_NAMES)) expect(Object.hasOwn(LEGACY_TOOL_NAMES, now)).toBe(false)
  })
})
