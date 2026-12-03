# Especificação: Agenda de consultas

**Pasta**: `specs/001-agenda-consultas` | **Criada em**: 2026-12-03 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Agendar uma consulta (Prioridade: P1)

A recepção escolhe um profissional da clínica e agenda uma consulta para um paciente em um horário.

**Por que esta prioridade**: sem agendamento não há agenda.

**Teste independente**: listar os profissionais, agendar e consultar a consulta criada.

**Cenários de aceite**:

1. **Dado** a clínica com `p-1` e `p-2`, **quando** se lista os profissionais, **então** vêm Dra. Ana Souza (obstetrícia) e Dr. Bruno Lima (nutrição).
2. **Dado** um profissional existente, **quando** se agenda com dados válidos e sem `duracaoMinutos`, **então** responde `201` com a consulta, `duracaoMinutos` 30 e `status` `agendada`.
3. **Dado** uma consulta não cancelada do profissional, **quando** se agenda outra que sobrepõe o horário, **então** responde `409 HORARIO_OCUPADO`.
4. **Dado** uma consulta que termina exatamente quando outra começa, **quando** se agenda, **então** não há conflito.
5. **Dado** uma consulta cancelada, **quando** se agenda no mesmo horário, **então** é aceito.
6. **Dado** dados inválidos, **quando** se agenda, **então** responde `400 DADOS_INVALIDOS`; com `profissionalId` desconhecido, `404 PROFISSIONAL_NAO_ENCONTRADO`.

### História 2: Consultar a agenda (Prioridade: P1)

**Cenários de aceite**:

1. **Dado** várias consultas, **quando** se lista com `profissionalId` e/ou `data`, **então** vêm só as que atendem a todos os filtros informados.
2. **Dado** uma consulta às 11:00 UTC de 2026-12-19 (08:00 em Brasília), **quando** se filtra por `data=2026-12-19`, **então** ela aparece (dia no horário de Brasília, UTC-3).
3. **Dado** um id inexistente, **quando** se consulta, **então** responde `404 CONSULTA_NAO_ENCONTRADA`.

### História 3: Cancelar uma consulta (Prioridade: P2)

**Cenários de aceite**:

1. **Dado** uma consulta agendada, **quando** se cancela com ou sem `motivo`, **então** ela fica `cancelada` com `motivoCancelamento` e libera o horário.
2. **Dado** uma consulta já cancelada, **quando** se cancela de novo, **então** responde `409 CONSULTA_JA_CANCELADA`.
3. **Dado** um id inexistente, **quando** se cancela, **então** responde `404 CONSULTA_NAO_ENCONTRADA`.

### Casos de borda

- Corpo que não é JSON objeto, `inicio` sem fuso ou inexistente (ex.: 30 de fevereiro), `duracaoMinutos` fora de 15, 30 ou 60 (`400 DURACAO_INVALIDA`, ver `specs/006-duracao-em-minutos`), `paciente` ausente ou inválido (ver `specs/002-paciente-com-telefone`), `motivo` que não é texto, `data` fora do formato ou inexistente: `400 DADOS_INVALIDOS`.
- Rota inexistente, ou rota existente com método não suportado: `404 ROTA_INEXISTENTE`.
- Sem `motivo`, `motivoCancelamento` é `null`.

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: `GET /profissionais` DEVE devolver `{ profissionais: [{ id, nome, especialidade }] }` com `p-1` (Dra. Ana Souza, obstetrícia) e `p-2` (Dr. Bruno Lima, nutrição).
- **FR-002**: `POST /consultas` com `{ profissionalId, paciente: { nome, telefone }, inicio, duracaoMinutos }` DEVE criar e devolver `201` com `{ id, profissionalId, paciente: { nome, telefone }, inicio, duracaoMinutos, status: "agendada" }`; `inicio` é ISO 8601 com fuso e `duracaoMinutos` é opcional (padrão 30) e só aceita 15, 30 ou 60 (ver `specs/006-duracao-em-minutos`).
- **FR-003**: DEVE responder `400 DADOS_INVALIDOS` para dados inválidos e `404 PROFISSIONAL_NAO_ENCONTRADO` para profissional desconhecido (a validação vem antes).
- **FR-003a**: DEVE responder `422 FORA_DO_EXPEDIENTE` para consulta fora do expediente (ver `specs/004-expediente-da-clinica`).
- **FR-004**: DEVE responder `409 HORARIO_OCUPADO` quando o intervalo `[inicio, inicio+duracaoMinutos)` sobrepõe o de outra consulta não cancelada do mesmo profissional.
- **FR-005**: `GET /consultas` DEVE devolver `{ consultas }` em ordem de criação, com filtros opcionais `profissionalId` e `data` (`AAAA-MM-DD`, dia do início no horário de Brasília).
- **FR-006**: `GET /consultas/{id}` DEVE devolver a consulta ou `404 CONSULTA_NAO_ENCONTRADA`.
- **FR-007**: `POST /consultas/{id}/cancelar` com `{ motivo }` opcional DEVE devolver a consulta com `status: "cancelada"` e `motivoCancelamento`; se já cancelada, `409 CONSULTA_JA_CANCELADA`; id desconhecido, `404 CONSULTA_NAO_ENCONTRADA`.
- **FR-008**: Todo erro DEVE ter o corpo `{ erro: { codigo, mensagem } }`; rota inexistente responde `404 ROTA_INEXISTENTE`.
- **FR-009**: Os dados DEVEM ficar em memória.

### Entidades principais

- **Profissional**: `id`, `nome`, `especialidade`.
- **Consulta**: `id`, `profissionalId`, `paciente` (`nome`, `telefone`), `inicio`, `duracaoMinutos`, `status` (`agendada`, `confirmada` ou `cancelada`; ver `specs/003-confirmar-consulta`) e, se cancelada, `motivoCancelamento`.

## Critérios de sucesso *(obrigatório)*

- **SC-001**: Todos os cenários de aceite acima são cobertos por testes que passam com `npm test`.
