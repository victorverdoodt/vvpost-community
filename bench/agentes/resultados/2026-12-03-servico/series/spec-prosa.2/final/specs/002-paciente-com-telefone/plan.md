# Plano de implementação: Paciente com telefone

**Spec**: `specs/002-paciente-com-telefone/spec.md`

## Resumo

Troca `pacienteNome` por `paciente: { nome, telefone }` na validação e no armazenamento de `criar` em `src/app.js`.

## Contexto técnico

**Linguagem/versão**: Node 22 (ESM) | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: node --test | **Restrições**: sem dependências externas

## Estrutura

- `src/app.js`: validação de `paciente` (regex `^\d{10,11}$` para o telefone), recusa de `pacienteNome`; a consulta guarda só `nome` e `telefone`.
- `test/api.test.js`: cenários de aceite novos e ajuste dos existentes.
- `specs/001-agenda-consultas/spec.md`: atualizada para o novo formato.

## Contrato

- `POST /consultas` `{ profissionalId, paciente: { nome, telefone }, inicio, duracaoMinutos? }` → 201 consulta com `paciente: { nome, telefone }` | 400 `DADOS_INVALIDOS` (inclui `pacienteNome` presente) | 400 `DURACAO_INVALIDA` | 404 | 409.
- Demais rotas inalteradas, exceto que a consulta devolvida traz `paciente`.
