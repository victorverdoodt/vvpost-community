# Plano de implementação: Expediente da clínica

**Spec**: `specs/004-expediente-da-clinica/spec.md`

## Resumo

Validação em `criar` depois do profissional e antes do conflito: converte o início e o fim para o horário de Brasília (UTC-3 fixo) e confere se ficam entre 08:00 e 18:00 do mesmo dia.

## Contexto técnico

**Linguagem/versão**: Node 22 (ESM) | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: node --test | **Restrições**: sem dependências externas

## Estrutura

- `src/app.js`: `dentroDoExpediente(ini, fim)` e a chamada em `criar`.
- `test/api.test.js`: testes dos cenários de aceite.

## Contrato

- `POST /consultas` → também `422 FORA_DO_EXPEDIENTE` (ordem: 400, 404, 422, 409).
