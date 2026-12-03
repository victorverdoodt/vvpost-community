---
name: vvpost-testar-com-massa
description: "Testa um endpoint do VVPost com uma massa de dados (lista de CEPs, CPFs, payloads) numa chamada só e relata o que diverge. Use quando houver muitos casos do mesmo endpoint."
---

# Testar com uma massa de dados

Ferramentas: execute_dry_run, generate_data, edit_project. Chame direto nas formas abaixo (argumento errado: o erro traz o formato); se o seu agente carrega definições sob demanda, carregue estas de uma vez.

1. Nunca um cenário ou uma chamada por linha. **Uma** `execute_dry_run { connectorId, environmentIds, request: { endpointId, overrides }, data }`:
   `data` é a lista de linhas ou o caminho de um CSV/JSON do projeto, e cada coluna entra em `{{coluna}}` nos overrides e nas asserções.
2. A expectativa por linha vem da regra ou de uma coluna (`esperado`), nunca do que a API respondeu.
3. `where` com `select` traz só as linhas que divergem; o resumo agrupa as falhas.
4. Para guardar como teste: **um** cenário com `data` (a lista ou o CSV), `{{coluna}}` nos overrides e `expected: "{{esperado}}"`,
   em vez de um cenário por caso. O `execute_dry_run` dele devolve em `tables` a contagem e só as linhas que divergem.
5. Sem massa pronta: `generate_data { connectorId, endpointId, field, expect: { valid, invalid }, file }` gera as bordas pelo schema.
