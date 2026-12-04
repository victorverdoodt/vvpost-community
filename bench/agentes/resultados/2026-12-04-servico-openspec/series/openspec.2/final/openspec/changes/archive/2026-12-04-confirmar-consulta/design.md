## Context

`src/agenda.js` concentra as regras (`agendar`, `buscar`, `cancelar`) e `src/app.js` só roteia. O cancelamento é o
modelo mais próximo: ação em subrecurso (`/cancelamento`), `POST`, devolve a consulta.

## Goals / Non-Goals

**Goals:**
- Transição `agendada` → `confirmada` via `POST /consultas/{id}/confirmacao`.
- `409 CONSULTA_NAO_CONFIRMAVEL` para qualquer outro status.

**Non-Goals:**
- Confirmação por prazo, notificação ao paciente ou desfazer a confirmação.
- Mudar a regra de conflito de horário.

## Decisions

- Nova função `confirmar(id)` em `agenda.js`, seguindo `cancelar`: busca com `obter` (404 primeiro), valida o status e
  só então altera. Assim uma consulta rejeitada não é modificada.
- A rota ignora o corpo, pois a confirmação não recebe dados.
- Conflito de horário não muda: já só ignora consultas `cancelada`, então `confirmada` continua ocupando o horário.
- Cancelar não muda: já só rejeita consultas `cancelada`, então uma `confirmada` pode ser cancelada.

## Risks / Trade-offs

- Não há confirmação de consulta no passado; não foi pedido, e a agenda não tem noção de "agora" hoje.
