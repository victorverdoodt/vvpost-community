# Especificação: Agenda de consultas

**Pasta**: `specs/001-agenda-consultas` | **Criada em**: 2026-12-04 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Consultar os profissionais (Prioridade: P1)

A recepção vê quem atende na clínica para escolher com quem marcar.

**Por que esta prioridade**: sem o `id` do profissional não há como agendar.

**Teste independente**: `GET /profissionais`.

**Cenários de aceite**:

1. **Dado** a clínica com dois profissionais, **quando** pedir `GET /profissionais`, **então** recebe `200` e
   `{ profissionais }` com `p-1` (Dra. Ana Souza, obstetrícia) e `p-2` (Dr. Bruno Lima, nutrição).

### História 2: Agendar uma consulta (Prioridade: P1)

A recepção marca uma consulta para um paciente com um profissional, em data, hora e duração.

**Por que esta prioridade**: é a função central da agenda.

**Teste independente**: `POST /consultas` com e sem conflito de horário.

**Cenários de aceite**:

1. **Dado** um profissional existente, **quando** enviar `profissionalId`, `paciente` (nome e telefone) e `inicio` válidos,
   **então** recebe `201` com a consulta, `status: "agendada"` e `duracaoMinutos` 30.
2. **Dado** `duracaoMinutos` informada (15, 30 ou 60), **quando** agendar, **então** a consulta usa essa duração
   (ver `specs/006-duracao-minutos`).
3. **Dado** uma consulta agendada das 10:00 às 10:30, **quando** agendar outra do mesmo profissional que
   sobreponha esse intervalo, **então** recebe `409 HORARIO_OCUPADO`.
4. **Dado** a mesma consulta das 10:00 às 10:30, **quando** agendar outra às 10:30 do mesmo profissional, ou
   às 10:00 de outro profissional, **então** recebe `201`.
5. **Dado** uma consulta cancelada, **quando** agendar no mesmo horário, **então** recebe `201`.
6. **Dado** `profissionalId` inexistente, **então** recebe `404 PROFISSIONAL_NAO_ENCONTRADO`.
7. **Dado** dados inválidos, **então** recebe `400 DADOS_INVALIDOS`.
8. **Dado** uma consulta que não cabe entre 08:00 e 18:00 (Brasília), **então** recebe `422
   FORA_DO_EXPEDIENTE` (ver `specs/004-expediente-da-clinica`); os horários dos cenários acima estão dentro do
   expediente.

### História 3: Listar e consultar consultas (Prioridade: P2)

A recepção vê a agenda, por profissional e por dia, e abre uma consulta específica.

**Por que esta prioridade**: dá visibilidade ao que foi agendado.

**Teste independente**: `GET /consultas` com filtros e `GET /consultas/{id}`.

**Cenários de aceite**:

1. **Dado** consultas agendadas, **quando** pedir `GET /consultas`, **então** recebe `{ consultas }`, em ordem
   de início.
2. **Dado** o filtro `profissionalId`, **então** só vêm as consultas desse profissional.
3. **Dado** o filtro `data=AAAA-MM-DD`, **então** só vêm as consultas cujo início cai nesse dia no horário de
   Brasília (UTC-03:00).
4. **Dado** `data` fora do formato ou que não é um dia do calendário, **então** recebe `400 DADOS_INVALIDOS`.
5. **Dado** um `id` existente, **quando** pedir `GET /consultas/{id}`, **então** recebe a consulta; se não
   existir, `404 CONSULTA_NAO_ENCONTRADA`.

### História 4: Cancelar uma consulta (Prioridade: P2)

A recepção cancela uma consulta, com motivo opcional, e o horário volta a ficar livre.

**Por que esta prioridade**: pacientes desmarcam.

**Teste independente**: `POST /consultas/{id}/cancelar`.

**Cenários de aceite**:

1. **Dado** uma consulta agendada (ou confirmada), **quando** cancelar com `{ motivo }`, **então** recebe `200` com
   `status: "cancelada"` e `motivoCancelamento` igual ao motivo.
2. **Dado** o cancelamento sem motivo (ou sem corpo), **então** `motivoCancelamento` é `null`.
3. **Dado** uma consulta já cancelada, **então** recebe `409 CONSULTA_JA_CANCELADA`.
4. **Dado** um `id` inexistente, **então** recebe `404 CONSULTA_NAO_ENCONTRADA`.
5. **Dado** `motivo` que não é texto, **então** recebe `400 DADOS_INVALIDOS`.

### Casos de borda

- `inicio` sem fuso (`2026-12-10T10:00:00`), data inexistente (30 de fevereiro) ou texto qualquer: `400`.
- `duracaoMinutos` diferente de 15, 30 e 60: `400 DURACAO_INVALIDA` (ver `specs/006-duracao-minutos`).
- `paciente` inválido (ver `specs/002-paciente-com-telefone`), ou corpo que não é um objeto JSON: `400`.
- Horários comparados como instantes: `10:00-03:00` e `13:00Z` são o mesmo horário.
- Rota inexistente, ou método não suportado numa rota: `404 ROTA_INEXISTENTE`.

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: O sistema DEVE listar os profissionais `p-1` e `p-2` em `GET /profissionais`.
- **FR-002**: O sistema DEVE agendar consultas em `POST /consultas` e responder `201` com a consulta.
- **FR-003**: O sistema DEVE usar 30 minutos quando `duracaoMinutos` não for informada.
- **FR-004**: O sistema DEVE responder `400 DADOS_INVALIDOS` a dados inválidos e `404
  PROFISSIONAL_NAO_ENCONTRADO` a profissional inexistente (nesta ordem de verificação); depois vêm o expediente
  (`422`, spec 004) e o conflito de horário (`409`).
- **FR-005**: O sistema DEVE responder `409 HORARIO_OCUPADO` quando o intervalo sobrepõe o de outra consulta
  não cancelada do mesmo profissional; intervalos que apenas se tocam não se sobrepõem.
- **FR-006**: O sistema DEVE listar as consultas em `GET /consultas`, em ordem de início, com os filtros
  opcionais `profissionalId` e `data`, este último pelo dia do início no horário de Brasília.
- **FR-007**: O sistema DEVE devolver uma consulta em `GET /consultas/{id}` ou `404 CONSULTA_NAO_ENCONTRADA`.
- **FR-008**: O sistema DEVE cancelar em `POST /consultas/{id}/cancelar`, guardando `motivoCancelamento`
  (`null` sem motivo), e responder `409 CONSULTA_JA_CANCELADA` a um novo cancelamento.
- **FR-009**: Todo erro DEVE ter o corpo `{ erro: { codigo, mensagem } }`; rota inexistente responde `404
  ROTA_INEXISTENTE`; falha inesperada responde `500 ERRO_INTERNO`.
- **FR-010**: Os dados DEVEM ficar em memória.

### Entidades principais

- **Profissional**: `id`, `nome`, `especialidade`.
- **Consulta**: `id`, `profissionalId`, `paciente` (`nome`, `telefone`), `inicio` (como recebido), `duracaoMinutos`, `status`
  (`agendada`, `confirmada` ou `cancelada`; ver `specs/003-confirmar-consulta`) e, se cancelada, `motivoCancelamento`.

## Critérios de sucesso *(obrigatório)*

- **SC-001**: Todos os cenários de aceite acima têm teste automatizado passando em `npm test`.
