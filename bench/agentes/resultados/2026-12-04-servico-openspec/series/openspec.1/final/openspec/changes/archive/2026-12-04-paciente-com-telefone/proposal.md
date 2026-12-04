# Proposal

## Why

A clínica precisa contatar o paciente de uma consulta, e hoje a consulta guarda apenas o nome (`pacienteNome`). Passamos a registrar também o telefone, agrupando os dados do paciente em um objeto.

## What Changes

- **BREAKING**: `pacienteNome` deixa de existir em `POST /consultas` e na consulta devolvida; no lugar entra `paciente: { nome, telefone }`.
- `paciente.telefone` é obrigatório e deve conter só dígitos, com 10 ou 11 dígitos.
- Enviar o campo antigo `pacienteNome` resulta em `400 DADOS_INVALIDOS`.
- A consulta devolvida por `POST /consultas`, `GET /consultas`, `GET /consultas/{id}` e pelo cancelamento traz `paciente` no lugar de `pacienteNome`.

## Capabilities

### New Capabilities

### Modified Capabilities
- `consultas`: os requisitos "Agendar consulta" e "Validação dos dados de agendamento" passam a usar `paciente: { nome, telefone }`.

## Impact

- `src/agenda.js`: validação e montagem da consulta.
- Testes em `test/` (`ajuda.js`, `consultas.test.js`): corpo válido e casos de validação.
- Clientes existentes que enviam `pacienteNome` passam a receber 400.
- Consultas ficam só em memória, então não há migração de dados.
