# Plano de implementação: Agenda de consultas

**Spec**: `specs/001-agenda-consultas/spec.md`

## Resumo

Servidor HTTP com `node:http`, roteamento manual e armazenamento em memória; a lógica fica em uma função que
cria o servidor, testável sem porta fixa.

## Contexto técnico

**Linguagem/versão**: Node 22 (ESM) | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: node --test | **Restrições**: sem dependências externas

## Estrutura

- `src/app.js`: `criarServidor()` devolve um `http.Server` com estado próprio (profissionais, consultas).
- `src/server.js`: sobe o servidor em `PORT` (padrão 3000).
- `test/api.test.js`: testes de ponta a ponta com `fetch` em porta efêmera.

## Contrato

- `GET /profissionais` → 200 `{ profissionais }`
- `POST /consultas` → 201 consulta | 400 `DADOS_INVALIDOS` | 400 `DURACAO_INVALIDA` | 404 `PROFISSIONAL_NAO_ENCONTRADO` | 422 `FORA_DO_EXPEDIENTE` (ver `specs/004-expediente-da-clinica`) | 409 `HORARIO_OCUPADO`
- `GET /consultas?profissionalId=&data=` → 200 `{ consultas }` | 400 `DADOS_INVALIDOS`
- `GET /consultas/{id}` → 200 consulta | 404 `CONSULTA_NAO_ENCONTRADA`
- `POST /consultas/{id}/cancelar` `{ motivo? }` → 200 consulta | 400 | 404 `CONSULTA_NAO_ENCONTRADA` | 409 `CONSULTA_JA_CANCELADA`
- `POST /consultas/{id}/confirmacao` → ver `specs/003-confirmar-consulta`
- Erros: `{ erro: { codigo, mensagem } }`; demais rotas 404 `ROTA_INEXISTENTE`.
- `id` das consultas: UUID. `inicio` é devolvido como enviado.
