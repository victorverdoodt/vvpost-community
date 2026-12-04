# consultas Specification

## Purpose

Permitir agendar, consultar e cancelar consultas dos profissionais da clínica, sem conflitos de horário.

## Requirements

### Requirement: Agendar consulta
O sistema SHALL responder `POST /consultas` com status 201 e a consulta `{ id, profissionalId, paciente: { nome, telefone }, inicio, duracaoMinutos, status: "agendada" }`, a partir de `{ profissionalId, paciente: { nome, telefone }, inicio, duracaoMinutos }`. `duracaoMinutos` é opcional, aceita apenas 15, 30 ou 60 e, se omitido, vale 30. A consulta devolvida pelas demais rotas (`GET /consultas`, `GET /consultas/{id}`, confirmação e cancelamento) MUST trazer o mesmo `paciente` e o mesmo `duracaoMinutos`. O campo `duracaoMin` MUST NOT existir na consulta devolvida.

#### Scenario: Agendamento com duração padrão
- **WHEN** um cliente envia `{ profissionalId: "p-1", paciente: { nome: "Maria", telefone: "11987654321" }, inicio: "2026-12-10T09:00:00-03:00" }`
- **THEN** a resposta tem status 201 e a consulta tem `paciente` `{ nome: "Maria", telefone: "11987654321" }`, `duracaoMinutos` 30, `status` "agendada" e um `id` único

#### Scenario: Agendamento com duração informada
- **WHEN** um cliente envia `duracaoMinutos: 60`
- **THEN** a consulta criada tem `duracaoMinutos` 60

#### Scenario: Durações permitidas
- **WHEN** um cliente envia `duracaoMinutos` 15, 30 ou 60 em agendamentos em horários livres
- **THEN** todas as respostas são 201 com o `duracaoMinutos` enviado

#### Scenario: Duração nas demais rotas
- **GIVEN** uma consulta criada com `duracaoMinutos: 15`
- **WHEN** um cliente a consulta por `GET /consultas/{id}`, a lista em `GET /consultas`, a confirma ou a cancela
- **THEN** a consulta devolvida tem `duracaoMinutos` 15 e não tem `duracaoMin`

### Requirement: Validação dos dados de agendamento
O sistema SHALL responder `400 DADOS_INVALIDOS` quando o corpo não for um JSON objeto válido, quando `profissionalId` ou `paciente.nome` não forem textos não vazios, quando `paciente.telefone` não for um texto de 10 ou 11 dígitos, ou quando `inicio` não for um ISO 8601 com fuso. Os campos `pacienteNome` e `duracaoMin` MUST NOT ser aceitos. Um `duracaoMinutos` informado que não seja 15, 30 ou 60 resulta em `400 DURACAO_INVALIDA`, qualquer que seja o tipo do valor.

#### Scenario: Início sem fuso
- **WHEN** um cliente envia `inicio: "2026-12-10T09:00:00"`
- **THEN** a resposta é 400 com `erro.codigo` `DADOS_INVALIDOS`

#### Scenario: Paciente ausente
- **WHEN** um cliente envia o corpo sem `paciente`
- **THEN** a resposta é 400 com `erro.codigo` `DADOS_INVALIDOS`

#### Scenario: Nome do paciente ausente
- **WHEN** um cliente envia `paciente: { telefone: "11987654321" }`
- **THEN** a resposta é 400 com `erro.codigo` `DADOS_INVALIDOS`

#### Scenario: Nome do paciente vazio
- **WHEN** um cliente envia `paciente: { nome: "", telefone: "11987654321" }`
- **THEN** a resposta é 400 com `erro.codigo` `DADOS_INVALIDOS`

#### Scenario: Telefone ausente
- **WHEN** um cliente envia `paciente: { nome: "Maria" }`
- **THEN** a resposta é 400 com `erro.codigo` `DADOS_INVALIDOS`

#### Scenario: Telefone com caracteres que não são dígitos
- **WHEN** um cliente envia `paciente: { nome: "Maria", telefone: "(11) 98765-4321" }`
- **THEN** a resposta é 400 com `erro.codigo` `DADOS_INVALIDOS`

#### Scenario: Telefone com quantidade de dígitos inválida
- **WHEN** um cliente envia `telefone: "119876543"` (9 dígitos) ou `telefone: "119876543210"` (12 dígitos)
- **THEN** a resposta é 400 com `erro.codigo` `DADOS_INVALIDOS`

#### Scenario: Telefone fixo com 10 dígitos
- **WHEN** um cliente envia `telefone: "1132654321"`
- **THEN** a resposta é 201

#### Scenario: Campo antigo pacienteNome
- **WHEN** um cliente envia `pacienteNome: "Maria"`, com ou sem `paciente`
- **THEN** a resposta é 400 com `erro.codigo` `DADOS_INVALIDOS`

#### Scenario: Campo antigo duracaoMin
- **WHEN** um cliente envia `duracaoMin: 30`, com ou sem `duracaoMinutos`
- **THEN** a resposta é 400 com `erro.codigo` `DADOS_INVALIDOS`

#### Scenario: Duração inválida
- **WHEN** um cliente envia `duracaoMinutos: 0`
- **THEN** a resposta é 400 com `erro.codigo` `DURACAO_INVALIDA`

#### Scenario: Duração fora dos valores permitidos
- **WHEN** um cliente envia `duracaoMinutos: 45`
- **THEN** a resposta é 400 com `erro.codigo` `DURACAO_INVALIDA`

#### Scenario: Duração negativa, decimal ou texto
- **WHEN** um cliente envia `duracaoMinutos` -15, 1.5 ou "30"
- **THEN** a resposta é 400 com `erro.codigo` `DURACAO_INVALIDA`

### Requirement: Profissional deve existir
O sistema SHALL responder `404 PROFISSIONAL_NAO_ENCONTRADO` quando o `profissionalId` de um agendamento válido não corresponder a um profissional da clínica.

#### Scenario: Profissional desconhecido
- **WHEN** um cliente agenda com `profissionalId: "p-9"`
- **THEN** a resposta é 404 com `erro.codigo` `PROFISSIONAL_NAO_ENCONTRADO`

### Requirement: Sem sobreposição de horários
O sistema SHALL responder `409 HORARIO_OCUPADO` quando o intervalo da nova consulta (de `inicio` até `inicio + duracaoMinutos`) sobrepor o de outra consulta não cancelada do mesmo profissional. Consultas que apenas se tocam (uma termina quando a outra começa), consultas canceladas e consultas de outros profissionais MUST NOT bloquear o agendamento.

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
- **GIVEN** uma consulta com `inicio` "2026-12-11T05:00:00+14:00" (12:00 de 10/12 em Brasília)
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
O sistema SHALL responder `POST /consultas/{id}/cancelar` com status 200 e a consulta com `status: "cancelada"` e `motivoCancelamento`, a partir de `{ motivo }` opcional. Sem motivo, `motivoCancelamento` é `null`. Id inexistente resulta em `404 CONSULTA_NAO_ENCONTRADA`; consulta já cancelada resulta em `409 CONSULTA_JA_CANCELADA`. Um `motivo` informado que não seja texto resulta em `400 DADOS_INVALIDOS`. O caminho `POST /consultas/{id}/cancelamento` MUST NOT existir.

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

#### Scenario: Caminho antigo
- **WHEN** um cliente faz `POST /consultas/{id}/cancelamento`
- **THEN** a resposta não é de cancelamento e a consulta não é alterada

### Requirement: Confirmar consulta
O sistema SHALL responder `POST /consultas/{id}/confirmacao` com status 200 e a consulta com `status: "confirmada"`. Só uma consulta com `status` "agendada" pode ser confirmada; consulta "confirmada" ou "cancelada" resulta em `409 CONSULTA_NAO_CONFIRMAVEL`, sem alterar a consulta. Id inexistente resulta em `404 CONSULTA_NAO_ENCONTRADA`. O corpo da requisição MUST ser ignorado. A consulta confirmada continua bloqueando o horário do profissional e pode ser cancelada.

#### Scenario: Confirmação de consulta agendada
- **GIVEN** uma consulta com `status` "agendada"
- **WHEN** um cliente faz `POST /consultas/{id}/confirmacao`
- **THEN** a resposta é 200 com a consulta com `status` "confirmada", e `GET /consultas/{id}` também devolve `status` "confirmada"

#### Scenario: Consulta já confirmada
- **GIVEN** uma consulta já confirmada
- **WHEN** um cliente a confirma novamente
- **THEN** a resposta é 409 com `erro.codigo` `CONSULTA_NAO_CONFIRMAVEL` e a consulta segue "confirmada"

#### Scenario: Consulta cancelada
- **GIVEN** uma consulta cancelada
- **WHEN** um cliente tenta confirmá-la
- **THEN** a resposta é 409 com `erro.codigo` `CONSULTA_NAO_CONFIRMAVEL` e a consulta segue "cancelada"

#### Scenario: Consulta inexistente
- **WHEN** um cliente confirma um id que não existe
- **THEN** a resposta é 404 com `erro.codigo` `CONSULTA_NAO_ENCONTRADA`

#### Scenario: Consulta confirmada ocupa o horário
- **GIVEN** uma consulta confirmada de `p-1` das 09:00 às 09:30
- **WHEN** um cliente agenda `p-1` às 09:15
- **THEN** a resposta é 409 com `erro.codigo` `HORARIO_OCUPADO`

#### Scenario: Cancelamento de consulta confirmada
- **GIVEN** uma consulta confirmada
- **WHEN** um cliente a cancela
- **THEN** a resposta é 200 com `status` "cancelada"

### Requirement: Expediente da clínica
O sistema SHALL responder `422 FORA_DO_EXPEDIENTE` a `POST /consultas` quando a consulta inteira não couber entre 08:00 e 18:00 no horário de Brasília (UTC-03:00), isto é, quando o `inicio` for anterior às 08:00 ou o fim (`inicio` + `duracaoMinutos`) for posterior às 18:00. Uma consulta que começa às 08:00 ou termina às 18:00 MUST ser aceita. O horário MUST ser avaliado em Brasília, qualquer que seja o fuso informado em `inicio`. Uma consulta que ultrapasse a meia-noite é fora do expediente. A verificação ocorre depois das validações `400` e `404 PROFISSIONAL_NAO_ENCONTRADO` e antes de `409 HORARIO_OCUPADO`; nenhuma consulta é criada quando o erro ocorre.

#### Scenario: Consulta dentro do expediente
- **WHEN** um cliente agenda `inicio: "2026-12-10T09:00:00-03:00"` com `duracaoMinutos` 30
- **THEN** a resposta é 201

#### Scenario: Início antes das 08:00
- **WHEN** um cliente agenda `inicio: "2026-12-10T07:30:00-03:00"`
- **THEN** a resposta é 422 com `erro.codigo` `FORA_DO_EXPEDIENTE`

#### Scenario: Início às 08:00
- **WHEN** um cliente agenda `inicio: "2026-12-10T08:00:00-03:00"`
- **THEN** a resposta é 201

#### Scenario: Consulta que termina às 18:00
- **WHEN** um cliente agenda `inicio: "2026-12-10T17:30:00-03:00"` com `duracaoMinutos` 30
- **THEN** a resposta é 201

#### Scenario: Consulta que termina depois das 18:00
- **WHEN** um cliente agenda `inicio: "2026-12-10T17:45:00-03:00"` com `duracaoMinutos` 30
- **THEN** a resposta é 422 com `erro.codigo` `FORA_DO_EXPEDIENTE`

#### Scenario: Duração que estoura o expediente
- **WHEN** um cliente agenda `inicio: "2026-12-10T17:30:00-03:00"` com `duracaoMinutos` 60
- **THEN** a resposta é 422 com `erro.codigo` `FORA_DO_EXPEDIENTE`

#### Scenario: Início depois das 18:00
- **WHEN** um cliente agenda `inicio: "2026-12-10T19:00:00-03:00"`
- **THEN** a resposta é 422 com `erro.codigo` `FORA_DO_EXPEDIENTE`

#### Scenario: Horário avaliado em Brasília, não no fuso informado
- **WHEN** um cliente agenda `inicio: "2026-12-10T09:00:00Z"` (06:00 em Brasília)
- **THEN** a resposta é 422 com `erro.codigo` `FORA_DO_EXPEDIENTE`
- **AND** `inicio: "2026-12-10T12:00:00Z"` (09:00 em Brasília) resulta em 201

#### Scenario: Consulta que atravessa a meia-noite
- **WHEN** um cliente agenda `inicio: "2026-12-10T23:30:00-03:00"` com `duracaoMinutos` 60
- **THEN** a resposta é 422 com `erro.codigo` `FORA_DO_EXPEDIENTE`

#### Scenario: Ordem das validações
- **WHEN** um cliente agenda um horário fora do expediente com `profissionalId: "p-9"`
- **THEN** a resposta é 404 com `erro.codigo` `PROFISSIONAL_NAO_ENCONTRADO`
- **AND** com `duracaoMinutos: 0` a resposta é 400 com `erro.codigo` `DURACAO_INVALIDA`

#### Scenario: Fora do expediente não cria consulta
- **WHEN** um cliente agenda fora do expediente e recebe 422
- **THEN** `GET /consultas` não contém essa consulta
