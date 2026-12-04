## MODIFIED Requirements

### Requirement: Agendar consulta
O sistema SHALL responder `POST /consultas` com status 201 e a consulta `{ id, profissionalId, paciente: { nome, telefone }, inicio, duracaoMin, status: "agendada" }`, a partir de `{ profissionalId, paciente: { nome, telefone }, inicio, duracaoMin }`. `duracaoMin` é opcional e, se omitido, vale 30. A consulta devolvida pelas demais rotas (`GET /consultas`, `GET /consultas/{id}` e o cancelamento) MUST trazer o mesmo `paciente`.

#### Scenario: Agendamento com duração padrão
- **WHEN** um cliente envia `{ profissionalId: "p-1", paciente: { nome: "Maria", telefone: "11987654321" }, inicio: "2026-12-10T09:00:00-03:00" }`
- **THEN** a resposta tem status 201 e a consulta tem `paciente` `{ nome: "Maria", telefone: "11987654321" }`, `duracaoMin` 30, `status` "agendada" e um `id` único

#### Scenario: Agendamento com duração informada
- **WHEN** um cliente envia `duracaoMin: 45`
- **THEN** a consulta criada tem `duracaoMin` 45

### Requirement: Validação dos dados de agendamento
O sistema SHALL responder `400 DADOS_INVALIDOS` quando o corpo não for um JSON objeto válido, quando `profissionalId` ou `paciente.nome` não forem textos não vazios, quando `paciente.telefone` não for um texto de 10 ou 11 dígitos, quando `inicio` não for um ISO 8601 com fuso, ou quando `duracaoMin` informado não for um inteiro positivo. O campo `pacienteNome` MUST NOT ser aceito.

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

#### Scenario: Duração inválida
- **WHEN** um cliente envia `duracaoMin: 0`
- **THEN** a resposta é 400 com `erro.codigo` `DADOS_INVALIDOS`
