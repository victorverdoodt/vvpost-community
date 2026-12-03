# Agenda API

A API da Agenda de consultas da clínica. Os dados ficam em memória (reiniciar o servidor zera tudo). Sobe com `npm start` (porta `PORT`, padrão 3000).

## Profissionais

{{> endpoint agenda/listarProfissionais}}

## Consultas

`paciente` é um objeto `{ nome, telefone }`: `nome` é texto não vazio e `telefone` é obrigatório, só dígitos, com 10 ou 11 dígitos (sem máscara). O campo antigo `pacienteNome` não é mais aceito (`400 DADOS_INVALIDOS`), e a consulta devolvida traz `paciente` no lugar dele. `inicio` é ISO 8601 com fuso; `duracaoMinutos` é opcional (padrão 30) e só aceita 15, 30 ou 60; outro valor responde `400 DURACAO_INVALIDA`. A consulta devolvida traz `duracaoMinutos` (antes `duracaoMin`). O horário é ocupado quando sobrepõe outra consulta não cancelada do mesmo profissional (consultas encostadas não conflitam). Consulta cancelada libera o horário. A clínica só atende das 08:00 às 18:00 (horário de Brasília, UTC-3): a consulta inteira (`inicio` + `duracaoMinutos`) precisa caber nesse intervalo; terminar às 18:00 em ponto é válido. Fora dele, `422 FORA_DO_EXPEDIENTE`.

{{> endpoint agenda/criarConsulta}}

{{> endpoint agenda/listarConsultas}}

Filtros opcionais: `profissionalId` e `data` (`AAAA-MM-DD`, o dia do início no horário de Brasília, UTC-3).

{{> endpoint agenda/obterConsulta}}

{{> endpoint agenda/cancelarConsulta}}

Só uma consulta `agendada` pode ser confirmada; consulta `confirmada` ou `cancelada` devolve `409 CONSULTA_NAO_CONFIRMAVEL`. Depois de confirmada, a consulta ainda pode ser cancelada e continua ocupando o horário.

{{> endpoint agenda/confirmarConsulta}}

## Erros

Todo erro tem o corpo `{ erro: { codigo, mensagem } }`.

| Status | Código | Quando |
|---|---|---|
| 400 | `DADOS_INVALIDOS` | corpo ou filtro inválido |
| 404 | `PROFISSIONAL_NAO_ENCONTRADO` | `profissionalId` desconhecido |
| 404 | `CONSULTA_NAO_ENCONTRADA` | id desconhecido |
| 404 | `ROTA_INEXISTENTE` | rota que não existe |
| 422 | `FORA_DO_EXPEDIENTE` | consulta que não cabe inteira entre 08:00 e 18:00 (Brasília) |
| 409 | `HORARIO_OCUPADO` | sobreposição com outra consulta |
| 409 | `CONSULTA_JA_CANCELADA` | cancelar de novo |
| 409 | `CONSULTA_NAO_CONFIRMAVEL` | confirmar consulta que não está `agendada` |
