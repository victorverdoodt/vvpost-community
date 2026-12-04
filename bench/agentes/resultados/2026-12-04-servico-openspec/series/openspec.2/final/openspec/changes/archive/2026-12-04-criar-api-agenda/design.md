# Design

## Context

Repositório novo, só com `package.json` (`"type": "module"`). Requisitos: Node 22, sem dependências externas, dados
em memória. Motivação e escopo em proposal.md; comportamento nas specs.

## Goals / Non-Goals

**Goals:**
- Camadas pequenas e testáveis sem subir a rede: regras de negócio separadas do HTTP.

**Non-Goals:**
- Persistência, autenticação, edição/remarcação de consultas e horário de funcionamento da clínica.

## Decisions

- **`node:http` com roteador próprio** (`src/app.js` exporta `criarServidor()`; `src/server.js` lê `PORT`, padrão 3000).
  Alternativa: framework externo, descartada pela restrição de zero dependências.
- **Regras em `src/agenda.js`** (repositório em memória, validação, conflito), lançando um `ErroApi(status, codigo,
  mensagem)` que a camada HTTP converte em `{ erro: { codigo, mensagem } }`. Facilita testes unitários.
- **Conflito por intervalo**: `a.inicio < b.fim && b.inicio < a.fim` em milissegundos, ignorando canceladas; assim
  consultas adjacentes não conflitam.
- **Validação de `inicio`**: regex ISO 8601 exigindo fuso (`Z` ou `±HH:MM`) e depois `Date` válido; `inicio` é
  guardado como enviado.
- **Filtro `data`**: o instante do início é deslocado -3h (Brasília não tem horário de verão desde 2019) e o dia é
  lido em UTC, evitando depender do fuso da máquina. A `data` é validada pelo formato e por ser uma data real.
- **Ids** gerados com `crypto.randomUUID()`.
- **Testes** com `node:test` e `fetch` contra o servidor em porta efêmera (`listen(0)`), mais testes da regra de conflito.
- **Corpo inválido**: JSON malformado ou que não seja objeto vira `400 DADOS_INVALIDOS`; cancelamento sem corpo é válido.
- **Método não suportado em rota existente** responde `404 ROTA_INEXISTENTE`, pois a spec só define esse erro de rota.

## Risks / Trade-offs

- [Concorrência entre verificação e inserção] → Node é monotarefa e o fluxo é síncrono, sem `await` entre os dois.
- [Dados perdidos ao reiniciar] → aceito pelo requisito de dados em memória.
- [Fuso fixo UTC-03:00 no filtro] → correto hoje para Brasília; revisar se o Brasil voltar ao horário de verão.
