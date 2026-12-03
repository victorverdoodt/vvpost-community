# Plano de implementação: Agenda de consultas

**Spec**: `specs/001-agenda-consultas/spec.md`

## Resumo

Servidor HTTP com `node:http`, roteamento manual e repositório em memória.

## Contexto técnico

**Linguagem/versão**: Node 22 (ESM) | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: `node --test` | **Restrições**: sem dependências externas

## Estrutura

- `src/app.js`: `criarApp()` devolve o manipulador HTTP; regras, validação e dados em memória.
- `src/server.js`: sobe o servidor na porta `PORT` (padrão 3000).
- `test/api.test.js`: testes de ponta a ponta contra um servidor em porta efêmera.

## Contrato

- `GET /profissionais` → `200 { profissionais }`
- `POST /consultas` → `201` consulta | `400 DADOS_INVALIDOS` | `400 DURACAO_INVALIDA` | `404 PROFISSIONAL_NAO_ENCONTRADO` | `409 HORARIO_OCUPADO`
- `GET /consultas?profissionalId&data` → `200 { consultas }` | `400 DADOS_INVALIDOS`
- `GET /consultas/{id}` → `200` consulta | `404 CONSULTA_NAO_ENCONTRADA`
- `POST /consultas/{id}/cancelar` → `200` consulta | `404 CONSULTA_NAO_ENCONTRADA` | `409 CONSULTA_JA_CANCELADA` | `400 DADOS_INVALIDOS`
- Erros: `{ erro: { codigo, mensagem } }`; demais rotas `404 ROTA_INEXISTENTE`.
