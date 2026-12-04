# Plano de implementação: Paciente com telefone

**Spec**: `specs/002-paciente-com-telefone/spec.md`

## Resumo

Troca `pacienteNome` por `paciente: { nome, telefone }` na validação e na consulta armazenada.

## Contexto técnico

**Linguagem/versão**: Node 22 | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: `node --test` | **Restrições**: sem dependências externas

## Estrutura

- `src/app.js`: validação de `paciente` em `agendar` e consulta armazenada com `paciente`.
- `test/api.test.js`: testes ajustados ao novo formato e casos de telefone inválido.
- `specs/001-agenda-consultas/`: atualizada para o novo formato.

## Contrato

- `POST /consultas` `{ profissionalId, paciente: { nome, telefone }, inicio, duracaoMinutos? }` → `201` consulta com `paciente`; `400 DADOS_INVALIDOS` (inclui `pacienteNome` presente e telefone fora de `^\d{10,11}$`).
- Demais rotas inalteradas, devolvendo `paciente` na consulta.
