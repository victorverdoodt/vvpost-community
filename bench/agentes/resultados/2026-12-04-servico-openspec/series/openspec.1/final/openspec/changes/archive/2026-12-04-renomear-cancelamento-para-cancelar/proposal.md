# Proposal

## Why

O cancelamento é uma ação sobre a consulta, e o caminho `/cancelamento` a nomeia como substantivo. Passamos a usar o verbo, `/cancelar`.

## What Changes

- **BREAKING**: `POST /consultas/{id}/cancelamento` deixa de existir; no lugar entra `POST /consultas/{id}/cancelar`, com o mesmo corpo e as mesmas respostas.
- O caminho antigo passa a responder como qualquer rota desconhecida.
- `POST /consultas/{id}/confirmacao` não muda.

## Capabilities

### New Capabilities

### Modified Capabilities
- `consultas`: o requisito "Cancelar consulta" passa a usar o caminho `/cancelar`.

## Impact

- `src/servidor.js`: nome da ação na rota.
- `test/consultas.test.js`: chamadas ao cancelamento.
- Clientes que chamam `/cancelamento` deixam de funcionar.
