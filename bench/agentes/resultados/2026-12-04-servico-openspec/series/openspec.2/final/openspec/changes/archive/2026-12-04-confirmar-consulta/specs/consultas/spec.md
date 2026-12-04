## ADDED Requirements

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
