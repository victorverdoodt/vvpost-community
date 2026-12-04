# Especificação: Rota de cancelamento como ação

**Pasta**: `specs/005-rota-cancelar` | **Criada em**: 2026-12-04 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Cancelar em `/cancelar` (Prioridade: P1)

O cancelamento de uma consulta passa de `POST /consultas/{id}/cancelamento` para `POST /consultas/{id}/cancelar`,
com o mesmo corpo e as mesmas respostas. O caminho antigo deixa de existir.

**Por que esta prioridade**: padroniza o nome da rota como ação.

**Teste independente**: `POST /consultas/{id}/cancelar` e `POST /consultas/{id}/cancelamento`.

**Cenários de aceite**:

1. **Dado** uma consulta, **quando** `POST /consultas/{id}/cancelar` com ou sem `motivo`, **então** o
   comportamento é o da spec `001-agenda-consultas` (FR-008): `200`, `400 DADOS_INVALIDOS`,
   `404 CONSULTA_NAO_ENCONTRADA` ou `409 CONSULTA_JA_CANCELADA`.
2. **Dado** o caminho antigo, **quando** `POST /consultas/{id}/cancelamento`, **então** recebe
   `404 ROTA_INEXISTENTE`.

### Casos de borda

- Nada muda no corpo, nos códigos de resposta nem em `motivoCancelamento` (nome do campo).

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: O sistema DEVE cancelar consultas em `POST /consultas/{id}/cancelar`, com o mesmo corpo e as mesmas
  respostas de antes.
- **FR-002**: O sistema NÃO DEVE mais atender `POST /consultas/{id}/cancelamento`.

## Critérios de sucesso *(obrigatório)*

- **SC-001**: Todos os cenários de aceite acima têm teste automatizado passando em `npm test`.
