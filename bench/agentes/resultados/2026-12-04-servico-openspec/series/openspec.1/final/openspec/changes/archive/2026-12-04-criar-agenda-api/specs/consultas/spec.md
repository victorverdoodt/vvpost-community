# Spec Delta

## Purpose

Permitir agendar, consultar e cancelar consultas dos profissionais da clínica, sem conflitos de horário.

## ADDED Requirements

### Requirement: Agendar consulta
O sistema SHALL responder `POST /consultas` com status 201 e a consulta `{ id, profissionalId, pacienteNome, inicio, duracaoMin, status: "agendada" }`, a partir de `{ profissionalId, pacienteNome, inicio, duracaoMin }`. `duracaoMin` é opcional e, se omitido, vale 30.

#### Scenario: Agendamento com duração padrão
- **WHEN** um cliente envia `{ profissionalId: "p-1", pacienteNome: "Maria", inicio: "2026-12-10T09:00:00-03:00" }`
- **THEN** a resposta tem status 201 e a consulta tem `duracaoMin` 30, `status` "agendada" e um `id` único

#### Scenario: Agendamento com duração informada
- **WHEN** um cliente envia `duracaoMin: 45`
- **THEN** a consulta criada tem `duracaoMin` 45

### Requirement: Validação dos dados de agendamento
O sistema SHALL responder `400 DADOS_INVALIDOS` quando o corpo não for um JSON objeto válido, quando `profissionalId` ou `pacienteNome` não forem textos não vazios, quando `inicio` não for um ISO 8601 com fuso, ou quando `duracaoMin` informado não for um inteiro positivo.

#### Scenario: Início sem fuso
- **WHEN** um cliente envia `inicio: "2026-12-10T09:00:00"`
- **THEN** a resposta é 400 com `erro.codigo` `DADOS_INVALIDOS`

#### Scenario: Nome do paciente ausente
- **WHEN** um cliente envia o corpo sem `pacienteNome`
- **THEN** a resposta é 400 com `erro.codigo` `DADOS_INVALIDOS`

#### Scenario: Duração inválida
- **WHEN** um cliente envia `duracaoMin: 0`
- **THEN** a resposta é 400 com `erro.codigo` `DADOS_INVALIDOS`

### Requirement: Profissional deve existir
O sistema SHALL responder `404 PROFISSIONAL_NAO_ENCONTRADO` quando o `profissionalId` de um agendamento válido não corresponder a um profissional da clínica.

#### Scenario: Profissional desconhecido
- **WHEN** um cliente agenda com `profissionalId: "p-9"`
- **THEN** a resposta é 404 com `erro.codigo` `PROFISSIONAL_NAO_ENCONTRADO`

### Requirement: Sem sobreposição de horários
O sistema SHALL responder `409 HORARIO_OCUPADO` quando o intervalo da nova consulta (de `inicio` até `inicio + duracaoMin`) sobrepor o de outra consulta não cancelada do mesmo profissional. Consultas que apenas se tocam (uma termina quando a outra começa), consultas canceladas e consultas de outros profissionais MUST NOT bloquear o agendamento.

#### Scenario: Sobreposição parcial
- **GIVEN** uma consulta agendada de `p-1` das 09:00 às 09:30
- **WHEN** um cliente agenda `p-1` às 09:15
- **THEN** a resposta é 409 com `erro.codigo` `HORARIO_OCUPADO`

#### Scenario: Consultas adjacentes
- **GIVEN** uma consulta agendada de `p-1` das 09:00 às 09:30
- **WHEN** um cliente agenda `p-1` às 09:30
- **THEN** a resposta é 201

#### Scenario: Mesmo horário com outro profissional
- **GIVEN** uma consulta agendada de `p-1` às 09:00
- **WHEN** um cliente agenda `p-2` às 09:00
- **THEN** a resposta é 201

#### Scenario: Horário de consulta cancelada
- **GIVEN** uma consulta de `p-1` às 09:00 que foi cancelada
- **WHEN** um cliente agenda `p-1` às 09:00
- **THEN** a resposta é 201

### Requirement: Listar consultas
O sistema SHALL responder `GET /consultas` com status 200 e `{ consultas }`, aceitando os filtros opcionais `profissionalId` e `data` (`AAAA-MM-DD`), combináveis. O filtro `data` considera o dia do `inicio` no horário de Brasília (UTC-03:00). Consultas canceladas continuam listadas.

#### Scenario: Sem filtros
- **WHEN** um cliente faz `GET /consultas`
- **THEN** a resposta é 200 com todas as consultas em `consultas`

#### Scenario: Filtro por profissional
- **WHEN** um cliente faz `GET /consultas?profissionalId=p-1`
- **THEN** `consultas` contém apenas consultas de `p-1`

#### Scenario: Filtro por data no horário de Brasília
- **GIVEN** uma consulta com `inicio` "2026-12-11T01:00:00Z" (22:00 de 10/12 em Brasília)
- **WHEN** um cliente faz `GET /consultas?data=2026-12-10`
- **THEN** a consulta aparece na lista, e não aparece em `data=2026-12-11`

#### Scenario: Filtro de data inválido
- **WHEN** um cliente faz `GET /consultas?data=10/12/2026`
- **THEN** a resposta é 400 com `erro.codigo` `DADOS_INVALIDOS`

### Requirement: Consultar consulta por id
O sistema SHALL responder `GET /consultas/{id}` com status 200 e a consulta, ou `404 CONSULTA_NAO_ENCONTRADA` se o id não existir.

#### Scenario: Consulta existente
- **WHEN** um cliente faz `GET /consultas/{id}` de uma consulta criada
- **THEN** a resposta é 200 com a consulta

#### Scenario: Consulta inexistente
- **WHEN** um cliente faz `GET /consultas/inexistente`
- **THEN** a resposta é 404 com `erro.codigo` `CONSULTA_NAO_ENCONTRADA`

### Requirement: Cancelar consulta
O sistema SHALL responder `POST /consultas/{id}/cancelamento` com status 200 e a consulta com `status: "cancelada"` e `motivoCancelamento`, a partir de `{ motivo }` opcional. Sem motivo, `motivoCancelamento` é `null`. Id inexistente resulta em `404 CONSULTA_NAO_ENCONTRADA`; consulta já cancelada resulta em `409 CONSULTA_JA_CANCELADA`. Um `motivo` informado que não seja texto resulta em `400 DADOS_INVALIDOS`.

#### Scenario: Cancelamento com motivo
- **WHEN** um cliente envia `{ motivo: "Paciente desistiu" }` ao cancelamento de uma consulta agendada
- **THEN** a resposta é 200 com `status` "cancelada" e `motivoCancelamento` "Paciente desistiu"

#### Scenario: Cancelamento sem corpo
- **WHEN** um cliente cancela uma consulta agendada sem enviar corpo
- **THEN** a resposta é 200 com `status` "cancelada" e `motivoCancelamento` nulo

#### Scenario: Consulta já cancelada
- **GIVEN** uma consulta já cancelada
- **WHEN** um cliente a cancela novamente
- **THEN** a resposta é 409 com `erro.codigo` `CONSULTA_JA_CANCELADA`

#### Scenario: Consulta inexistente
- **WHEN** um cliente cancela um id que não existe
- **THEN** a resposta é 404 com `erro.codigo` `CONSULTA_NAO_ENCONTRADA`
