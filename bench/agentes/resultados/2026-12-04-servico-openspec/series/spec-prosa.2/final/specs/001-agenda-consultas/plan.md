# Plano de implementação: Agenda de consultas

**Spec**: `specs/001-agenda-consultas/spec.md`

## Resumo

API HTTP em Node puro, com dados em memória, roteada à mão.

## Contexto técnico

**Linguagem/versão**: Node 22 | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: `node --test` | **Restrições**: sem dependências externas; porta em `PORT` (padrão 3000)

## Estrutura

- `src/app.js`: `criarServidor()` com rotas, validação e armazenamento em memória (um estado novo por servidor).
- `src/server.js`: sobe o servidor na porta `PORT`.
- `test/api.test.js`: testes de ponta a ponta contra um servidor em porta efêmera.

## Contrato

- `GET /profissionais` → `200 { profissionais }`
- `POST /consultas` → `201` consulta; `400 DADOS_INVALIDOS`, `400 DURACAO_INVALIDA`, `404 PROFISSIONAL_NAO_ENCONTRADO`, `409 HORARIO_OCUPADO`
- `GET /consultas?profissionalId=&data=AAAA-MM-DD` → `200 { consultas }`; `400 DADOS_INVALIDOS`
- `GET /consultas/{id}` → `200` consulta; `404 CONSULTA_NAO_ENCONTRADA`
- `POST /consultas/{id}/cancelar` `{ motivo? }` → `200` consulta; `404 CONSULTA_NAO_ENCONTRADA`, `409 CONSULTA_JA_CANCELADA`
- Erros: `{ erro: { codigo, mensagem } }`; qualquer outra rota/método: `404 ROTA_INEXISTENTE`.
