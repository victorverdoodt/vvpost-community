# Plano de implementação: `duracaoMinutos` restrita a 15, 30 ou 60

**Spec**: `specs/006-duracao-minutos/spec.md`

## Resumo

Renomeia o campo e valida contra a lista fixa em `src/app.js`.

## Contexto técnico

**Linguagem/versão**: Node 22 | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: `node --test` | **Restrições**: sem dependências externas

## Estrutura

- `src/app.js`: `DURACOES = [15, 30, 60]`, erro `DURACAO_INVALIDA`, campo `duracaoMinutos` na validação, na sobreposição e no expediente.
- `test/api.test.js`: testes atualizados e novo teste de `duracaoMinutos`.
- `specs/001-agenda-consultas`, `specs/002-paciente-com-telefone`, `specs/004-expediente-da-clinica`: nome do campo e regra atualizados.

## Contrato

`POST /consultas`: `{ profissionalId, paciente, inicio, duracaoMinutos? }` → `201 { id, profissionalId, paciente, inicio, duracaoMinutos, status }`. `duracaoMinutos` ∈ {15, 30, 60}, padrão 30; outro valor: `400 DURACAO_INVALIDA`. `duracaoMin` na entrada: `400 DADOS_INVALIDOS`. Altera o FR-002 da spec 001.
