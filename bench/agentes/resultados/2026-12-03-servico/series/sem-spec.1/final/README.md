# Agenda API

API da agenda de consultas de uma clínica. Node 22, sem dependências externas; os dados ficam em memória
(reiniciar o servidor apaga as consultas).

```sh
npm start   # sobe o servidor HTTP na porta PORT (padrão 3000)
npm test    # roda os testes com node --test
```

Corpos de requisição e resposta são JSON.

## Erros

Todo erro tem o corpo `{ "erro": { "codigo": "...", "mensagem": "..." } }`. Rotas inexistentes (ou com método
não suportado) respondem `404 ROTA_INEXISTENTE`.

## Endpoints

### `GET /profissionais`

`200` → `{ "profissionais": [{ "id", "nome", "especialidade" }] }`. A clínica tem `p-1` (Dra. Ana Souza,
obstetrícia) e `p-2` (Dr. Bruno Lima, nutrição).

### `POST /consultas`

Corpo: `{ "profissionalId", "paciente": { "nome", "telefone" }, "inicio", "duracaoMinutos" }`

- `paciente.nome`: texto não vazio.
- `paciente.telefone`: obrigatório, texto só com dígitos, 10 ou 11 dígitos (ex.: `11987654321`).
- `pacienteNome` (campo antigo) não é mais aceito: `400 DADOS_INVALIDOS`.

- `inicio`: ISO 8601 **com fuso** (ex.: `2030-01-10T10:00:00-03:00` ou `...Z`); sem fuso é rejeitado.
- `duracaoMinutos`: opcional, só aceita 15, 30 ou 60; padrão 30. Outro valor (ou outro tipo) → `400 DURACAO_INVALIDA`.
- Expediente: a clínica só atende das 08:00 às 18:00, horário de Brasília (UTC-3). A consulta inteira
  (`[inicio, inicio + duracaoMinutos)`) precisa caber nesse intervalo, no mesmo dia; terminar exatamente às 18:00
  é permitido.

`201` → `{ id, profissionalId, paciente: { nome, telefone }, inicio, duracaoMinutos, status: "agendada" }`

O `status` de uma consulta é `agendada`, `confirmada` ou `cancelada`.

Erros:

- `400 DADOS_INVALIDOS`: corpo ou campos inválidos.
- `400 DURACAO_INVALIDA`: `duracaoMinutos` diferente de 15, 30 ou 60.
- `404 PROFISSIONAL_NAO_ENCONTRADO`
- `422 FORA_DO_EXPEDIENTE`: a consulta começa antes das 08:00, termina depois das 18:00 (Brasília) ou
  atravessa a meia-noite.
- `409 HORARIO_OCUPADO`: o intervalo `[inicio, inicio + duracaoMinutos)` sobrepõe o de outra consulta não
  cancelada do mesmo profissional (consultas encostadas, uma terminando quando a outra começa, não conflitam).

### `GET /consultas`

`200` → `{ "consultas": [...] }`. Filtros opcionais na query string:

- `profissionalId`
- `data` (`AAAA-MM-DD`): dia do início da consulta no horário de Brasília (UTC-3). Formato ou data inválida
  → `400 DADOS_INVALIDOS`.

### `GET /consultas/{id}`

`200` → a consulta, ou `404 CONSULTA_NAO_ENCONTRADA`.

### `POST /consultas/{id}/cancelar`

Corpo opcional: `{ "motivo": "texto" }`. `200` → a consulta com `status: "cancelada"` e, se informado,
`motivoCancelamento`.

Erros: `404 CONSULTA_NAO_ENCONTRADA`, `409 CONSULTA_JA_CANCELADA`, `400 DADOS_INVALIDOS` (`motivo` não é texto).

### `POST /consultas/{id}/confirmacao`

Sem corpo. Muda o status da consulta de `agendada` para `confirmada`. `200` → a consulta com
`status: "confirmada"`. Uma consulta confirmada ainda pode ser cancelada.

Erros: `404 CONSULTA_NAO_ENCONTRADA`, `409 CONSULTA_NAO_CONFIRMAVEL` (a consulta não está `agendada`: já
confirmada ou cancelada).
