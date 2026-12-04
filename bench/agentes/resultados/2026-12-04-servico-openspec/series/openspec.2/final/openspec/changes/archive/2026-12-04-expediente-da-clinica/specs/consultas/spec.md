## ADDED Requirements

### Requirement: Expediente da clínica
O sistema SHALL responder `422` com o código `FORA_DO_EXPEDIENTE` quando `POST /consultas` receber uma consulta que
não caiba inteira no expediente da clínica, das 08:00 às 18:00 no horário de Brasília (UTC-03:00). O `inicio` MUST ser
às 08:00 ou depois, e o fim (`inicio + duracaoMin`) MUST ser às 18:00 ou antes, no mesmo dia. Uma consulta que começa
às 08:00 ou termina às 18:00 em ponto SHALL ser aceita. A verificação ocorre depois da validação dos dados e da
existência do profissional, e antes do conflito de horário.

#### Scenario: Consulta dentro do expediente
- **WHEN** um cliente agenda `p-1` com `inicio` `2026-12-10T10:00:00-03:00` e 30 minutos
- **THEN** a resposta é `201`

#### Scenario: Início antes das 08:00
- **WHEN** um cliente agenda com `inicio` `2026-12-10T07:30:00-03:00`
- **THEN** a resposta é `422` com `erro.codigo` igual a `FORA_DO_EXPEDIENTE`

#### Scenario: Consulta que termina depois das 18:00
- **WHEN** um cliente agenda com `inicio` `2026-12-10T17:45:00-03:00` e `duracaoMin` 30
- **THEN** a resposta é `422` com `erro.codigo` igual a `FORA_DO_EXPEDIENTE`

#### Scenario: Limites do expediente
- **WHEN** um cliente agenda às 08:00 com 30 minutos, e outro agenda às 17:30 com 30 minutos
- **THEN** ambas as respostas são `201`

#### Scenario: Horário em outro fuso
- **WHEN** um cliente agenda com `inicio` `2026-12-10T12:00:00Z`, que é 09:00 em Brasília
- **THEN** a resposta é `201`, e com `inicio` `2026-12-10T08:00:00Z`, que é 05:00 em Brasília, a resposta é `422` com `FORA_DO_EXPEDIENTE`

#### Scenario: Consulta que atravessa a meia-noite
- **WHEN** um cliente agenda com `inicio` `2026-12-10T17:00:00-03:00` e `duracaoMin` 1440
- **THEN** a resposta é `422` com `erro.codigo` igual a `FORA_DO_EXPEDIENTE`
