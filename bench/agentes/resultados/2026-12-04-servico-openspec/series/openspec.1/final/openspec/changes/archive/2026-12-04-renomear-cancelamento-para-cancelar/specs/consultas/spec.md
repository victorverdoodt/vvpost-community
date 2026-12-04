## MODIFIED Requirements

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
