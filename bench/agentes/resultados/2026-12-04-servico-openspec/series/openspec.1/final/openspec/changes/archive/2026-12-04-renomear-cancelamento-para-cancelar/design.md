## Context

`src/servidor.js` mapeia `POST /consultas/{id}/<ação>` para as operações de `agenda.js`. O cancelamento usa a ação `cancelamento`.

## Goals / Non-Goals

**Goals:**
- Trocar o caminho do cancelamento para `/cancelar`, sem mudar corpo, respostas nem regras.

**Non-Goals:**
- Renomear `/confirmacao`.
- Manter o caminho antigo como alias.

## Decisions

- **Só o nome da ação muda** na rota de `servidor.js`; `agenda.cancelar` fica intacta.
- **Sem alias:** o caminho antigo cai no tratamento de rota desconhecida, sem código específico.
