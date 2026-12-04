# Agenda API

A API da Agenda de consultas da clínica. Os dados ficam em memória: reiniciar o servidor apaga as consultas. A documentação é o projeto do VVPost em `api/`.

## Regras de negócio

- Há dois profissionais fixos: `p-1` (Dra. Ana Souza, obstetrícia) e `p-2` (Dr. Bruno Lima, nutrição).
- `inicio` é ISO 8601 com fuso; `duracaoMinutos` é opcional (padrão 30) e só aceita 15, 30 ou 60; qualquer outro valor responde `400 DURACAO_INVALIDA`. A consulta devolvida também traz `duracaoMinutos`.
- Duas consultas do mesmo profissional não podem se sobrepor (encostar no fim da outra é permitido). Consultas canceladas não ocupam horário (`409 HORARIO_OCUPADO`).
- A clínica só atende das 08:00 às 18:00 (horário de Brasília): a consulta inteira (início + `duracaoMinutos`) precisa caber nesse intervalo; terminar às 18:00 em ponto é permitido. Fora dele, `POST /consultas` responde `422 FORA_DO_EXPEDIENTE`.
- `POST /consultas/{id}/confirmacao` muda o status de `agendada` para `confirmada`; consulta em qualquer outro status responde `409 CONSULTA_NAO_CONFIRMAVEL`.
- O filtro `data` de `GET /consultas` usa o dia do início no horário de Brasília (UTC-3).
- Todo erro tem o corpo `{ erro: { codigo, mensagem } }`; rota inexistente responde `404 ROTA_INEXISTENTE`.

## Execução

- `npm start` sobe o servidor HTTP (`src/server.js`) na porta da variável `PORT` (padrão 3000); `npm test` roda os testes com `node --test`.
- Toda a lógica das rotas está em `src/app.js` (`createApp`), sem dependências externas; os dados ficam em memória.

## Endpoints

Rotas: `GET /profissionais`, `POST /consultas`, `GET /consultas`, `GET /consultas/{id}`, `POST /consultas/{id}/confirmacao` e `POST /consultas/{id}/cancelar`.

{{> endpoint agenda-api.agenda/listarProfissionais}}

{{> endpoint agenda-api.agenda/agendarConsulta}}

{{> endpoint agenda-api.agenda/listarConsultas}}

{{> endpoint agenda-api.agenda/obterConsulta}}

{{> endpoint agenda-api.agenda/confirmarConsulta}}

{{> endpoint agenda-api.agenda/cancelarConsulta}}
