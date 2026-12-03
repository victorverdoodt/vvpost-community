# Plano de implementação: Paciente com telefone

**Spec**: `specs/002-paciente-telefone/spec.md`

## Resumo

Troca `pacienteNome` por `paciente: { nome, telefone }` na validação e na consulta guardada.

## Contexto técnico

**Linguagem/versão**: Node 22 (ESM) | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: `node --test` | **Restrições**: sem dependências externas

## Estrutura

- `src/app.js`: validação de `paciente` em `criarConsulta` (telefone por `/^\d{10,11}$/`).
- `test/api.test.js`: entradas válidas e inválidas.
- `specs/001-agenda-consultas/spec.md`: FR-002 atualizado.

## Contrato

- `POST /consultas` recebe `{ profissionalId, paciente: { nome, telefone }, inicio, duracaoMinutos? }` → `201` consulta com `paciente: { nome, telefone }` | `400 DADOS_INVALIDOS` (inclui `pacienteNome`).
- `GET /consultas`, `GET /consultas/{id}` e cancelamento devolvem `paciente` no lugar de `pacienteNome`.
