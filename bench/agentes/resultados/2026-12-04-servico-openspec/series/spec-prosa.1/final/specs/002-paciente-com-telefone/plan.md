# Plano de implementação: Paciente com telefone

**Spec**: `specs/002-paciente-com-telefone/spec.md`

## Resumo

Troca `pacienteNome` por `paciente: { nome, telefone }` na validação e na consulta guardada em `src/agenda.js`.
O HTTP não muda.

## Contexto técnico

**Linguagem/versão**: Node 22 (ESM) | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: `node --test` | **Restrições**: sem dependências externas

## Estrutura

- `src/agenda.js`: valida `paciente` (e rejeita `pacienteNome`) e guarda `paciente` na consulta.
- `test/agenda.test.js`: testes de aceite via HTTP.
- `specs/001-agenda-consultas/`: atualizada para citar `paciente` no lugar de `pacienteNome`.

## Contrato

- `POST /consultas` `{ profissionalId, paciente: { nome, telefone }, inicio, duracaoMinutos? }` → `201` consulta
  com `paciente: { nome, telefone }` | `400 DADOS_INVALIDOS` | `404 PROFISSIONAL_NAO_ENCONTRADO` | `409
  HORARIO_OCUPADO`.
- `telefone`: texto que casa com `^\d{10,11}$`. `pacienteNome` no corpo: `400 DADOS_INVALIDOS`.
- Demais rotas: sem mudança, devolvendo a consulta no novo formato.
