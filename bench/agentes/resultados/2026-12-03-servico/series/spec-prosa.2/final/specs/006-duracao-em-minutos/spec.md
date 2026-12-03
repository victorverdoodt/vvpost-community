# Especificação: Duração em minutos

**Pasta**: `specs/006-duracao-em-minutos` | **Criada em**: 2026-12-03 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Duração com nome claro e valores fixos (Prioridade: P1)

Quem integra informa a duração da consulta em `duracaoMinutos` (antes `duracaoMin`), e só são aceitas durações de 15, 30 ou 60 minutos.

**Por que esta prioridade**: padroniza o nome e os valores de duração da agenda.

**Teste independente**: agendar com cada duração válida e com valores inválidos.

**Cenários de aceite**:

1. **Dado** um agendamento sem `duracaoMinutos`, **quando** se agenda, **então** responde `201` com `duracaoMinutos` 30.
2. **Dado** `duracaoMinutos` 15, 30 ou 60, **quando** se agenda, **então** responde `201` com esse valor em `duracaoMinutos`, e a consulta devolvida não tem `duracaoMin`.
3. **Dado** qualquer outro valor (ex.: 0, 45, 90, 1.5, `"30"`, `null`), **quando** se agenda, **então** responde `400 DURACAO_INVALIDA`.
4. **Dado** o campo antigo `duracaoMin` no corpo, **quando** se agenda, **então** responde `400 DADOS_INVALIDOS`.

### Casos de borda

- `DURACAO_INVALIDA` é verificada junto da validação: antes de `404` (profissional) e de `422` (expediente).
- Como a duração máxima é 60 min, o `422 FORA_DO_EXPEDIENTE` só ocorre por início/fim fora de 08:00–18:00.

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: `POST /consultas` DEVE aceitar `duracaoMinutos` opcional (padrão 30) com valor 15, 30 ou 60; outro valor responde `400 DURACAO_INVALIDA`.
- **FR-002**: A consulta devolvida DEVE ter `duracaoMinutos` e NÃO ter `duracaoMin`.
- **FR-003**: `duracaoMin` na entrada DEVE responder `400 DADOS_INVALIDOS`.

### Entidades principais

- **Consulta**: `duracaoMin` passa a `duracaoMinutos`.

## Critérios de sucesso *(obrigatório)*

- **SC-001**: Todos os cenários de aceite acima são cobertos por testes que passam com `npm test`.
