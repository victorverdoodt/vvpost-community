# Plano de implementação: Confirmar consulta

**Spec**: `specs/003-confirmar-consulta/spec.md`

## Resumo

Nova rota que muda o `status` de `agendada` para `confirmada`, recusando os demais estados.

## Contexto técnico

**Linguagem/versão**: Node 22 | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: `node --test` | **Restrições**: sem dependências externas

## Estrutura

- `src/app.js`: função `confirmar` e a rota em `rotear`.
- `test/api.test.js`: testes dos cenários de aceite.
- `specs/001-agenda-consultas/`: atualizada com o status `confirmada`.

## Contrato

- `POST /consultas/{id}/confirmacao` → `200` consulta com `status: "confirmada"`; `404 CONSULTA_NAO_ENCONTRADA`; `409 CONSULTA_NAO_CONFIRMAVEL` se o status não é `agendada`.
- Demais rotas inalteradas; o cancelamento aceita também consulta `confirmada`.
