# Spec Delta

## Purpose

Permite agendar, consultar, listar e cancelar consultas dos profissionais da clínica, sem permitir dois atendimentos
sobrepostos para o mesmo profissional.

## ADDED Requirements

### Requirement: Agendar consulta
O sistema SHALL responder `POST /consultas` com `201` e a consulta criada `{ id, profissionalId, pacienteNome, inicio,
duracaoMin, status }`, com `status` igual a `"agendada"`, a partir de `{ profissionalId, pacienteNome, inicio, duracaoMin }`.
O `inicio` MUST ser uma data ISO 8601 com fuso; `duracaoMin` é opcional e seu padrão é 30.

#### Scenario: Agendamento com duração padrão
- **WHEN** um cliente envia `profissionalId` `p-1`, `pacienteNome` e `inicio` válidos, sem `duracaoMin`
- **THEN** a resposta é `201` com a consulta, `duracaoMin` igual a 30 e `status` igual a `"agendada"`

#### Scenario: Agendamento com duração informada
- **WHEN** um cliente envia `duracaoMin` igual a 45 junto com os demais dados válidos
- **THEN** a resposta é `201` com `duracaoMin` igual a 45

### Requirement: Validação dos dados do agendamento
O sistema SHALL responder `400` com o código `DADOS_INVALIDOS` quando o corpo não for um JSON objeto válido, quando
`pacienteNome` for ausente ou vazio, quando `inicio` não for uma data ISO 8601 com fuso, ou quando `duracaoMin`,
se informado, não for um inteiro positivo.

#### Scenario: Início sem fuso
- **WHEN** um cliente envia `inicio` igual a `"2026-12-10T09:00:00"`
- **THEN** a resposta é `400` com `erro.codigo` igual a `DADOS_INVALIDOS`

#### Scenario: Nome do paciente ausente
- **WHEN** um cliente envia o agendamento sem `pacienteNome`
- **THEN** a resposta é `400` com `erro.codigo` igual a `DADOS_INVALIDOS`

#### Scenario: Duração inválida
- **WHEN** um cliente envia `duracaoMin` igual a 0 ou a um valor não inteiro
- **THEN** a resposta é `400` com `erro.codigo` igual a `DADOS_INVALIDOS`

### Requirement: Profissional do agendamento deve existir
O sistema SHALL responder `404` com o código `PROFISSIONAL_NAO_ENCONTRADO` quando o `profissionalId` não corresponder a
um profissional da clínica.

#### Scenario: Profissional desconhecido
- **WHEN** um cliente agenda com `profissionalId` igual a `p-99` e demais dados válidos
- **THEN** a resposta é `404` com `erro.codigo` igual a `PROFISSIONAL_NAO_ENCONTRADO`

### Requirement: Conflito de horário
O sistema SHALL responder `409` com o código `HORARIO_OCUPADO` quando o intervalo da nova consulta, de `inicio` até
`inicio + duracaoMin`, sobrepuser o de outra consulta não cancelada do mesmo profissional. Consultas que apenas se tocam
(uma termina quando a outra começa), consultas canceladas e consultas de outros profissionais MUST NOT causar conflito.

#### Scenario: Sobreposição parcial
- **GIVEN** uma consulta agendada de `p-1` às 09:00 com 30 minutos
- **WHEN** um cliente agenda `p-1` às 09:15
- **THEN** a resposta é `409` com `erro.codigo` igual a `HORARIO_OCUPADO`

#### Scenario: Consultas adjacentes
- **GIVEN** uma consulta agendada de `p-1` às 09:00 com 30 minutos
- **WHEN** um cliente agenda `p-1` às 09:30
- **THEN** a resposta é `201`

#### Scenario: Mesmo horário com outro profissional
- **GIVEN** uma consulta agendada de `p-1` às 09:00
- **WHEN** um cliente agenda `p-2` às 09:00
- **THEN** a resposta é `201`

#### Scenario: Horário de consulta cancelada
- **GIVEN** uma consulta de `p-1` às 09:00 que foi cancelada
- **WHEN** um cliente agenda `p-1` às 09:00
- **THEN** a resposta é `201`

### Requirement: Listar consultas
O sistema SHALL responder `GET /consultas` com `200` e `{ consultas }`, aceitando os filtros opcionais
`profissionalId` e `data` (`AAAA-MM-DD`), que se combinam. O filtro `data` considera o dia do `inicio` no horário de
Brasília (UTC-03:00). Um valor de `data` fora do formato `AAAA-MM-DD` ou que não seja uma data real MUST resultar em
`400 DADOS_INVALIDOS`.

#### Scenario: Listagem sem filtros
- **WHEN** um cliente faz `GET /consultas` com consultas agendadas
- **THEN** a resposta é `200` com todas as consultas em `consultas`

#### Scenario: Filtro por profissional
- **WHEN** um cliente faz `GET /consultas?profissionalId=p-2`
- **THEN** `consultas` contém apenas consultas de `p-2`

#### Scenario: Filtro por data no horário de Brasília
- **GIVEN** uma consulta com `inicio` `2026-12-11T01:00:00Z`, que é 10/12 às 22:00 em Brasília
- **WHEN** um cliente faz `GET /consultas?data=2026-12-10`
- **THEN** a consulta aparece na lista, e não aparece com `data=2026-12-11`

#### Scenario: Data inválida no filtro
- **WHEN** um cliente faz `GET /consultas?data=10/12/2026`
- **THEN** a resposta é `400` com `erro.codigo` igual a `DADOS_INVALIDOS`

### Requirement: Consultar consulta por id
O sistema SHALL responder `GET /consultas/{id}` com `200` e a consulta, ou com `404` e o código
`CONSULTA_NAO_ENCONTRADA` quando o id não existir.

#### Scenario: Consulta existente
- **WHEN** um cliente faz `GET /consultas/{id}` de uma consulta agendada
- **THEN** a resposta é `200` com a consulta

#### Scenario: Consulta inexistente
- **WHEN** um cliente faz `GET /consultas/inexistente`
- **THEN** a resposta é `404` com `erro.codigo` igual a `CONSULTA_NAO_ENCONTRADA`

### Requirement: Cancelar consulta
O sistema SHALL responder `POST /consultas/{id}/cancelamento`, com `{ motivo }` opcional, com `200` e a consulta com
`status` igual a `"cancelada"` e `motivoCancelamento`. Uma consulta já cancelada MUST resultar em `409` com o código
`CONSULTA_JA_CANCELADA`, e um id inexistente em `404` com `CONSULTA_NAO_ENCONTRADA`. Um `motivo` informado que não seja
texto MUST resultar em `400 DADOS_INVALIDOS`.

#### Scenario: Cancelamento com motivo
- **WHEN** um cliente envia `{ "motivo": "Paciente desistiu" }` ao cancelamento de uma consulta agendada
- **THEN** a resposta é `200` com `status` `"cancelada"` e `motivoCancelamento` igual a `"Paciente desistiu"`

#### Scenario: Cancelamento sem motivo
- **WHEN** um cliente cancela uma consulta agendada sem corpo
- **THEN** a resposta é `200` com `status` `"cancelada"`

#### Scenario: Consulta já cancelada
- **GIVEN** uma consulta já cancelada
- **WHEN** um cliente a cancela novamente
- **THEN** a resposta é `409` com `erro.codigo` igual a `CONSULTA_JA_CANCELADA`

#### Scenario: Cancelar consulta inexistente
- **WHEN** um cliente cancela um id que não existe
- **THEN** a resposta é `404` com `erro.codigo` igual a `CONSULTA_NAO_ENCONTRADA`
