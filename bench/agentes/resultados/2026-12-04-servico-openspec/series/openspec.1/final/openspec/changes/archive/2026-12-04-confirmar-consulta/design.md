## Context

`src/agenda.js` guarda as consultas em memória e expõe operações (`agendar`, `obter`, `cancelar`); `src/servidor.js` mapeia rotas para elas. O `cancelar` é o modelo mais próximo: busca a consulta (404 se não existe), valida o estado (409) e muda o `status`.

## Goals / Non-Goals

**Goals:**
- Confirmar uma consulta `agendada`, com 409 `CONSULTA_NAO_CONFIRMAVEL` nos demais estados.

**Non-Goals:**
- Desfazer a confirmação, ou impedir o cancelamento de consulta confirmada.
- Mudar o filtro de conflito de horário.

## Decisions

- **Nova operação `confirmar(id)` em `agenda.js`**, no estilo de `cancelar`: `buscar(id)`; se `status !== 'agendada'`, lança `ErroApi(409, 'CONSULTA_NAO_CONFIRMAVEL', ...)`; senão grava `status = 'confirmada'` e devolve a consulta. Só `agendada` é aceita (lista de permitidos), de modo que estados futuros não sejam confirmáveis por engano.
- **Rota `POST /consultas/{id}/confirmacao`** em `servidor.js`, ao lado do cancelamento, respondendo 200. O corpo não é lido nem validado, pois a operação não tem parâmetros.
- **Conflito de horário inalterado:** o filtro atual (`status !== 'cancelada'`) já faz a consulta confirmada ocupar o horário.
- **Cancelar consulta confirmada** continua permitido: `cancelar` só recusa quando já está cancelada.
- **Ordem das validações:** 404 antes de 409.

## Risks / Trade-offs

- Confirmar uma consulta já confirmada devolve 409, não 200 idempotente. Segue a regra pedida e o precedente de `CONSULTA_JA_CANCELADA`.
