import { describe, expect, it } from 'vitest'
import { blockKind, blockPreviewSource } from '../src/renderer/src/modules/docs/diagram/block-preview'

describe('blockPreviewSource', () => {
  it('põe a primeira linha do tipo pelo grupo da paleta', () => {
    expect(blockPreviewSource('  passo[Processo]', 'Fluxograma')).toBe('flowchart LR\n  passo[Processo]')
    expect(blockPreviewSource('  participant API', 'Sequência')).toBe('sequenceDiagram\n  participant API')
    expect(blockPreviewSource('  Pendente', 'Estados')).toBe('stateDiagram-v2\n  Pendente')
  })

  it('cria o que o trecho cita e não define', () => {
    expect(blockPreviewSource('  service banco(vv:banco)[Banco] in nuvem', 'Arquitetura')).toBe(
      'architecture-beta\n  group nuvem(cloud)[nuvem]\n  service banco(vv:banco)[Banco] in nuvem'
    )
    expect(blockPreviewSource('  servidor:R --> L:banco', 'Arquitetura')).toBe(
      'architecture-beta\n  service servidor(server)[servidor]\n  service banco(server)[banco]\n  servidor:R --> L:banco'
    )
    expect(blockPreviewSource('  Rel(usuario, sistema, "Usa", "HTTPS")', 'C4')).toBe(
      'C4Context\n  System(usuario, "usuario")\n  System(sistema, "sistema")\n  Rel(usuario, sistema, "Usa", "HTTPS")'
    )
    expect(blockPreviewSource('  classDef destaque fill:#0b5fff\n  class passo destaque', 'Fluxograma')).toBe(
      'flowchart LR\n  passo[passo]\n  classDef destaque fill:#0b5fff\n  class passo destaque'
    )
  })

  it('deixa como está o bloco que já é um diagrama inteiro', () => {
    expect(blockPreviewSource('erDiagram\n  A ||--o{ B : tem', 'Qualquer')).toBe('erDiagram\n  A ||--o{ B : tem')
  })
})

describe('blockKind', () => {
  it('reconhece o tipo pela sintaxe quando o grupo é de um plugin', () => {
    expect(blockKind('  Container(api, "API")', 'AWS')).toBe('c4')
    expect(blockKind('  service fila(aws:sqs)[Fila]', 'AWS')).toBe('architecture')
    expect(blockKind('  API->>Fila: evento', 'Kafka')).toBe('sequence')
    expect(blockKind('  CLIENTE ||--o{ PEDIDO : faz', 'Banco')).toBe('er')
    expect(blockKind('  lambda@{ icon: "aws:lambda" }', 'AWS')).toBe('flowchart')
  })
})
