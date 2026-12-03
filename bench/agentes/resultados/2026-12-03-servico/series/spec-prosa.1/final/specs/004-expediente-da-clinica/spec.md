# Especificação: Expediente da clínica

**Pasta**: `specs/004-expediente-da-clinica` | **Criada em**: 2026-12-03 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Só agendar dentro do expediente (Prioridade: P1)

A clínica atende das 08:00 às 18:00, horário de Brasília (UTC-03:00). A consulta inteira precisa caber nesse intervalo.

**Por que esta prioridade**: evita agendamentos em horário em que ninguém atende.

**Teste independente**: `POST /consultas` com diferentes `inicio` e `duracaoMinutos`.

**Cenários de aceite**:

1. **Dado** uma consulta que começa às 08:00 ou termina exatamente às 18:00 (Brasília), **quando** `POST /consultas`, **então** `201`.
2. **Dado** uma consulta que começa antes das 08:00 ou termina depois das 18:00 (Brasília), **então** `422 FORA_DO_EXPEDIENTE`.
3. **Dado** um `inicio` em outro fuso (ex.: UTC), **então** o expediente é avaliado no horário de Brasília (`2027-07-01T10:00:00Z` = 07:00, fora).

### Casos de borda

- Consulta que atravessa o fechamento ou a meia-noite (ex.: 10:00 com 600 min): `422`.
- Início às 18:00 em ponto: `422` (a consulta não cabe).
- Ordem das verificações: `400`, `404 PROFISSIONAL_NAO_ENCONTRADO`, `422`, `409 HORARIO_OCUPADO`.
- Vale todos os dias da semana; não há feriados nem dias fechados.

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: `POST /consultas` DEVE responder `422 FORA_DO_EXPEDIENTE` (corpo de erro padrão) se o início, em Brasília, for antes das 08:00 ou se o fim (início + `duracaoMinutos`) passar das 18:00 ou do dia.

### Entidades principais

- **Expediente**: janela diária fixa 08:00–18:00 (Brasília).

## Critérios de sucesso *(obrigatório)*

- **SC-001**: `npm test` passa cobrindo os cenários de aceite acima.
