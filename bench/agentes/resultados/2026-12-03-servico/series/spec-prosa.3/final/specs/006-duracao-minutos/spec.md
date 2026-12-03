# Especificação: Duração da consulta em `duracaoMinutos`

**Pasta**: `specs/006-duracao-minutos` | **Criada em**: 2026-12-03 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Agendar com duração de 15, 30 ou 60 minutos (Prioridade: P1)

O campo `duracaoMin` da consulta passa a se chamar `duracaoMinutos`, na entrada de `POST /consultas` e em toda consulta devolvida. Só são aceitos 15, 30 ou 60; o padrão continua 30.

**Por que esta prioridade**: a clínica só trabalha com consultas de duração padronizada, e o nome completo evita ambiguidade.

**Teste independente**: `POST /consultas` com cada duração aceita, com outras e sem a duração.

**Cenários de aceite**:

1. **Dado** dados válidos sem duração, **quando** `POST /consultas`, **então** `201` com `duracaoMinutos: 30`.
2. **Dado** `duracaoMinutos` 15, 30 ou 60, **então** `201` com esse valor, também em `GET /consultas/{id}`.
3. **Dado** `duracaoMinutos` com outro valor (ex.: 0, 45, 90, 1.5, `"30"`, `null`), **então** `400 DURACAO_INVALIDA`.
4. **Dado** o campo antigo `duracaoMin`, **então** `400 DADOS_INVALIDOS`.

### Casos de borda

- A verificação de `duracaoMinutos` faz parte da validação (`400`): vem antes do `404`, do expediente (`422`) e do conflito (`409`).
- Com mais de um dado inválido, vale o primeiro erro encontrado na ordem: `profissionalId`, `pacienteNome`, `paciente`, `inicio`, `duracaoMin`, `duracaoMinutos`.

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: `POST /consultas` DEVE receber `duracaoMinutos?` e toda consulta devolvida DEVE trazer `duracaoMinutos`; `duracaoMin` deixa de existir.
- **FR-002**: `duracaoMinutos` DEVE ser 15, 30 ou 60, padrão 30; outro valor responde `400 DURACAO_INVALIDA`.
- **FR-003**: `duracaoMin` na entrada DEVE responder `400 DADOS_INVALIDOS`.

### Entidades principais

- **Consulta**: a duração em minutos passa a ser `duracaoMinutos`.

## Critérios de sucesso *(obrigatório)*

- **SC-001**: `npm test` passa cobrindo os cenários de aceite.
