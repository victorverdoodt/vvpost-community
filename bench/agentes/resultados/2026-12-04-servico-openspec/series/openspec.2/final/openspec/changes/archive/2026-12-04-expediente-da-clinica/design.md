## Context

`agendar` em `src/agenda.js` valida os dados, confere o profissional e então procura conflito. O horário de Brasília já
é tratado como UTC-03:00 fixo (`BRASILIA_OFFSET_MS`), usado no filtro `data` de `listar`.

## Goals / Non-Goals

**Goals:**
- Recusar com `422 FORA_DO_EXPEDIENTE` a consulta que não caiba inteira entre 08:00 e 18:00 em Brasília.

**Non-Goals:**
- Expediente por profissional, dias da semana, feriados ou intervalos de almoço.
- Tornar o expediente configurável.

## Decisions

- Constantes `INICIO_EXPEDIENTE_MIN` (480) e `FIM_EXPEDIENTE_MIN` (1080) em `agenda.js`. Converte-se o `inicio` para
  minutos desde a meia-noite de Brasília (`(Date.parse(inicio) + BRASILIA_OFFSET_MS)` módulo 1 dia) e exige
  `inicioMin >= 480` e `inicioMin + duracaoMin <= 1080`. Isso cobre também consultas que atravessam a meia-noite.
- Ordem das verificações: 400 → 404 → 422 → 409. O expediente vem depois do profissional para não mascarar um
  `PROFISSIONAL_NAO_ENCONTRADO`, e antes do conflito, pois uma consulta fora do expediente nunca deve chegar a ele.
- Brasília segue como UTC-03:00 fixo, como no resto do código (o Brasil não adota horário de verão desde 2019).

## Risks / Trade-offs

- Testes existentes que usam horários fora do expediente passam a falhar e serão ajustados para horários válidos.
