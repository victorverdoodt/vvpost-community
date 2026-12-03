# Especificação: Rota de cancelamento como `/cancelar`

**Pasta**: `specs/005-rota-cancelar` | **Criada em**: 2026-12-03 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Cancelar por `POST /consultas/{id}/cancelar` (Prioridade: P1)

A rota de cancelamento passa de `/consultas/{id}/cancelamento` para `/consultas/{id}/cancelar`, com o mesmo corpo e as mesmas respostas. O caminho antigo deixa de existir.

**Por que esta prioridade**: nome de rota em forma de ação, consistente com o pedido do cliente da API.

**Teste independente**: `POST /consultas/{id}/cancelar` e `POST /consultas/{id}/cancelamento`.

**Cenários de aceite**:

1. **Dado** uma consulta, **quando** `POST /consultas/{id}/cancelar` com `{ motivo }` opcional, **então** as mesmas respostas de antes (`200`, `400 DADOS_INVALIDOS`, `404 CONSULTA_NAO_ENCONTRADA`, `409 CONSULTA_JA_CANCELADA`).
2. **Quando** `POST /consultas/{id}/cancelamento`, **então** a rota não existe (`404 ROTA_INEXISTENTE`).

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: `POST /consultas/{id}/cancelar` DEVE se comportar como o antigo cancelamento (FR-006 da spec 001).
- **FR-002**: `POST /consultas/{id}/cancelamento` NÃO DEVE mais existir.

## Critérios de sucesso *(obrigatório)*

- **SC-001**: `npm test` passa cobrindo os cenários de aceite acima.
