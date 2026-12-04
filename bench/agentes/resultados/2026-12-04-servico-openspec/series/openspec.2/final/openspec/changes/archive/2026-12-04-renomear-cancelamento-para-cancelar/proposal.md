## Why

O caminho `POST /consultas/{id}/cancelamento` usa um substantivo, enquanto a ação é um comando. Passamos a expô-lo como
`POST /consultas/{id}/cancelar`.

## What Changes

- **BREAKING**: `POST /consultas/{id}/cancelamento` deixa de existir e passa a responder `404 ROTA_INEXISTENTE`.
- `POST /consultas/{id}/cancelar` passa a cancelar a consulta, com o mesmo corpo (`{ motivo }` opcional) e as mesmas respostas.

## Capabilities

### New Capabilities

Nenhuma.

### Modified Capabilities

- `consultas`: o requisito "Cancelar consulta" muda de caminho.

## Impact

- `src/app.js`: roteamento.
- `test/api.test.js`: chamadas e rota inexistente.
- Clientes que usam o caminho antigo precisam migrar.
