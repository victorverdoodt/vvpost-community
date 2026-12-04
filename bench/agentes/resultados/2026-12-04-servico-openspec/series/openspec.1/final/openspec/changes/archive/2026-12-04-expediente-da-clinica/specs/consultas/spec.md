## ADDED Requirements

### Requirement: Expediente da clínica
O sistema SHALL responder `422 FORA_DO_EXPEDIENTE` a `POST /consultas` quando a consulta inteira não couber entre 08:00 e 18:00 no horário de Brasília (UTC-03:00), isto é, quando o `inicio` for anterior às 08:00 ou o fim (`inicio` + `duracaoMin`) for posterior às 18:00. Uma consulta que começa às 08:00 ou termina às 18:00 MUST ser aceita. O horário MUST ser avaliado em Brasília, qualquer que seja o fuso informado em `inicio`. Uma consulta que ultrapasse a meia-noite é fora do expediente. A verificação ocorre depois das validações `400 DADOS_INVALIDOS` e `404 PROFISSIONAL_NAO_ENCONTRADO` e antes de `409 HORARIO_OCUPADO`; nenhuma consulta é criada quando o erro ocorre.

#### Scenario: Consulta dentro do expediente
- **WHEN** um cliente agenda `inicio: "2026-12-10T09:00:00-03:00"` com `duracaoMin` 30
- **THEN** a resposta é 201

#### Scenario: Início antes das 08:00
- **WHEN** um cliente agenda `inicio: "2026-12-10T07:30:00-03:00"`
- **THEN** a resposta é 422 com `erro.codigo` `FORA_DO_EXPEDIENTE`

#### Scenario: Início às 08:00
- **WHEN** um cliente agenda `inicio: "2026-12-10T08:00:00-03:00"`
- **THEN** a resposta é 201

#### Scenario: Consulta que termina às 18:00
- **WHEN** um cliente agenda `inicio: "2026-12-10T17:30:00-03:00"` com `duracaoMin` 30
- **THEN** a resposta é 201

#### Scenario: Consulta que termina depois das 18:00
- **WHEN** um cliente agenda `inicio: "2026-12-10T17:45:00-03:00"` com `duracaoMin` 30
- **THEN** a resposta é 422 com `erro.codigo` `FORA_DO_EXPEDIENTE`

#### Scenario: Início depois das 18:00
- **WHEN** um cliente agenda `inicio: "2026-12-10T19:00:00-03:00"`
- **THEN** a resposta é 422 com `erro.codigo` `FORA_DO_EXPEDIENTE`

#### Scenario: Horário avaliado em Brasília, não no fuso informado
- **WHEN** um cliente agenda `inicio: "2026-12-10T09:00:00Z"` (06:00 em Brasília)
- **THEN** a resposta é 422 com `erro.codigo` `FORA_DO_EXPEDIENTE`
- **AND** `inicio: "2026-12-10T12:00:00Z"` (09:00 em Brasília) resulta em 201

#### Scenario: Consulta que atravessa a meia-noite
- **WHEN** um cliente agenda `inicio: "2026-12-10T17:00:00-03:00"` com `duracaoMin` 1440
- **THEN** a resposta é 422 com `erro.codigo` `FORA_DO_EXPEDIENTE`

#### Scenario: Ordem das validações
- **WHEN** um cliente agenda um horário fora do expediente com `profissionalId: "p-9"`
- **THEN** a resposta é 404 com `erro.codigo` `PROFISSIONAL_NAO_ENCONTRADO`
- **AND** com `duracaoMin: 0` a resposta é 400 com `erro.codigo` `DADOS_INVALIDOS`

#### Scenario: Fora do expediente não cria consulta
- **WHEN** um cliente agenda fora do expediente e recebe 422
- **THEN** `GET /consultas` não contém essa consulta

## MODIFIED Requirements

### Requirement: Listar consultas
O sistema SHALL responder `GET /consultas` com status 200 e `{ consultas }`, aceitando os filtros opcionais `profissionalId` e `data` (`AAAA-MM-DD`), combináveis. O filtro `data` considera o dia do `inicio` no horário de Brasília (UTC-03:00). Consultas canceladas continuam listadas.

#### Scenario: Sem filtros
- **WHEN** um cliente faz `GET /consultas`
- **THEN** a resposta é 200 com todas as consultas em `consultas`

#### Scenario: Filtro por profissional
- **WHEN** um cliente faz `GET /consultas?profissionalId=p-1`
- **THEN** `consultas` contém apenas consultas de `p-1`

#### Scenario: Filtro por data no horário de Brasília
- **GIVEN** uma consulta com `inicio` "2026-12-11T05:00:00+14:00" (12:00 de 10/12 em Brasília)
- **WHEN** um cliente faz `GET /consultas?data=2026-12-10`
- **THEN** a consulta aparece na lista, e não aparece em `data=2026-12-11`

#### Scenario: Filtro de data inválido
- **WHEN** um cliente faz `GET /consultas?data=10/12/2026`
- **THEN** a resposta é 400 com `erro.codigo` `DADOS_INVALIDOS`
