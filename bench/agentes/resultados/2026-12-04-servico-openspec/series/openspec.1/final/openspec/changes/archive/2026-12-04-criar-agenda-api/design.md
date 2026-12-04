# Design

## Context

Repositório novo: só existe o `package.json` (ESM, `"type": "module"`). Node 22, sem dependências externas, dados em memória. O comportamento exigido está em `specs/`.

## Goals / Non-Goals

**Goals:**
- Servidor construído só com `node:http`, testável sem abrir porta fixa.
- Regras de agenda isoladas do HTTP, para testar sobreposição e filtros por data sem rede.

**Non-Goals:**
- Persistência, autenticação, edição/remarcação de consultas, horário de funcionamento da clínica.

## Decisions

- **Camadas em `src/`**: `servidor.js` (HTTP, roteamento e serialização), `agenda.js` (regras e armazenamento em memória), `erros.js` (classe `ErroApi` com status, código e mensagem), `index.js` (entrada do `npm start`). Alternativa: um arquivo só; descartada por dificultar os testes das regras.
- **`criarServidor()` devolve um `http.Server` sem escutar**: os testes sobem na porta 0 e usam `fetch`. O `index.js` lê `PORT` (padrão 3000) e chama `listen`.
- **Roteamento manual** por método + segmentos do caminho. Caminho conhecido com método errado cai em `ROTA_INEXISTENTE` (404), conforme a spec, e não em 405.
- **Erros por exceção**: as regras lançam `ErroApi`; um único ponto no servidor converte para `{ erro: { codigo, mensagem } }`. Qualquer outra exceção vira `500 ERRO_INTERNO` no mesmo formato.
- **Validação de `inicio`**: regex ISO 8601 exigindo hora e fuso (`Z` ou `±hh:mm`), mais checagem de que `Date` o interpreta e de que os componentes não foram normalizados (ex.: 30 de fevereiro é rejeitado). O `inicio` é devolvido como foi enviado.
- **Sobreposição**: intervalos semiabertos `[inicio, inicio + duracaoMin)` em milissegundos; `a.ini < b.fim && b.ini < a.fim`. Só consideram-se consultas `agendada` do mesmo profissional.
- **Filtro `data`**: valida `AAAA-MM-DD` (data real) e compara com o dia do início convertido para UTC-03:00 (Brasília não tem horário de verão desde 2019, então o deslocamento fixo é suficiente).
- **Ids**: `crypto.randomUUID()`.
- **Corpo da requisição**: lido por inteiro; corpo vazio no cancelamento equivale a `{}`; JSON inválido ou que não seja objeto em `POST /consultas` gera `400 DADOS_INVALIDOS`. No cancelamento, JSON malformado também gera `400`.
- **Testes** com `node:test` em `test/`: regras da agenda (unitários) e rotas (integração com servidor real em porta 0).

## Risks / Trade-offs

- [Deslocamento fixo de Brasília quebraria se o horário de verão voltasse] → registrado aqui; trocar por `Intl` com `America/Sao_Paulo` se isso ocorrer.
- [Dados em memória se perdem ao reiniciar] → comportamento pedido; o armazenamento fica atrás do módulo `agenda.js`, o que facilita trocá-lo depois.
- [Sem controle de concorrência explícito] → o Node é single-thread e a checagem de conflito mais a inserção são síncronas, então não há corrida.
