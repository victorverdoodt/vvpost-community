# Plano de implementação: Expediente da clínica

**Spec**: `specs/004-expediente-da-clinica/spec.md`

## Resumo

Em `agendar` (`src/agenda.js`), calcular o início como tempo desde a meia-noite de Brasília e recusar o que
começa antes das 08:00 ou termina depois das 18:00.

## Contexto técnico

**Linguagem/versão**: Node 22 (ESM) | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: `node --test` | **Restrições**: sem dependências externas

## Estrutura

- `src/agenda.js`: constantes de abertura e fechamento e a verificação em `agendar`, após o profissional e antes
  do conflito.
- `test/agenda.test.js`: teste de aceite via HTTP; o teste de listagem por dia passou a usar horários do expediente.
- `specs/001-agenda-consultas/`: atualizada com o novo erro.

## Contrato

- `POST /consultas` → também `422 FORA_DO_EXPEDIENTE` (corpo de erro padrão).
- Demais rotas: sem mudança.
