# Agenda API

API da Agenda de consultas de uma clínica. Node 22, sem dependências externas; os dados ficam em memória
(reiniciar o servidor apaga tudo).

- `npm start` sobe o servidor na porta `PORT` (padrão 3000).
- `npm test` roda os testes com `node --test`.

Todas as respostas são JSON. Todo erro tem o corpo `{ "erro": { "codigo", "mensagem" } }`.

## Rotas

### `GET /profissionais`

`200` → `{ "profissionais": [{ "id", "nome", "especialidade" }] }`. Profissionais: `p-1` (Dra. Ana Souza,
obstetrícia) e `p-2` (Dr. Bruno Lima, nutrição).

### `POST /consultas`

Corpo: `{ "profissionalId", "paciente": { "nome", "telefone" }, "inicio", "duracaoMinutos" }`. `paciente.nome` é
texto não vazio; `paciente.telefone` é obrigatório, string só de dígitos, com 10 ou 11 dígitos (ex.:
`11987654321`). O campo antigo `pacienteNome` não é mais aceito (`400 DADOS_INVALIDOS`). `inicio` é ISO 8601 **com fuso**
(ex.: `2026-12-10T10:00:00-03:00`); `duracaoMinutos` é opcional e só aceita 15, 30 ou 60 (padrão 30); outro valor responde `400 DURACAO_INVALIDA`.

`201` → `{ "id", "profissionalId", "paciente": { "nome", "telefone" }, "inicio", "duracaoMinutos", "status": "agendada" }`.

A clínica só atende das 08:00 às 18:00 (horário de Brasília): a consulta inteira precisa caber nesse intervalo
(começar às 08:00 ou depois e terminar às 18:00 ou antes, no mesmo dia).

Erros: `400 DADOS_INVALIDOS`, `400 DURACAO_INVALIDA`, `404 PROFISSIONAL_NAO_ENCONTRADO`, `422 FORA_DO_EXPEDIENTE` (início ou fim fora do
expediente), `409 HORARIO_OCUPADO` (o horário sobrepõe outra
consulta não cancelada do mesmo profissional; consultas canceladas não bloqueiam).

### `GET /consultas`

`200` → `{ "consultas": [...] }`. Filtros opcionais na query: `profissionalId` e `data` (`AAAA-MM-DD`, o dia do
início da consulta no horário de Brasília). `data` mal formada → `400 DADOS_INVALIDOS`.

### `GET /consultas/{id}`

`200` com a consulta, ou `404 CONSULTA_NAO_ENCONTRADA`.

### `POST /consultas/{id}/cancelar`

Corpo opcional: `{ "motivo" }`. `200` → a consulta com `status: "cancelada"` e `motivoCancelamento` (quando
informado).

Erros: `404 CONSULTA_NAO_ENCONTRADA`, `409 CONSULTA_JA_CANCELADA`.

### `POST /consultas/{id}/confirmacao`

Sem corpo. `200` → a consulta com `status: "confirmada"`. Só uma consulta `agendada` pode ser confirmada.

Erros: `404 CONSULTA_NAO_ENCONTRADA`, `409 CONSULTA_NAO_CONFIRMAVEL` (a consulta já está confirmada ou cancelada).
Uma consulta confirmada ainda pode ser cancelada e continua ocupando o horário do profissional.

### Outras rotas

Qualquer rota inexistente responde `404 ROTA_INEXISTENTE`.
