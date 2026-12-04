# Proposal

## Why

O campo `duracaoMin` aceita qualquer inteiro positivo, o que permite consultas de duração arbitrária (45 min, 1440 min) e foge do que a clínica realmente oferece. O nome também abrevia a unidade; `duracaoMinutos` é mais claro. Convém padronizar agora, antes que mais clientes dependam do campo.

## What Changes

- **BREAKING**: `duracaoMin` passa a se chamar `duracaoMinutos`, na entrada de `POST /consultas` e em toda consulta devolvida (`POST /consultas`, `GET /consultas`, `GET /consultas/{id}`, confirmação e cancelamento).
- `duracaoMinutos` só aceita 15, 30 ou 60; se omitido, vale 30.
- Qualquer outro valor (inclusive 0, negativos, decimais e textos) responde `400 DURACAO_INVALIDA`, novo código de erro.
- **BREAKING**: o campo antigo `duracaoMin` deixa de ser aceito e responde `400 DADOS_INVALIDOS`, como já ocorre com `pacienteNome`, para não ser ignorado em silêncio e cair no padrão de 30.
- Cenários de expediente que usavam 1440 min passam a usar durações permitidas (a consulta que atravessa a meia-noite usa início às 23:30 com 60 min).

## Capabilities

### New Capabilities

### Modified Capabilities
- `consultas`: requisitos "Agendar consulta", "Validação dos dados de agendamento", "Sem sobreposição de horários" e "Expediente da clínica" passam a usar `duracaoMinutos` e os valores 15, 30 e 60.

## Impact

- Código: `src/agenda.js` (validação, padrão e campo da consulta).
- Testes: `test/consultas.test.js`.
- API: campo renomeado na entrada e na saída e novo erro `DURACAO_INVALIDA`; clientes existentes precisam atualizar. O armazenamento é em memória, então não há migração de dados.
