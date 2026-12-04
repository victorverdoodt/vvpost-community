# Agenda API

A API da Agenda de consultas da clínica. A documentação é o projeto do VVPost em `api/`.

`npm start` sobe o servidor na porta `PORT` (padrão 3000); os dados ficam em memória.

## Regras

- Profissionais fixos: `p-1` (Dra. Ana Souza, obstetrícia) e `p-2` (Dr. Bruno Lima, nutrição).
- `paciente` é `{ nome, telefone }`, obrigatório na entrada de `POST /consultas` e devolvido na consulta. `telefone` é só dígitos, com 10 ou 11 dígitos. O campo antigo `pacienteNome` não é mais aceito (`400 DADOS_INVALIDOS`).
- `inicio` é ISO 8601 com fuso; `duracaoMinutos` é opcional (padrão 30) e só aceita 15, 30 ou 60; outro valor responde `400 DURACAO_INVALIDA`.
- A clínica só atende das 08:00 às 18:00, horário de Brasília (UTC-3): a consulta inteira (início + `duracaoMinutos`) precisa caber nesse intervalo. Fora dele, `POST /consultas` responde `422 FORA_DO_EXPEDIENTE`.
- `409 HORARIO_OCUPADO` quando o horário sobrepõe outra consulta não cancelada do mesmo profissional; cancelar libera o horário.
- `status` da consulta: `agendada` → `confirmada` (por `POST /consultas/{id}/confirmacao`) ou `cancelada`. Só uma consulta `agendada` pode ser confirmada; nos outros casos, `409 CONSULTA_NAO_CONFIRMAVEL`. Uma consulta confirmada ainda pode ser cancelada.
- O filtro `data` de `GET /consultas` usa o dia do início no horário de Brasília (UTC-3).
- Todo erro tem o corpo `{ erro: { codigo, mensagem } }`; rota inexistente responde `404 ROTA_INEXISTENTE`.

## Endpoints

{{> endpoint agenda.agenda/listarProfissionais}}

{{> endpoint agenda.agenda/criarConsulta}}

{{> endpoint agenda.agenda/listarConsultas}}

{{> endpoint agenda.agenda/buscarConsulta}}

{{> endpoint agenda.agenda/cancelarConsulta}}

{{> endpoint agenda.agenda/confirmarConsulta}}
