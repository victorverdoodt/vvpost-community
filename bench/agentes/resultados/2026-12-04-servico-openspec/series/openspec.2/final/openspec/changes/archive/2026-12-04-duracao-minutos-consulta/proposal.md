## Why

O campo `duracaoMin` aceita qualquer inteiro positivo, o que permite consultas de 1 minuto ou de 24 horas. A clínica
trabalha com atendimentos de 15, 30 ou 60 minutos, e o nome abreviado do campo não é claro para quem integra a API.

## What Changes

- **BREAKING**: o campo `duracaoMin` passa a se chamar `duracaoMinutos`, na entrada de `POST /consultas` e em toda
  consulta devolvida (`POST /consultas`, `GET /consultas`, `GET /consultas/{id}`, confirmação e cancelamento).
- `duracaoMinutos` só aceita 15, 30 ou 60; o padrão continua sendo 30 quando o campo é omitido.
- Qualquer outro valor informado (outro número, não inteiro, texto, `null`) responde `400` com o novo código
  `DURACAO_INVALIDA`, no lugar de `DADOS_INVALIDOS`.
- Durações como 45, 600 ou 1440 deixam de ser aceitas.

## Capabilities

### New Capabilities

Nenhuma.

### Modified Capabilities

- `consultas`: renomeia o campo de duração, restringe os valores aceitos e define o erro `DURACAO_INVALIDA`; ajusta
  os requisitos de agendamento, validação, conflito de horário e expediente.

## Impact

- Código: `src/agenda.js` (validação, cópia e cálculo de intervalo). `src/app.js` só repassa o corpo, a confirmar na
  implementação.
- Testes: `test/agenda.test.js` e `test/api.test.js`.
- Clientes da API precisam enviar e ler `duracaoMinutos`. O campo antigo `duracaoMin`, se enviado, é ignorado como
  qualquer campo desconhecido (suposição registrada no design).
