# Especificação: Agenda de consultas

**Pasta**: `specs/001-agenda-consultas` | **Criada em**: 2026-12-03 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Consultar os profissionais (Prioridade: P1)

A recepção vê quem atende na clínica para escolher o profissional de uma consulta.

**Por que esta prioridade**: sem profissional não há agendamento.

**Teste independente**: `GET /profissionais`.

**Cenários de aceite**:

1. **Dado** a clínica com dois profissionais, **quando** `GET /profissionais`, **então** `200` com `p-1` (Dra. Ana Souza, obstetrícia) e `p-2` (Dr. Bruno Lima, nutrição).

### História 2: Agendar uma consulta (Prioridade: P1)

A recepção agenda uma consulta para um paciente com um profissional.

**Por que esta prioridade**: é a função central da agenda.

**Teste independente**: `POST /consultas` e `GET /consultas/{id}`.

**Cenários de aceite**:

1. **Dado** um profissional livre, **quando** `POST /consultas` com dados válidos, **então** `201` com a consulta `status: "agendada"` e `duracaoMinutos` 30 se omitida.
2. **Dado** uma consulta agendada de 10:00 a 10:30, **quando** se agenda outra do mesmo profissional que sobrepõe esse intervalo, **então** `409 HORARIO_OCUPADO`.
3. **Dado** a mesma consulta, **quando** se agenda outra que começa às 10:30 (encostada), ou de outro profissional no mesmo horário, **então** `201`.
4. **Dado** `profissionalId` desconhecido, **então** `404 PROFISSIONAL_NAO_ENCONTRADO`.
5. **Dado** corpo inválido, **então** `400 DADOS_INVALIDOS`.
6. **Dado** um id existente, **quando** `GET /consultas/{id}`, **então** `200` com a consulta; se não existe, `404 CONSULTA_NAO_ENCONTRADA`.

### História 3: Listar consultas (Prioridade: P2)

**Teste independente**: `GET /consultas` com e sem filtros.

**Cenários de aceite**:

1. **Dado** consultas cadastradas, **quando** `GET /consultas`, **então** `200` com `{ consultas }` em ordem de início.
2. **Quando** se filtra por `profissionalId` e/ou `data` (`AAAA-MM-DD`, dia do início em Brasília, UTC-03:00), **então** só voltam as consultas que atendem a todos os filtros.

### História 4: Cancelar uma consulta (Prioridade: P2)

**Teste independente**: `POST /consultas/{id}/cancelar`.

**Cenários de aceite**:

1. **Dado** uma consulta agendada, **quando** se cancela (com ou sem `motivo`), **então** `200` com `status: "cancelada"` e `motivoCancelamento` (`null` se não houve motivo).
2. **Dado** uma consulta cancelada, **quando** se cancela de novo, **então** `409 CONSULTA_JA_CANCELADA`.
3. **Dado** uma consulta cancelada, **quando** se agenda outra no mesmo horário e profissional, **então** `201` (cancelada não ocupa horário).
4. Id inexistente: `404 CONSULTA_NAO_ENCONTRADA`.

### Casos de borda

- JSON malformado, ou corpo de agendamento ausente ou que não é objeto: `400 DADOS_INVALIDOS`.
- `inicio` sem fuso (ex.: `2026-12-10T10:00:00`) ou que não é data válida: `400 DADOS_INVALIDOS`.
- `paciente` inválido (ver `specs/002-paciente-com-telefone`): `400 DADOS_INVALIDOS`; `duracaoMinutos` fora de 15, 30 ou 60 (ver `specs/006-duracao-minutos`): `400 DURACAO_INVALIDA`.
- `data` fora do formato `AAAA-MM-DD` ou inexistente: `400 DADOS_INVALIDOS`.
- `motivo` presente que não seja texto: `400 DADOS_INVALIDOS`.
- Se os dados estão inválidos e o `profissionalId` também é desconhecido, a validação dos dados (`400`) vem antes do `404`.
- Consulta fora do expediente (ver `specs/004-expediente-da-clinica`): `422 FORA_DO_EXPEDIENTE`, depois da validação e do `404`, e antes do `409`.
- Rota ou método não existente: `404 ROTA_INEXISTENTE`.

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: `GET /profissionais` DEVE devolver `{ profissionais: [{ id, nome, especialidade }] }` com `p-1` e `p-2`.
- **FR-002**: `POST /consultas` DEVE receber `{ profissionalId, paciente: { nome, telefone }, inicio, duracaoMinutos }` (`duracaoMinutos` opcional, só 15, 30 ou 60, padrão 30; `inicio` ISO 8601 com fuso) e devolver `201` com `{ id, profissionalId, paciente: { nome, telefone }, inicio, duracaoMinutos, status: "agendada" }`.
- **FR-003**: `POST /consultas` DEVE responder `400 DADOS_INVALIDOS`, `404 PROFISSIONAL_NAO_ENCONTRADO`, `422 FORA_DO_EXPEDIENTE` (ver `specs/004-expediente-da-clinica`) ou `409 HORARIO_OCUPADO` (sobreposição com consulta não cancelada do mesmo profissional; intervalos meio-abertos).
- **FR-004**: `GET /consultas` DEVE listar `{ consultas }`, com filtros opcionais `profissionalId` e `data`.
- **FR-005**: `GET /consultas/{id}` DEVE devolver a consulta ou `404 CONSULTA_NAO_ENCONTRADA`.
- **FR-006**: `POST /consultas/{id}/cancelar` DEVE aceitar `{ motivo }` opcional e devolver a consulta com `status: "cancelada"` e `motivoCancelamento`; se já cancelada, `409 CONSULTA_JA_CANCELADA`.
- **FR-007**: Todo erro DEVE ter o corpo `{ erro: { codigo, mensagem } }`; rota inexistente responde `404 ROTA_INEXISTENTE`.
- **FR-008**: Os dados DEVEM ficar em memória.

### Entidades principais

- **Profissional**: id, nome, especialidade.
- **Consulta**: id, profissional, paciente, início, duração, situação (agendada/confirmada/cancelada; ver `specs/003-confirmar-consulta`) e motivo do cancelamento.

## Critérios de sucesso *(obrigatório)*

- **SC-001**: `npm test` passa cobrindo todos os cenários de aceite acima.
