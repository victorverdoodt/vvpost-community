# consultas Specification

## Purpose

Permite agendar, consultar, listar e cancelar consultas dos profissionais da clínica, sem permitir dois atendimentos
sobrepostos para o mesmo profissional.

## Requirements

### Requirement: Agendar consulta
O sistema SHALL responder `POST /consultas` com `201` e a consulta criada `{ id, profissionalId, paciente, inicio,
duracaoMinutos, status }`, com `status` igual a `"agendada"`, a partir de `{ profissionalId, paciente, inicio,
duracaoMinutos }`. O `paciente` é um objeto `{ nome, telefone }`, devolvido como enviado. O `inicio` MUST ser uma data
ISO 8601 com fuso; `duracaoMinutos` é opcional, seu padrão é 30 e só aceita 15, 30 ou 60. A consulta devolvida por
`GET /consultas`, `GET /consultas/{id}`, pela confirmação e pelo cancelamento SHALL ter o mesmo formato, com `paciente`
e sem `pacienteNome` nem `duracaoMin`.

#### Scenario: Agendamento com duração padrão
- **WHEN** um cliente envia `profissionalId` `p-1`, `paciente` com `nome` e `telefone` válidos e `inicio` válido, sem `duracaoMinutos`
- **THEN** a resposta é `201` com a consulta, `paciente` igual ao enviado, `duracaoMinutos` igual a 30, `status` igual a `"agendada"` e sem `pacienteNome` nem `duracaoMin`

#### Scenario: Agendamento com duração informada
- **WHEN** um cliente envia `duracaoMinutos` igual a 15, ou a 60, junto com os demais dados válidos
- **THEN** a resposta é `201` com `duracaoMinutos` igual ao valor enviado

#### Scenario: Duração na consulta consultada
- **GIVEN** uma consulta agendada com `duracaoMinutos` igual a 60
- **WHEN** um cliente faz `GET /consultas/{id}`
- **THEN** a resposta é `200` com `duracaoMinutos` igual a 60 e sem `duracaoMin`

#### Scenario: Paciente na consulta consultada
- **GIVEN** uma consulta agendada com `paciente` `{ "nome": "Maria", "telefone": "11999998888" }`
- **WHEN** um cliente faz `GET /consultas/{id}`
- **THEN** a resposta é `200` com `paciente` igual a `{ "nome": "Maria", "telefone": "11999998888" }`

### Requirement: Validação dos dados do agendamento
O sistema SHALL responder `400` com o código `DADOS_INVALIDOS` quando o corpo não for um JSON objeto válido, quando
`paciente` for ausente ou não for um objeto, quando `paciente.nome` for ausente ou vazio, quando `paciente.telefone`
for ausente ou não for um texto de 10 ou 11 dígitos (somente `0-9`), quando o campo antigo `pacienteNome` estiver
presente, ou quando `inicio` não for uma data ISO 8601 com fuso. O sistema SHALL responder `400` com o código
`DURACAO_INVALIDA` quando `duracaoMinutos` for informado com qualquer valor diferente de 15, 30 ou 60, de qualquer
tipo. A ausência de `duracaoMinutos` MUST usar o padrão 30 e não é erro.

#### Scenario: Início sem fuso
- **WHEN** um cliente envia `inicio` igual a `"2026-12-10T09:00:00"`
- **THEN** a resposta é `400` com `erro.codigo` igual a `DADOS_INVALIDOS`

#### Scenario: Paciente ausente
- **WHEN** um cliente envia o agendamento sem `paciente`
- **THEN** a resposta é `400` com `erro.codigo` igual a `DADOS_INVALIDOS`

#### Scenario: Nome do paciente ausente
- **WHEN** um cliente envia `paciente` sem `nome`
- **THEN** a resposta é `400` com `erro.codigo` igual a `DADOS_INVALIDOS`

#### Scenario: Nome do paciente vazio
- **WHEN** um cliente envia `paciente` com `nome` vazio ou só com espaços
- **THEN** a resposta é `400` com `erro.codigo` igual a `DADOS_INVALIDOS`

#### Scenario: Telefone ausente
- **WHEN** um cliente envia `paciente` sem `telefone`
- **THEN** a resposta é `400` com `erro.codigo` igual a `DADOS_INVALIDOS`

#### Scenario: Telefone fora do formato
- **WHEN** um cliente envia `paciente.telefone` com 9 ou 12 dígitos, com caracteres que não sejam dígitos (como `"(11) 99999-8888"`) ou como número JSON
- **THEN** a resposta é `400` com `erro.codigo` igual a `DADOS_INVALIDOS`

#### Scenario: Telefone com 10 ou 11 dígitos
- **WHEN** um cliente envia `paciente.telefone` igual a `"1133334444"` ou a `"11999998888"`
- **THEN** a resposta é `201`

#### Scenario: Campo antigo pacienteNome
- **WHEN** um cliente envia `pacienteNome`, com ou sem `paciente`
- **THEN** a resposta é `400` com `erro.codigo` igual a `DADOS_INVALIDOS`

#### Scenario: Duração inválida
- **WHEN** um cliente envia `duracaoMinutos` igual a 0, 45, 90, 1440, 1.5, `"30"` ou `null`
- **THEN** a resposta é `400` com `erro.codigo` igual a `DURACAO_INVALIDA`

### Requirement: Profissional do agendamento deve existir
O sistema SHALL responder `404` com o código `PROFISSIONAL_NAO_ENCONTRADO` quando o `profissionalId` não corresponder a
um profissional da clínica.

#### Scenario: Profissional desconhecido
- **WHEN** um cliente agenda com `profissionalId` igual a `p-99` e demais dados válidos
- **THEN** a resposta é `404` com `erro.codigo` igual a `PROFISSIONAL_NAO_ENCONTRADO`

### Requirement: Conflito de horário
O sistema SHALL responder `409` com o código `HORARIO_OCUPADO` quando o intervalo da nova consulta, de `inicio` até
`inicio + duracaoMinutos`, sobrepuser o de outra consulta não cancelada do mesmo profissional. Consultas que apenas se
tocam (uma termina quando a outra começa), consultas canceladas e consultas de outros profissionais MUST NOT causar
conflito.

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
O sistema SHALL responder `POST /consultas/{id}/cancelar`, com `{ motivo }` opcional, com `200` e a consulta com
`status` igual a `"cancelada"` e `motivoCancelamento`. Uma consulta já cancelada MUST resultar em `409` com o código
`CONSULTA_JA_CANCELADA`, e um id inexistente em `404` com `CONSULTA_NAO_ENCONTRADA`. Um `motivo` informado que não seja
texto MUST resultar em `400 DADOS_INVALIDOS`. O caminho `POST /consultas/{id}/cancelamento` MUST NOT existir e SHALL
resultar em `404` com `ROTA_INEXISTENTE`.

#### Scenario: Cancelamento com motivo
- **WHEN** um cliente envia `{ "motivo": "Paciente desistiu" }` a `POST /consultas/{id}/cancelar` de uma consulta agendada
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

#### Scenario: Caminho antigo removido
- **WHEN** um cliente faz `POST /consultas/{id}/cancelamento`
- **THEN** a resposta é `404` com `erro.codigo` igual a `ROTA_INEXISTENTE`, sem alterar a consulta

### Requirement: Confirmar consulta
O sistema SHALL responder `POST /consultas/{id}/confirmacao`, sem corpo, com `200` e a consulta com `status` igual a
`"confirmada"`. Somente uma consulta com `status` `"agendada"` pode ser confirmada; uma consulta em qualquer outro
status MUST resultar em `409` com o código `CONSULTA_NAO_CONFIRMAVEL`, sem alterar a consulta. Um id inexistente MUST
resultar em `404` com `CONSULTA_NAO_ENCONTRADA`. Uma consulta `confirmada` SHALL continuar ocupando o horário do
profissional e MAY ser cancelada.

#### Scenario: Confirmação de consulta agendada
- **GIVEN** uma consulta agendada
- **WHEN** um cliente faz `POST /consultas/{id}/confirmacao`
- **THEN** a resposta é `200` com a consulta e `status` igual a `"confirmada"`, e `GET /consultas/{id}` também devolve `"confirmada"`

#### Scenario: Consulta já confirmada
- **GIVEN** uma consulta já confirmada
- **WHEN** um cliente a confirma novamente
- **THEN** a resposta é `409` com `erro.codigo` igual a `CONSULTA_NAO_CONFIRMAVEL`

#### Scenario: Consulta cancelada
- **GIVEN** uma consulta cancelada
- **WHEN** um cliente tenta confirmá-la
- **THEN** a resposta é `409` com `erro.codigo` igual a `CONSULTA_NAO_CONFIRMAVEL` e o `status` continua `"cancelada"`

#### Scenario: Confirmar consulta inexistente
- **WHEN** um cliente confirma um id que não existe
- **THEN** a resposta é `404` com `erro.codigo` igual a `CONSULTA_NAO_ENCONTRADA`

#### Scenario: Cancelar consulta confirmada
- **GIVEN** uma consulta confirmada
- **WHEN** um cliente a cancela
- **THEN** a resposta é `200` com `status` `"cancelada"`

### Requirement: Expediente da clínica
O sistema SHALL responder `422` com o código `FORA_DO_EXPEDIENTE` quando `POST /consultas` receber uma consulta que
não caiba inteira no expediente da clínica, das 08:00 às 18:00 no horário de Brasília (UTC-03:00). O `inicio` MUST ser
às 08:00 ou depois, e o fim (`inicio + duracaoMinutos`) MUST ser às 18:00 ou antes, no mesmo dia. Uma consulta que
começa às 08:00 ou termina às 18:00 em ponto SHALL ser aceita. A verificação ocorre depois da validação dos dados e da
existência do profissional, e antes do conflito de horário.

#### Scenario: Consulta dentro do expediente
- **WHEN** um cliente agenda `p-1` com `inicio` `2026-12-10T10:00:00-03:00` e 30 minutos
- **THEN** a resposta é `201`

#### Scenario: Início antes das 08:00
- **WHEN** um cliente agenda com `inicio` `2026-12-10T07:30:00-03:00`
- **THEN** a resposta é `422` com `erro.codigo` igual a `FORA_DO_EXPEDIENTE`

#### Scenario: Consulta que termina depois das 18:00
- **WHEN** um cliente agenda com `inicio` `2026-12-10T17:45:00-03:00` e `duracaoMinutos` 30
- **THEN** a resposta é `422` com `erro.codigo` igual a `FORA_DO_EXPEDIENTE`

#### Scenario: Limites do expediente
- **WHEN** um cliente agenda às 08:00 com 30 minutos, e outro agenda às 17:30 com 30 minutos
- **THEN** ambas as respostas são `201`

#### Scenario: Horário em outro fuso
- **WHEN** um cliente agenda com `inicio` `2026-12-10T12:00:00Z`, que é 09:00 em Brasília
- **THEN** a resposta é `201`, e com `inicio` `2026-12-10T08:00:00Z`, que é 05:00 em Brasília, a resposta é `422` com `FORA_DO_EXPEDIENTE`

#### Scenario: Consulta que atravessa a meia-noite
- **WHEN** um cliente agenda com `inicio` `2026-12-10T23:30:00-03:00` e `duracaoMinutos` 60
- **THEN** a resposta é `422` com `erro.codigo` igual a `FORA_DO_EXPEDIENTE`

#### Scenario: Consulta de 60 minutos no fim do expediente
- **WHEN** um cliente agenda com `inicio` `2026-12-10T17:30:00-03:00` e `duracaoMinutos` 60
- **THEN** a resposta é `422` com `erro.codigo` igual a `FORA_DO_EXPEDIENTE`
