# Plano de implementação: Paciente com telefone

**Spec**: `specs/002-paciente-com-telefone/spec.md`

## Resumo

Troca `pacienteNome` pelo objeto `paciente` na validação de `POST /consultas`; a consulta guarda e devolve o objeto.

## Contexto técnico

**Linguagem/versão**: Node 22 | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: `node --test` | **Restrições**: sem dependências externas

## Estrutura

- `src/app.js`: `validarNovaConsulta` valida `paciente` e rejeita `pacienteNome`.
- `test/api.test.js`: cenários novos e fixture atualizada.

## Contrato

`POST /consultas`: `{ profissionalId, paciente: { nome, telefone }, inicio, duracaoMinutos? }` → `201 { id, profissionalId, paciente: { nome, telefone }, inicio, duracaoMinutos, status }`. `telefone` é string `^\d{10,11}$`. Erros de validação: `400 DADOS_INVALIDOS` (duração inválida: `400 DURACAO_INVALIDA`, spec 006). Altera o FR-002 da spec 001.
