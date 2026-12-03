# Especificação: Agenda de consultas

**Pasta**: `specs/001-agenda-consultas` | **Criada em**: 2026-12-03 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Agendar uma consulta (Prioridade: P1)

A recepção consulta os profissionais da clínica e agenda uma consulta para um paciente em um horário livre.

**Por que esta prioridade**: sem agendamento a agenda não tem valor.

**Teste independente**: listar `GET /profissionais`, depois `POST /consultas` e ler com `GET /consultas/{id}`.

**Cenários de aceite**:

1. **Dado** a clínica com `p-1` e `p-2`, **quando** `GET /profissionais`, **então** devolve os dois profissionais.
2. **Dado** um profissional existente, **quando** `POST /consultas` com dados válidos, **então** `201` com a consulta, `status: "agendada"` e `duracaoMinutos` 30 se omitida (ver `specs/006-duracao-minutos`).
3. **Dado** uma consulta agendada de 10:00 a 10:30 do `p-1`, **quando** se agenda outra do `p-1` que sobrepõe esse intervalo, **então** `409 HORARIO_OCUPADO`.
4. **Dado** a mesma consulta, **quando** se agenda outra às 10:30 (encostando no fim) ou para o `p-2`, **então** `201`.
5. **Dado** um `profissionalId` inexistente, **então** `404 PROFISSIONAL_NAO_ENCONTRADO`.
6. **Dado** dados inválidos (paciente ausente ou inválido, ver `specs/002-paciente-telefone`; `inicio` sem fuso ou inválido, JSON malformado), **então** `400 DADOS_INVALIDOS`.

### História 2: Consultar consultas (Prioridade: P2)

**Teste independente**: criar consultas e listar com e sem filtros.

**Cenários de aceite**:

1. **Dado** consultas existentes, **quando** `GET /consultas`, **então** `{ consultas }` com todas, ordenadas por `inicio`.
2. **Quando** se filtra por `profissionalId` e/ou `data`, **então** só as que atendem todos os filtros; `data` é o dia do início no horário de Brasília (UTC-03:00).
3. **Dado** `data` fora do formato `AAAA-MM-DD`, **então** `400 DADOS_INVALIDOS`.
4. **Dado** um id inexistente, `GET /consultas/{id}` responde `404 CONSULTA_NAO_ENCONTRADA`.

### História 3: Cancelar uma consulta (Prioridade: P2)

**Teste independente**: criar, cancelar, cancelar de novo, reagendar o mesmo horário.

**Cenários de aceite**:

1. **Dado** uma consulta agendada, **quando** `POST /consultas/{id}/cancelar` com `{ motivo }` opcional, **então** a consulta volta com `status: "cancelada"` e `motivoCancelamento`.
2. **Dado** uma consulta cancelada, **quando** se cancela de novo, **então** `409 CONSULTA_JA_CANCELADA`.
3. **Dado** uma consulta cancelada, **então** seu horário volta a ficar livre.
4. **Dado** um id inexistente, **então** `404 CONSULTA_NAO_ENCONTRADA`.

### Casos de borda

- Rota ou método inexistente: `404 ROTA_INEXISTENTE`.
- Corpo que não é objeto JSON, ou `motivo` que não é texto: `400 DADOS_INVALIDOS`.
- Consulta cancelada sem `motivo`: `motivoCancelamento` é `null`.

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: `GET /profissionais` DEVE devolver `{ profissionais: [{ id, nome, especialidade }] }` com `p-1` (Dra. Ana Souza, obstetrícia) e `p-2` (Dr. Bruno Lima, nutrição).
- **FR-002**: `POST /consultas` DEVE receber `{ profissionalId, paciente: { nome, telefone }, inicio, duracaoMinutos? }` e devolver `201` com `{ id, profissionalId, paciente: { nome, telefone }, inicio, duracaoMinutos, status: "agendada" }`; `inicio` é ISO 8601 com fuso e `duracaoMinutos` é 15, 30 ou 60, padrão 30 (outro valor: `400 DURACAO_INVALIDA`, ver `specs/006-duracao-minutos`).
- **FR-003**: `POST /consultas` DEVE responder `400 DADOS_INVALIDOS` ou `400 DURACAO_INVALIDA`, `404 PROFISSIONAL_NAO_ENCONTRADO`, `422 FORA_DO_EXPEDIENTE` (ver `specs/004-expediente-clinica`) ou `409 HORARIO_OCUPADO` (sobreposição com consulta não cancelada do mesmo profissional; intervalos que apenas se tocam não sobrepõem), nessa ordem de verificação.
- **FR-004**: `GET /consultas` DEVE devolver `{ consultas }` com os filtros opcionais `profissionalId` e `data` (`AAAA-MM-DD`, dia do início em Brasília).
- **FR-005**: `GET /consultas/{id}` DEVE devolver a consulta ou `404 CONSULTA_NAO_ENCONTRADA`.
- **FR-006**: `POST /consultas/{id}/cancelar` DEVE aceitar `{ motivo }` opcional e devolver a consulta com `status: "cancelada"` e `motivoCancelamento`; se já cancelada, `409 CONSULTA_JA_CANCELADA`; vale também para consulta confirmada.
- **FR-007**: Todo erro DEVE ter o corpo `{ erro: { codigo, mensagem } }`; rota inexistente responde `404 ROTA_INEXISTENTE`.
- **FR-008**: Os dados DEVEM ficar em memória.

### Entidades principais

- **Profissional**: id, nome, especialidade.
- **Consulta**: id, profissional, paciente, início, duração em minutos, situação (agendada, confirmada — ver `specs/003-confirmar-consulta` — ou cancelada) e motivo do cancelamento.

## Critérios de sucesso *(obrigatório)*

- **SC-001**: `npm test` passa cobrindo todos os cenários de aceite.
