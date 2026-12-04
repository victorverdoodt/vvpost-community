# Especificação: Renomear a rota de cancelamento

**Pasta**: `specs/005-renomear-cancelamento` | **Criada em**: 2026-12-04 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Cancelar em `/cancelar` (Prioridade: P1)

A rota de cancelamento passa a ter o nome de verbo `cancelar`, como a ação que executa. Corpo, respostas e regras não mudam.

**Por que esta prioridade**: padroniza o nome da rota; o caminho antigo é removido.

**Teste independente**: cancelar por `/cancelar` e confirmar que `/cancelamento` responde `404`.

**Cenários de aceite**:

1. **Dado** uma consulta `agendada` ou `confirmada`, **quando** `POST /consultas/{id}/cancelar` com `{ motivo }`, **então** `200` com a consulta `cancelada` e `motivoCancelamento`, como antes.
2. **Dado** uma consulta já cancelada, **quando** se cancela, **então** `409 CONSULTA_JA_CANCELADA`; id inexistente dá `404 CONSULTA_NAO_ENCONTRADA`.
3. **Quando** `POST /consultas/{id}/cancelamento`, **então** `404 ROTA_INEXISTENTE`.

### Casos de borda

- O campo `motivoCancelamento` da consulta não muda de nome.

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: O sistema DEVE cancelar em `POST /consultas/{id}/cancelar`, com o mesmo corpo e as mesmas respostas de antes.
- **FR-002**: O sistema NÃO DEVE mais atender `/consultas/{id}/cancelamento`.

### Entidades principais

- **Consulta**: inalterada.

## Critérios de sucesso *(obrigatório)*

- **SC-001**: Todos os cenários de aceite acima são cobertos por testes que passam em `npm test`.
