# Especificação: Agenda de consultas

**Pasta**: `specs/001-agenda-consultas` | **Criada em**: 2026-12-04 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Agendar uma consulta (Prioridade: P1)

A recepção escolhe um profissional da clínica e agenda uma consulta para um paciente em um horário livre.

**Por que esta prioridade**: é o objetivo central da agenda.

**Teste independente**: listar os profissionais, agendar com `POST /consultas` e ler a consulta criada.

**Cenários de aceite**:

1. **Dado** os dois profissionais da clínica, **quando** `GET /profissionais`, **então** vêm `p-1` (Dra. Ana Souza, obstetrícia) e `p-2` (Dr. Bruno Lima, nutrição).
2. **Dado** um profissional livre, **quando** `POST /consultas` com dados válidos, **então** `201` com a consulta, `status: "agendada"` e `duracaoMinutos` 30 se omitida (ver spec 006).
3. **Dado** uma consulta agendada do profissional, **quando** outra consulta sobrepõe o horário, **então** `409 HORARIO_OCUPADO`.
4. **Dado** uma consulta que termina às 10:30, **quando** outra do mesmo profissional começa às 10:30, **então** é aceita.
5. **Dado** uma consulta de outro profissional no mesmo horário, **quando** se agenda, **então** é aceita.
6. **Dado** um `profissionalId` inexistente, **quando** se agenda, **então** `404 PROFISSIONAL_NAO_ENCONTRADO`.
7. **Dado** dados inválidos, **quando** se agenda, **então** `400 DADOS_INVALIDOS`.
8. **Dado** uma consulta que não cabe entre 08:00 e 18:00 (Brasília), **quando** se agenda, **então** `422 FORA_DO_EXPEDIENTE` (ver spec 004).

### História 2: Consultar a agenda (Prioridade: P2)

**Teste independente**: criar consultas e listar com e sem filtros.

**Cenários de aceite**:

1. **Dado** consultas criadas, **quando** `GET /consultas`, **então** todas vêm em `{ consultas }`.
2. **Dado** consultas de vários profissionais e dias, **quando** se filtra por `profissionalId` e/ou `data`, **então** vêm só as que atendem a todos os filtros; `data` é o dia do início no horário de Brasília (UTC-3).
3. **Dado** `data` fora do formato `AAAA-MM-DD`, **quando** se lista, **então** `400 DADOS_INVALIDOS`.
4. **Dado** um id existente, **quando** `GET /consultas/{id}`, **então** a consulta; se não existe, `404 CONSULTA_NAO_ENCONTRADA`.

### História 3: Cancelar uma consulta (Prioridade: P2)

**Teste independente**: agendar, cancelar, cancelar de novo e reagendar o mesmo horário.

**Cenários de aceite**:

1. **Dado** uma consulta agendada, **quando** `POST /consultas/{id}/cancelar` com `{ motivo }`, **então** a consulta volta com `status: "cancelada"` e `motivoCancelamento`.
2. **Dado** uma consulta cancelada, **quando** se cancela de novo, **então** `409 CONSULTA_JA_CANCELADA`.
3. **Dado** uma consulta cancelada, **quando** se agenda no mesmo horário, **então** é aceito.
4. **Dado** um id inexistente, **quando** se cancela, **então** `404 CONSULTA_NAO_ENCONTRADA`.

### Casos de borda

- Corpo que não é JSON objeto, `inicio` sem fuso ou inexistente (ex.: 30 de fevereiro), `paciente` inválido (ver spec 002) ou `motivo` que não é texto: `400 DADOS_INVALIDOS`.
- `duracaoMinutos` diferente de 15, 30 ou 60: `400 DURACAO_INVALIDA` (spec 006).
- Rota ou método que não existe: `404 ROTA_INEXISTENTE`.

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: O sistema DEVE listar em `GET /profissionais` os profissionais `p-1` e `p-2`, com `id`, `nome` e `especialidade`.
- **FR-002**: O sistema DEVE criar consultas em `POST /consultas` a partir de `profissionalId`, `paciente` (`nome` e `telefone`, ver spec 002), `inicio` (ISO 8601 com fuso) e `duracaoMinutos` opcional (15, 30 ou 60; padrão 30, ver spec 006), respondendo `201`, ou `422 FORA_DO_EXPEDIENTE` se a consulta não cabe no expediente (ver spec 004).
- **FR-003**: O sistema DEVE recusar com `409 HORARIO_OCUPADO` a consulta que sobrepõe outra não cancelada do mesmo profissional; consultas apenas encostadas não se sobrepõem.
- **FR-004**: O sistema DEVE listar consultas em `GET /consultas`, com os filtros opcionais `profissionalId` e `data`.
- **FR-005**: O sistema DEVE devolver uma consulta em `GET /consultas/{id}` ou `404 CONSULTA_NAO_ENCONTRADA`.
- **FR-006**: O sistema DEVE cancelar em `POST /consultas/{id}/cancelar` (`motivo` opcional), e responder `409 CONSULTA_JA_CANCELADA` se já cancelada.
- **FR-008**: O sistema DEVE permitir confirmar consultas em `POST /consultas/{id}/confirmacao` (ver spec 003); o cancelamento vale para consulta `agendada` ou `confirmada`, e a `confirmada` ainda ocupa o horário.
- **FR-007**: Todo erro DEVE ter o corpo `{ erro: { codigo, mensagem } }`; rota inexistente responde `404 ROTA_INEXISTENTE`.

### Entidades principais

- **Profissional**: `id`, `nome`, `especialidade`.
- **Consulta**: `id`, `profissionalId`, `paciente` (`nome`, `telefone`), `inicio`, `duracaoMinutos`, `status` (`agendada`, `confirmada` ou `cancelada`, ver spec 003) e, se cancelada, `motivoCancelamento`.

## Critérios de sucesso *(obrigatório)*

- **SC-001**: Todos os cenários de aceite acima são cobertos por testes que passam em `npm test`.
