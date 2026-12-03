# Agenda API

API da agenda de consultas de uma clínica. Node 22, sem dependências externas, dados em memória
(reiniciar o servidor apaga tudo).

- `npm start` — sobe o servidor na porta `PORT` (padrão 3000)
- `npm test` — roda os testes (`node --test`)

Todas as respostas são JSON. Todo erro tem o formato `{ "erro": { "codigo", "mensagem" } }`.

## Endpoints

### `GET /profissionais`
`200` → `{ "profissionais": [{ "id", "nome", "especialidade" }] }`. Profissionais: `p-1` (Dra. Ana Souza,
obstetrícia) e `p-2` (Dr. Bruno Lima, nutrição).

### `POST /consultas`
Corpo: `{ profissionalId, paciente: { nome, telefone }, inicio, duracaoMinutos }`. `paciente.nome` é texto não
vazio; `paciente.telefone` é obrigatório, só dígitos (sem espaços, parênteses ou hífen), com 10 ou 11 dígitos.
O campo antigo `pacienteNome` não é mais aceito (`400 DADOS_INVALIDOS`). `inicio` é ISO 8601 com fuso
(ex.: `2030-01-10T10:00:00-03:00`); `duracaoMinutos` aceita apenas 15, 30 ou 60, e é opcional (padrão 30).

`201` → `{ id, profissionalId, paciente: { nome, telefone }, inicio, duracaoMinutos, status: "agendada" }` (depois o `status` pode virar `confirmada` ou `cancelada`)

Erros:
- `400 DADOS_INVALIDOS` — corpo ou campos inválidos
- `400 DURACAO_INVALIDA` — `duracaoMinutos` diferente de 15, 30 ou 60
- `404 PROFISSIONAL_NAO_ENCONTRADO`
- `422 FORA_DO_EXPEDIENTE` — a clínica atende das 08:00 às 18:00 (horário de Brasília); a consulta
  inteira (`inicio` até `inicio + duracaoMinutos`) precisa caber nesse intervalo, no mesmo dia. Terminar
  exatamente às 18:00 é permitido
- `409 HORARIO_OCUPADO` — sobrepõe outra consulta não cancelada do mesmo profissional (consultas que
  apenas se encostam, fim = início, não conflitam)

### `GET /consultas`
`200` → `{ "consultas": [...] }`. Filtros opcionais:
- `profissionalId`
- `data` (`AAAA-MM-DD`) — dia do início no horário de Brasília (America/Sao_Paulo); formato inválido
  → `400 DADOS_INVALIDOS`

### `GET /consultas/{id}`
`200` → a consulta, ou `404 CONSULTA_NAO_ENCONTRADA`.

### `POST /consultas/{id}/cancelar`
Corpo opcional: `{ motivo }`. `200` → a consulta com `status: "cancelada"` e `motivoCancelamento`
(`null` se não informado).

Erros: `404 CONSULTA_NAO_ENCONTRADA`, `409 CONSULTA_JA_CANCELADA`.

### `POST /consultas/{id}/confirmacao`
Sem corpo. Só uma consulta `agendada` pode ser confirmada. `200` → a consulta com `status: "confirmada"`.

Erros: `404 CONSULTA_NAO_ENCONTRADA`, `409 CONSULTA_NAO_CONFIRMAVEL` (consulta já confirmada ou cancelada).

Uma consulta confirmada continua ocupando o horário do profissional e ainda pode ser cancelada.

### Outras rotas
Rota inexistente → `404 ROTA_INEXISTENTE`.
