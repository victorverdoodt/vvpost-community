# Agenda API

API da Agenda de consultas de uma clínica. Node 22, sem dependências externas; os dados ficam em memória
(reiniciar o servidor apaga as consultas).

```
npm start   # sobe o servidor na porta PORT (padrão 3000)
npm test    # roda os testes com node --test
```

Todas as respostas são JSON. Todo erro tem o corpo `{ erro: { codigo, mensagem } }`.

## Endpoints

### `GET /profissionais`

`200` → `{ profissionais: [{ id, nome, especialidade }] }`. Profissionais: `p-1` (Dra. Ana Souza,
obstetrícia) e `p-2` (Dr. Bruno Lima, nutrição).

### `POST /consultas`

Corpo: `{ profissionalId, paciente: { nome, telefone }, inicio, duracaoMinutos }`. `paciente.nome` é texto não vazio;
`paciente.telefone` é obrigatório, string só com dígitos (10 ou 11, com DDD). O antigo `pacienteNome` não é mais
aceito (`400 DADOS_INVALIDOS`). `inicio` é ISO 8601 com fuso (ex.:
`2030-01-10T10:00:00-03:00`); `duracaoMinutos` é opcional e só aceita 15, 30 ou 60 (padrão 30).

`201` → `{ id, profissionalId, paciente: { nome, telefone }, inicio, duracaoMinutos, status: "agendada" }`

Erros:

- `400 DADOS_INVALIDOS`: corpo ou campos inválidos;
- `400 DURACAO_INVALIDA`: `duracaoMinutos` diferente de 15, 30 ou 60;
- `404 PROFISSIONAL_NAO_ENCONTRADO`;
- `422 FORA_DO_EXPEDIENTE`: a clínica atende das 08:00 às 18:00, horário de Brasília (UTC-3); a consulta inteira
  (de `inicio` até `inicio + duracaoMinutos`) precisa caber nesse intervalo, no mesmo dia (terminar às 18:00 em
  ponto é permitido);
- `409 HORARIO_OCUPADO`: o intervalo sobrepõe outra consulta não cancelada do mesmo profissional
  (consultas encostadas, uma terminando quando a outra começa, não conflitam).

### `GET /consultas`

`200` → `{ consultas: [...] }`. Filtros opcionais na query:

- `profissionalId`: consultas do profissional;
- `data` (`AAAA-MM-DD`): consultas cujo início cai nesse dia no horário de Brasília (UTC-3). Formato
  inválido responde `400 DADOS_INVALIDOS`.

### `GET /consultas/{id}`

`200` → a consulta, ou `404 CONSULTA_NAO_ENCONTRADA`.

### `POST /consultas/{id}/cancelar`

Corpo opcional: `{ motivo }` (texto). `200` → a consulta com `status: "cancelada"` e `motivoCancelamento`
(quando informado).

Erros: `404 CONSULTA_NAO_ENCONTRADA`, `409 CONSULTA_JA_CANCELADA`, `400 DADOS_INVALIDOS`.

### `POST /consultas/{id}/confirmacao`

Sem corpo. Muda o status da consulta de `agendada` para `confirmada`. `200` → a consulta com
`status: "confirmada"`.

Erros: `404 CONSULTA_NAO_ENCONTRADA`; `409 CONSULTA_NAO_CONFIRMAVEL` se a consulta não está `agendada`
(já confirmada ou cancelada).

Uma consulta confirmada ainda pode ser cancelada e continua ocupando o horário do profissional.

### Outros erros

- `404 ROTA_INEXISTENTE`: rota que não existe;
- `405 METODO_NAO_PERMITIDO`: rota existente com outro método;
- `500 ERRO_INTERNO`.
