## ADDED Requirements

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
