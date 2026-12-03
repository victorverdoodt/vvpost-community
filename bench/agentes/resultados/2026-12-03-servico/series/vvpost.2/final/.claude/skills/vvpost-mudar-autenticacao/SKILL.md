---
name: vvpost-mudar-autenticacao
description: "Troca a autenticação de uma API no VVPost (chave por Bearer, header novo) junto com o código. Use quando a auth de uma API muda."
---

# Mudar a autenticação

Ferramentas: edit_project. Chame direto nas formas abaixo (argumento errado: o erro traz o formato); se o seu agente carrega definições sob demanda, carregue estas de uma vez.

1. Um `edit_project` só: `patchConnector { id, set: { config: { auth } } }` com a auth nova (credencial por `{{VARIAVEL}}`), `renameVariable { from, to }` ou
   `setVariable` da credencial (só o nome; o valor fica no cofre), um `upsertExample { connectorId, endpointId, example: { id, name, status: 401, body } }` com o erro de quem
   chega sem credencial em **cada** endpoint que exige auth, e `writePage { file, edits }` nas páginas que citam a auth antiga.
2. Código e testes do repositório no mesmo trabalho.
