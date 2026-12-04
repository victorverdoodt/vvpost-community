# Plano de implementação: Expediente da clínica

**Spec**: `specs/004-expediente-da-clinica/spec.md`

## Resumo

`agendar` converte o início para minutos desde a meia-noite de Brasília e exige que a consulta inteira caiba entre 08:00 e 18:00.

## Contexto técnico

**Linguagem/versão**: Node 22 | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: `node --test` | **Restrições**: sem dependências externas

## Estrutura

- `src/app.js`: constantes do expediente e a verificação em `agendar`, após o `404` do profissional e antes do conflito.
- `test/api.test.js`: testes dos cenários de aceite; teste de listagem ajustado para horário dentro do expediente.
- `specs/001-agenda-consultas/`: atualizada com o `422`.

## Contrato

- `POST /consultas` → também `422 FORA_DO_EXPEDIENTE` se a consulta não cabe entre 08:00 e 18:00 (Brasília).
- Demais rotas inalteradas.
