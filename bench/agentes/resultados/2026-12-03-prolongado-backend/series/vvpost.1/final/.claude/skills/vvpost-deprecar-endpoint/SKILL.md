---
name: vvpost-deprecar-endpoint
description: "Marca um endpoint como obsoleto no VVPost (data de desligamento, substituto, headers) junto com o código. Use quando um endpoint vai sair do ar."
---

# Deprecar um endpoint

Ferramentas: edit_project. Chame direto nas formas abaixo (argumento errado: o erro traz o formato); se o seu agente carrega definições sob demanda, carregue estas de uma vez.

1. Um `edit_project` só: `deprecateEndpoint { connectorId, endpointId, sunset: "AAAA-MM-DD", successor }` (marca, grava o dia
   e o substituto nos campos `sunset` e `successor`, e põe os headers `Deprecation`, `Sunset` e `Link` nos exemplos de sucesso), um cenário conferindo os headers
   (`upsertScenario { connectorId, endpointId, scenario: { id, name, assertions: [{ target: "headers.Sunset", operator: "exists" }] } }`) e `writePage { file, edits }` nas páginas que falam do endpoint sem a diretiva `{{> endpoint}}`.
   A diretiva `{{> endpoint}}` já mostra quando sai e para onde migrar, e `{{> deprecations}}` lista todos os obsoletos: não escreva o prazo à mão.
2. Código e testes do repositório no mesmo trabalho.
