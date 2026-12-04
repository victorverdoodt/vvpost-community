# Proposal

## Why

A clínica ainda não tem um sistema para agendar consultas. Precisamos de uma API de agenda que permita listar os profissionais, marcar, consultar e cancelar consultas sem criar conflitos de horário.

## What Changes

- Nova API HTTP em Node 22, sem dependências externas, iniciada com `npm start` (porta `PORT`, padrão 3000) e testada com `npm test` (`node --test`).
- Dados mantidos em memória (reiniciar o servidor zera as consultas).
- `GET /profissionais` lista os dois profissionais da clínica.
- `POST /consultas` agenda uma consulta, recusando horários que sobrepõem outra consulta não cancelada do mesmo profissional.
- `GET /consultas` e `GET /consultas/{id}` listam (com filtros) e consultam consultas.
- `POST /consultas/{id}/cancelamento` cancela uma consulta.
- Formato único de erro `{ erro: { codigo, mensagem } }` e `404 ROTA_INEXISTENTE` para rotas desconhecidas.

## Capabilities

### New Capabilities
- `profissionais`: listagem dos profissionais da clínica.
- `consultas`: agendamento, listagem com filtros, consulta por id e cancelamento de consultas.
- `erros-da-api`: formato padronizado de erro e resposta para rotas inexistentes.

### Modified Capabilities

## Impact

- Código novo: servidor HTTP, regras de agenda, armazenamento em memória e testes.
- `package.json` ganha os scripts `start` e `test`; nenhuma dependência é adicionada.
- `openspec/specs/` passa a descrever o comportamento da API após o arquivamento.
