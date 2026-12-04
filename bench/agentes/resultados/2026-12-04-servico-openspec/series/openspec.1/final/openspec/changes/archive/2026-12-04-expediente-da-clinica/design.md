## Context

`agendar` em `src/agenda.js` valida o corpo (400), confere o profissional (404), checa conflito (409) e grava a consulta em memória. O instante de início já é interpretado em ms (`interpretarInicio`) e já existe a constante `BRASILIA_MS` (UTC-03:00) usada em `diaEmBrasilia`.

## Goals / Non-Goals

**Goals:**
- Recusar com `422 FORA_DO_EXPEDIENTE` consultas que não cabem inteiras em 08:00–18:00 de Brasília.

**Non-Goals:**
- Expediente configurável, por profissional, ou com dias da semana/feriados (fim de semana segue aceito).
- Intervalo de almoço.
- Horário de verão: o Brasil não o adota hoje; UTC-03:00 fixo, como no filtro `data`.

## Decisions

- **Verificação em `agendar`, após o 404 do profissional e antes do conflito**, mantendo a ordem 400 → 404 → 422 → 409. Erro de formato é mais básico que regra de negócio, e não faz sentido reportar conflito para um horário que nem é válido.
- **Cálculo em Brasília:** deslocar `inicioMs` por `BRASILIA_MS`, achar o início do dia (UTC) desse instante deslocado e comparar `inicio >= dia + 8h` e `fim <= dia + 18h`. Como compara o fim contra as 18:00 do mesmo dia do início, consulta que atravessa a meia-noite é recusada sem regra extra.
- **Constantes de abertura e fechamento** (`ABERTURA_MIN = 8 * 60`, `FECHAMENTO_MIN = 18 * 60`) no topo de `agenda.js`, em vez de números soltos.
- **Fronteiras inclusivas:** início às 08:00 e fim às 18:00 são aceitos.

## Risks / Trade-offs

- Mudança de comportamento: o teste existente do filtro `data` agendava às 22:00 de Brasília e quebra. Troca-se o exemplo por `2026-12-11T05:00:00+14:00` (12:00 em Brasília no dia 10), que ainda distingue o dia de Brasília do dia escrito na string.
- Expediente fixo no código; torná-lo configurável fica para outra mudança.
