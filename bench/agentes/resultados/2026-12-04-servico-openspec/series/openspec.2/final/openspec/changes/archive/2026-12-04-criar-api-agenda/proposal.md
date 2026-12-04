# Proposal

## Why

A clínica ainda não tem um serviço para controlar a agenda de consultas dos seus profissionais. Sem ele, não há como
agendar, consultar nem cancelar horários, nem evitar que dois pacientes sejam marcados no mesmo horário com o mesmo
profissional.

## What Changes

- Nova API HTTP em Node 22, sem dependências externas, com dados em memória (`npm start` e `npm test`).
- `GET /profissionais` lista os dois profissionais da clínica.
- `POST /consultas` agenda uma consulta, validando os dados, o profissional e conflitos de horário.
- `GET /consultas` lista consultas, com filtros opcionais por profissional e por dia (horário de Brasília).
- `GET /consultas/{id}` devolve uma consulta.
- `POST /consultas/{id}/cancelamento` cancela uma consulta, com motivo opcional.
- Formato único de erro `{ erro: { codigo, mensagem } }` e `404 ROTA_INEXISTENTE` para rotas desconhecidas.

## Capabilities

### New Capabilities
- `profissionais`: catálogo dos profissionais da clínica e sua listagem.
- `consultas`: agendamento, listagem com filtros, consulta por id e cancelamento de consultas.
- `erros-api`: formato padronizado de erro e resposta para rotas inexistentes.

### Modified Capabilities

Nenhuma; `openspec/specs/` está vazio.

## Impact

- Código novo: servidor HTTP, rotas, armazenamento em memória e testes (`node --test`).
- `package.json` passa a ter os scripts `start` e `test`.
- Sem dependências externas e sem persistência: os dados são perdidos ao reiniciar o servidor.
