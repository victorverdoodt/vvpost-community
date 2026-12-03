# Agenda API

API da agenda de consultas de uma clínica. Node 22, sem dependências externas, dados em memória
(reiniciar o servidor apaga tudo).

- `npm start` sobe o servidor na porta `PORT` (padrão 3000).
- `npm test` roda os testes (`node --test`).

## Erros

Todo erro tem o corpo `{ "erro": { "codigo", "mensagem" } }`. Rota inexistente: `404 ROTA_INEXISTENTE`.

## Endpoints

### `GET /profissionais`
`200` → `{ "profissionais": [{ "id", "nome", "especialidade" }] }`. Profissionais: `p-1` (Dra. Ana Souza,
obstetrícia) e `p-2` (Dr. Bruno Lima, nutrição).

### `POST /consultas`
Corpo: `{ profissionalId, paciente: { nome, telefone }, inicio, duracaoMinutos }`. `paciente.nome` é texto não
vazio; `paciente.telefone` é obrigatório, string só com dígitos, com 10 ou 11 dígitos (ex.: `11987654321`).
O campo antigo `pacienteNome` não é mais aceito (`400 DADOS_INVALIDOS`). `inicio` é ISO 8601 **com fuso**
(ex.: `2030-01-10T10:00:00-03:00`); `duracaoMinutos` é opcional, padrão 30, e só aceita 15, 30 ou 60 (outro valor → `400 DURACAO_INVALIDA`).
O campo antigo `duracaoMin` não é mais aceito (`400 DADOS_INVALIDOS`).

`201` → `{ id, profissionalId, paciente: { nome, telefone }, inicio, duracaoMinutos, status: "agendada" }`.

A clínica só atende das 08:00 às 18:00, horário de Brasília: a consulta inteira (`inicio` até
`inicio + duracaoMinutos`) precisa caber nesse intervalo, no mesmo dia. Começar às 08:00 ou terminar às 18:00
em ponto é aceito.

Erros: `400 DADOS_INVALIDOS`, `400 DURACAO_INVALIDA`, `404 PROFISSIONAL_NAO_ENCONTRADO`, `422 FORA_DO_EXPEDIENTE` (consulta fora do
expediente; verificado após a validação e antes do conflito de horário), `409 HORARIO_OCUPADO` (sobreposição com
outra consulta não cancelada do mesmo profissional; consultas encostadas, sem sobrepor, são aceitas).

### `GET /consultas`
`200` → `{ "consultas": [...] }`. Filtros opcionais na query: `profissionalId` e `data` (`AAAA-MM-DD`, o dia
do início no horário de Brasília; formato inválido → `400 DADOS_INVALIDOS`).

### `GET /consultas/{id}`
`200` → a consulta, ou `404 CONSULTA_NAO_ENCONTRADA`.

### `POST /consultas/{id}/cancelar`
Corpo opcional: `{ motivo }` (texto). `200` → a consulta com `status: "cancelada"` e, se informado,
`motivoCancelamento`. Erros: `404 CONSULTA_NAO_ENCONTRADA`, `409 CONSULTA_JA_CANCELADA`. Uma consulta `confirmada` também pode ser cancelada.

### `POST /consultas/{id}/confirmacao`
Sem corpo. Só uma consulta `agendada` pode ser confirmada. `200` → a consulta com `status: "confirmada"`.
Erros: `404 CONSULTA_NAO_ENCONTRADA`, `409 CONSULTA_NAO_CONFIRMAVEL` (status atual diferente de `agendada`:
já confirmada ou cancelada). Uma consulta confirmada continua ocupando o horário do profissional.
