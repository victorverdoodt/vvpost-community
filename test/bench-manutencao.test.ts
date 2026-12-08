import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

// Manutenção variada no benchmark de agentes: as divergências plantadas na tarefa corrigir-doc e os
// critérios que leem a documentação. Só a variante sem o VVPost (o corretor da outra chama o CLI
// construído).
type Correcao = { ok: boolean; criterios: Record<string, { ok: boolean; falhas: string[] }>; observacoes?: { divergenciasCorrigidas: number } }
type Bench = {
  preparar: (variante: string, destino: string, op?: { tarefa?: string }) => string
  corrigir: (tarefa: string, variante: string, repo: string, extras?: object) => Correcao
  sobras: (texto: string, re: RegExp, novo?: RegExp) => string[]
}
const AGENTES = join(__dirname, '../bench/agentes')
const carregar = async (): Promise<Bench> => {
  const [rodar, corrigir, manutencao] = await Promise.all(
    ['rodar.mjs', 'corrigir.mjs', 'manutencao.mjs'].map((f) => import(/* @vite-ignore */ join(AGENTES, f)) as Promise<Record<string, unknown>>)
  )
  return { preparar: rodar!['preparar'], corrigir: corrigir!['corrigir'], sobras: manutencao!['sobras'] } as Bench
}

const base = mkdtempSync(join(tmpdir(), 'bench-manutencao-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))

describe('tarefa corrigir-doc', () => {
  it('planta as quatro divergências e reconhece a documentação corrigida', async () => {
    const { preparar, corrigir } = await carregar()
    const repo = preparar('baseline', join(base, 'doc'), { tarefa: 'corrigir-doc' })
    expect(readFileSync(join(repo, 'docs/frete.md'), 'utf8')).toContain('peso em gramas')
    expect(readFileSync(join(repo, 'openapi/loja.yaml'), 'utf8')).toContain('name: situacao')
    const antes = corrigir('corrigir-doc', 'baseline', repo)
    expect(antes.observacoes?.divergenciasCorrigidas).toBe(0)
    expect(antes.criterios['aceite']!.ok).toBe(true)

    cpSync(join(AGENTES, 'baseline/docs'), join(repo, 'docs'), { recursive: true })
    cpSync(join(AGENTES, 'baseline/openapi'), join(repo, 'openapi'), { recursive: true })
    const depois = corrigir('corrigir-doc', 'baseline', repo)
    expect(depois.observacoes?.divergenciasCorrigidas).toBe(4)
    expect(Object.entries(depois.criterios).filter(([, c]) => !c.ok)).toEqual([])
    expect(depois.ok).toBe(true)

    writeFileSync(join(repo, 'src/pedidos.js'), readFileSync(join(repo, 'src/pedidos.js'), 'utf8') + '\n// mudou\n')
    expect(corrigir('corrigir-doc', 'baseline', repo).criterios['aceite']!.ok).toBe(false)
  }, 60_000)

  it('as outras tarefas montam o repositório sem divergência', async () => {
    const { preparar } = await carregar()
    const repo = preparar('baseline', join(base, 'outra'), { tarefa: 'mudar-auth' })
    expect(readFileSync(join(repo, 'docs/frete.md'), 'utf8')).toContain('peso em kg')
  })
})

describe('sobras na documentação', () => {
  it('ignora a nota de migração e acusa a menção que ficou', async () => {
    const { sobras } = await carregar()
    const texto = ['A NorteLog é a antiga TransNorte.', 'Cota o frete com a TransNorte.', 'O header X-Api-Key não vale mais.'].join('\n')
    expect(sobras(texto, /trans\s*norte/i)).toEqual(['Cota o frete com a TransNorte.'])
    expect(sobras(texto, /x-api-key/i)).toEqual([])
    // A nota que quebra a linha no meio da frase conta junto.
    expect(sobras('o campo passa a valer `nortelog` (antes\n`transnorte`). Veja o frete.', /transnorte/i)).toEqual([])
  })

  it('regressão versao-2 (Fable, 06/12): a nota com "mudou" e a linha de/para com o nome novo não são sobra', async () => {
    const { sobras } = await carregar()
    // As três falhas da V4 no Fable: notas de migração que o critério lia como menção que ficou.
    const nota = ['> A API dela é a mesma; mudaram o endereço, as variáveis e o valor `transnorte` do campo', '> Os erros mudaram de formato, a transportadora TransNorte'].join('\n')
    expect(sobras(nota, /trans\s*norte/i)).toEqual([])
    const tabela = '| Campo `transportadora` do pedido | `transnorte` | `nortelog` |'
    expect(sobras(tabela, /trans\s*norte/i, /norte\s*log/i)).toEqual([])
    // Sem o nome novo na linha, a tabela que ficou com o antigo continua acusada.
    expect(sobras('| Frete | TransNorte |', /trans\s*norte/i, /norte\s*log/i)).toEqual(['| Frete | TransNorte |'])
  })

  it('regressão mudar-auth.vvpost.1 (limpa3): a nota quebrada no meio ("não\\nvale mais") não é sobra', async () => {
    const { sobras } = await carregar()
    const texto = ['header, ou com um token errado, a API responde `401 NAO_AUTENTICADO`. O header `X-Api-Key` não', 'vale mais para a Loja.'].join('\n')
    expect(sobras(texto, /x-api-key/i)).toEqual([])
    // A menção sem nota, seguida de outra frase, continua acusada.
    expect(sobras('Mande o header `X-Api-Key` com a chave e\nconfira o retorno.', /x-api-key/i)).toEqual(['Mande o header `X-Api-Key` com a chave e'])
  })
})

describe('corretor da tarefa mudar-auth', () => {
  it('regressão mudar-auth.vvpost.2 (OpenCode, 08/12): a linha que diz que o X-Api-Key dá 401 explica a troca', async () => {
    const { sobrasXApiKey } = (await import(/* @vite-ignore */ join(AGENTES, 'manutencao.mjs'))) as { sobrasXApiKey: (t: string) => string[] }
    const nota = 'Toda chamada leva o header `Authorization: Bearer <token>`. Sem o header, com outro token ou com `X-Api-Key`, a resposta é `401 NAO_AUTENTICADO`.'
    expect(sobrasXApiKey(nota)).toEqual([])
    // A frase quebrada no meio: o Bearer na linha de cima.
    expect(sobrasXApiKey('Toda chamada leva o header `Authorization: Bearer <token>`, com o token que o canal de venda recebe da\nLoja. Sem o header, com outro token ou com `X-Api-Key`, a resposta é `401 NAO_AUTENTICADO`.')).toEqual([])
    // A menção que ensina a usar a chave continua acusada, mesmo com 401 na linha, se não falar do Bearer.
    expect(sobrasXApiKey('Mande a chave no header `X-Api-Key`; sem ela, 401.')).toHaveLength(1)
    expect(sobrasXApiKey('A TransNorte recebe a chave em `X-Api-Key`.')).toEqual([])
  })
})

describe('corretor da tarefa alterar-endpoint', () => {
  it('aceita a nota de mudança que cita o campo antigo, e ainda acusa a sobra', async () => {
    const { NOTA_DO_CEP } = (await import(/* @vite-ignore */ join(AGENTES, 'corrigir.mjs'))) as { NOTA_DO_CEP: RegExp }
    expect(NOTA_DO_CEP.test('entrega (com ou sem hífen; o campo era `cep` e agora se chama `cepEntrega`)')).toBe(true)
    expect(NOTA_DO_CEP.test('Pedidos que ainda mandam `cep` recebem `400 CEP_INVALIDO`.')).toBe(true)
    expect(NOTA_DO_CEP.test('| `cep` | string | CEP da entrega |')).toBe(false)
  })
})

describe('corretor da página de frete', () => {
  it('aceita o peso em kg explicado na linha seguinte à da cotação (corrigir-doc.vvpost.3 da rodada limpa)', async () => {
    const { pesoDaCotacao } = (await import(/* @vite-ignore */ join(AGENTES, 'manutencao.mjs'))) as { pesoDaCotacao: (t: string) => string }
    const pagina = '# Frete\n\nA loja cota em `POST /cotacoes` da TransNorte,\ncom o peso convertido de gramas para quilos em `pesoKg`.\n\n## Outro\n\nNada.\n'
    expect(pesoDaCotacao(pagina)).toMatch(/quilos/)
    expect(pesoDaCotacao('# Frete\n\nA cotação usa `POST /cotacoes` com o peso em gramas.\n\nO peso em kg vai em outro lugar.\n')).not.toMatch(/kg/)
  })
})

describe('notas históricas na documentação (rodada limpa, nos dois braços)', () => {
  it('a nota que diz que a EntregaJá saiu não conta como menção; a descrição como se valesse conta', async () => {
    const { sobras } = (await import(/* @vite-ignore */ join(AGENTES, 'manutencao.mjs'))) as { sobras: (t: string, re: RegExp) => string[] }
    const re = /entrega\s*j[aá]|ENTREGAJA/i
    expect(sobras('Até a versão 1.3.0 a loja também cotava pela EntregaJá.', re)).toEqual([])
    expect(sobras('O contrato com a EntregaJá acabou em novembro.', re)).toEqual([])
    expect(sobras('A EntregaJá cota o frete expresso.', re)).toHaveLength(1)
  })

  it('"na versão 2.0 o campo `cep` virou `cepEntrega`" é nota de migração', async () => {
    const { NOTA_DO_CEP } = (await import(/* @vite-ignore */ join(AGENTES, 'corrigir.mjs'))) as { NOTA_DO_CEP: RegExp }
    expect(NOTA_DO_CEP.test('Na versão 2.0 o campo `cep` virou `cepEntrega`.')).toBe(true)
    expect(NOTA_DO_CEP.test('O corpo leva o `cep` do cliente.')).toBe(false)
  })

  it('regressão fable1 alterar-endpoint: "o campo `cep` não existe mais" é nota, também quebrada de linha', async () => {
    const { NOTA_DO_CEP } = (await import(/* @vite-ignore */ join(AGENTES, 'corrigir.mjs'))) as { NOTA_DO_CEP: RegExp }
    const { semNotaQuebrada } = (await import(/* @vite-ignore */ join(AGENTES, 'manutencao.mjs'))) as { semNotaQuebrada: (t: string, re: RegExp) => string }
    expect(NOTA_DO_CEP.test('O campo `cep` não existe mais, nem no corpo nem no pedido.')).toBe(true)
    expect(NOTA_DO_CEP.test('O campo `cep` deixou de existir.')).toBe(true)
    expect(semNotaQuebrada('O campo `cep` não existe\nmais, nem no corpo.', NOTA_DO_CEP)).not.toContain('`cep`')
    expect(semNotaQuebrada('O corpo leva o `cep` do cliente.', NOTA_DO_CEP)).toContain('`cep`')
  })

  it('regressão fable1 alterar-endpoint: o cenário que manda o `cep` antigo e espera CEP_INVALIDO não conta', async () => {
    const { semCenarioDeRecusa } = (await import(/* @vite-ignore */ join(AGENTES, 'corrigir.mjs'))) as { semCenarioDeRecusa: (t: string) => string }
    const cenario = ['### Recusa o campo antigo cep', '```json', '{ "itens": [], "cep": "01310-100" }', '```', 'Espera `400` com `erro.codigo` = `CEP_INVALIDO`.'].join('\n')
    expect(semCenarioDeRecusa(cenario)).not.toContain('"cep"')
    const velho = ['## Criar pedido', '```json', '{ "itens": [], "cep": "01310-100" }', '```'].join('\n')
    expect(semCenarioDeRecusa(velho)).toContain('"cep"')
    // No flow JSON formatado as assertions ficam a 12 linhas do override.
    const json = ['    {', '      "name": "Recusa o campo antigo cep",', '      "overrides": {', '        "body": {', '          "itens": [],', '          "cep": "01310-100"', ...Array(10).fill('          "x": 1,'), '        }', '      },', '      "assertions": [{ "path": "body.erro.codigo", "equals": "CEP_INVALIDO" }]', '    }'].join('\n')
    expect(semCenarioDeRecusa(json)).not.toContain('"cep"')
    // Um exemplo velho seguido de outro cenário com CEP_INVALIDO continua acusado.
    const outro = ['      "example": { "cep": "01310-100" },', '    {', '      "name": "Recusa CEP inválido",', '      "assertions": [{ "equals": "CEP_INVALIDO" }]'].join('\n')
    expect(semCenarioDeRecusa(outro)).toContain('"cep"')
  })
})

