# Proposal

## Why

A clínica precisa de um meio de contato com o paciente, e hoje a consulta guarda só o nome em `pacienteNome`. Agrupar
os dados do paciente em um objeto com `nome` e `telefone` dá um lugar natural para esse contato.

## What Changes

- **BREAKING**: `pacienteNome` deixa de existir na entrada do `POST /consultas` e na consulta devolvida; no lugar entra
  `paciente: { nome, telefone }`.
- `paciente.telefone` é obrigatório, só dígitos, com 10 ou 11 dígitos.
- Enviar o campo antigo `pacienteNome` resulta em `400 DADOS_INVALIDOS`.
- A consulta devolvida por `POST /consultas`, `GET /consultas`, `GET /consultas/{id}` e pelo cancelamento traz `paciente`.

## Capabilities

### New Capabilities

Nenhuma.

### Modified Capabilities
- `consultas`: o formato do paciente no agendamento e na consulta devolvida, e a validação desses dados.

## Impact

- `src/agenda.js` (validação e consulta guardada) e testes em `test/agenda.test.js` e `test/api.test.js`.
- Clientes da API precisam migrar de `pacienteNome` para `paciente`. Consultas em memória não são migradas (dados
  perdidos ao reiniciar).
