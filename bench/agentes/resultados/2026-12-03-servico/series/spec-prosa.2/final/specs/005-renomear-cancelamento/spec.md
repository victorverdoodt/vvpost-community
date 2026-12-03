# Especificação: Renomear a rota de cancelamento

**Pasta**: `specs/005-renomear-cancelamento` | **Criada em**: 2026-12-03 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Cancelar por `/cancelar` (Prioridade: P1)

Quem integra com a API cancela uma consulta com `POST /consultas/{id}/cancelar`, em vez de `/cancelamento`.

**Por que esta prioridade**: padroniza o nome da rota de cancelamento.

**Teste independente**: agendar e cancelar pela nova rota; tentar a rota antiga.

**Cenários de aceite**:

1. **Dado** uma consulta não cancelada, **quando** se faz `POST /consultas/{id}/cancelar` com `{ motivo }` opcional, **então** as respostas são as mesmas de antes (200, 400, 404 `CONSULTA_NAO_ENCONTRADA`, 409 `CONSULTA_JA_CANCELADA`).
2. **Dado** qualquer consulta, **quando** se faz `POST /consultas/{id}/cancelamento`, **então** responde `404 ROTA_INEXISTENTE` e nada muda.

### Casos de borda

- Método diferente de `POST` em `/consultas/{id}/cancelar`: `404 ROTA_INEXISTENTE`.

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: `POST /consultas/{id}/cancelar` DEVE ter o mesmo corpo e as mesmas respostas que tinha `POST /consultas/{id}/cancelamento` (spec 001, FR-007).
- **FR-002**: `POST /consultas/{id}/cancelamento` DEVE deixar de existir (`404 ROTA_INEXISTENTE`).

### Entidades principais

- **Consulta**: inalterada.

## Critérios de sucesso *(obrigatório)*

- **SC-001**: Todos os cenários de aceite acima são cobertos por testes que passam com `npm test`.
