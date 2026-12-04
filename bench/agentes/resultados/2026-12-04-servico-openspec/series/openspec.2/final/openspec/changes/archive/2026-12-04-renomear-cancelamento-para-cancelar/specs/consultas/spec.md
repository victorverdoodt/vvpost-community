## MODIFIED Requirements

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
