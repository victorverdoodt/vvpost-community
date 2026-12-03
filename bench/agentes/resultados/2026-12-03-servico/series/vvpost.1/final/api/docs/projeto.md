# Agenda API

A API da Agenda de consultas da clínica. Node 22 sem dependências, dados em memória: `npm start` sobe o servidor (porta `PORT`, padrão 3000) e `npm test` roda os testes.

## Regras

- Profissionais fixos: `p-1` (Dra. Ana Souza, obstetrícia) e `p-2` (Dr. Bruno Lima, nutrição).
- `paciente` é `{ nome, telefone }` na entrada do `POST /consultas` e na consulta devolvida; `telefone` é obrigatório, só dígitos (10 ou 11). O antigo `pacienteNome` não é aceito (`400 DADOS_INVALIDOS`).
- `inicio` em ISO 8601 com fuso; `duracaoMinutos` opcional, só aceita 15, 30 ou 60 (padrão 30), na entrada e na consulta devolvida; outro valor responde `400 DURACAO_INVALIDA`. O antigo `duracaoMin` foi renomeado.
- Expediente: a clínica só atende das 08:00 às 18:00 (Brasília); a consulta inteira (`inicio` + `duracaoMinutos`) precisa caber nesse intervalo, senão `422 FORA_DO_EXPEDIENTE`.
- Horário que sobrepõe outra consulta não cancelada do mesmo profissional: `409 HORARIO_OCUPADO`.
- O filtro `data` (`AAAA-MM-DD`) usa o dia do início no horário de Brasília.
- `POST /consultas/{id}/confirmacao` muda o status para `confirmada`; só uma consulta `agendada` pode ser confirmada, nos outros casos `409 CONSULTA_NAO_CONFIRMAVEL`.
- Todo erro tem o corpo `{ erro: { codigo, mensagem } }`; rota inexistente: `404 ROTA_INEXISTENTE`.

## Endpoints

{{> endpoint agenda/listar-profissionais}}

{{> endpoint agenda/criar-consulta}}

{{> endpoint agenda/listar-consultas}}

{{> endpoint agenda/buscar-consulta}}

{{> endpoint agenda/confirmar-consulta}}

{{> endpoint agenda/cancelar-consulta}}
