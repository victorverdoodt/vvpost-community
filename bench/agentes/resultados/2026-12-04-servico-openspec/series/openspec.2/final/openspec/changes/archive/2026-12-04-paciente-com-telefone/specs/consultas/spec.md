## MODIFIED Requirements

### Requirement: Agendar consulta
O sistema SHALL responder `POST /consultas` com `201` e a consulta criada `{ id, profissionalId, paciente, inicio,
duracaoMin, status }`, com `status` igual a `"agendada"`, a partir de `{ profissionalId, paciente, inicio, duracaoMin }`.
O `paciente` é um objeto `{ nome, telefone }`, devolvido como enviado. O `inicio` MUST ser uma data ISO 8601 com fuso;
`duracaoMin` é opcional e seu padrão é 30. A consulta devolvida por `GET /consultas`, `GET /consultas/{id}` e pelo
cancelamento SHALL ter o mesmo formato, com `paciente` e sem `pacienteNome`.

#### Scenario: Agendamento com duração padrão
- **WHEN** um cliente envia `profissionalId` `p-1`, `paciente` com `nome` e `telefone` válidos e `inicio` válido, sem `duracaoMin`
- **THEN** a resposta é `201` com a consulta, `paciente` igual ao enviado, `duracaoMin` igual a 30, `status` igual a `"agendada"` e sem `pacienteNome`

#### Scenario: Agendamento com duração informada
- **WHEN** um cliente envia `duracaoMin` igual a 45 junto com os demais dados válidos
- **THEN** a resposta é `201` com `duracaoMin` igual a 45

#### Scenario: Paciente na consulta consultada
- **GIVEN** uma consulta agendada com `paciente` `{ "nome": "Maria", "telefone": "11999998888" }`
- **WHEN** um cliente faz `GET /consultas/{id}`
- **THEN** a resposta é `200` com `paciente` igual a `{ "nome": "Maria", "telefone": "11999998888" }`

### Requirement: Validação dos dados do agendamento
O sistema SHALL responder `400` com o código `DADOS_INVALIDOS` quando o corpo não for um JSON objeto válido, quando
`paciente` for ausente ou não for um objeto, quando `paciente.nome` for ausente ou vazio, quando `paciente.telefone`
for ausente ou não for um texto de 10 ou 11 dígitos (somente `0-9`), quando o campo antigo `pacienteNome` estiver
presente, quando `inicio` não for uma data ISO 8601 com fuso, ou quando `duracaoMin`, se informado, não for um inteiro
positivo.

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
- **WHEN** um cliente envia `duracaoMin` igual a 0 ou a um valor não inteiro
- **THEN** a resposta é `400` com `erro.codigo` igual a `DADOS_INVALIDOS`
