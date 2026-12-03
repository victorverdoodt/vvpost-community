# Agenda API

API da agenda de consultas da clínica. Os dados ficam em memória e são perdidos ao reiniciar (`npm start`, porta `PORT`, padrão 3000).

## Profissionais

{{> endpoint agenda/listarProfissionais}}

## Consultas

{{> endpoint agenda/criarConsulta}}

{{> endpoint agenda/listarConsultas}}

{{> endpoint agenda/obterConsulta}}

{{> endpoint agenda/cancelarConsulta}}

{{> endpoint agenda/confirmarConsulta}}

## Regras

- `inicio` é ISO 8601 com fuso; `duracaoMinutos` é opcional (padrão 30) e só aceita 15, 30 ou 60; outro valor responde `400 DURACAO_INVALIDA`. A consulta devolvida traz `duracaoMinutos`.
- Expediente: a clínica atende das 08:00 às 18:00, horário de Brasília (UTC-3); a consulta inteira (`inicio` + `duracaoMinutos`) precisa caber nesse intervalo, e terminar às 18:00 em ponto é permitido. Fora dele, `422 FORA_DO_EXPEDIENTE`.
- `409 HORARIO_OCUPADO`: o intervalo sobrepõe outra consulta não cancelada do mesmo profissional (consultas encostadas não conflitam). Cancelar libera o horário.
- Filtro `data` (`AAAA-MM-DD`) usa o dia do início no horário de Brasília (UTC-3); `profissionalId` filtra por profissional.
- Cancelar uma consulta já cancelada responde `409 CONSULTA_JA_CANCELADA`.
- Confirmar (`POST /consultas/{id}/confirmacao`) muda o status de `agendada` para `confirmada`; em qualquer outro status responde `409 CONSULTA_NAO_CONFIRMAVEL`.
- Todo erro tem o corpo `{ erro: { codigo, mensagem } }`; rota inexistente responde `404 ROTA_INEXISTENTE`.
