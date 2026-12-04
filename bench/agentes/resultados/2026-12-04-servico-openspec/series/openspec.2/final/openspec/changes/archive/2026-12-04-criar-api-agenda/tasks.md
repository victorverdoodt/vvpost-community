# Tasks

## 1. Estrutura do projeto

- [x] 1.1 Adicionar os scripts `start` (`node src/server.js`) e `test` (`node --test`) ao `package.json` e verificar que `npm test` executa sem erro de configuração

## 2. Regras da agenda

- [x] 2.1 Criar `src/agenda.js` com `ErroApi`, profissionais, validação, agendamento com detecção de conflito, listagem com filtros, busca e cancelamento, e verificar com `test/agenda.test.js` (adjacência, canceladas, outro profissional, filtro de data em Brasília)

## 3. Camada HTTP

- [x] 3.1 Criar `src/app.js` (roteador, leitura de JSON, erros padronizados, `ROTA_INEXISTENTE`) e `src/server.js` (`PORT`, padrão 3000), e verificar com `test/api.test.js` cobrindo todos os cenários das specs de `profissionais`, `consultas` e `erros-api`
- [x] 3.2 Subir `npm start` e verificar com `curl` que `GET /profissionais` responde conforme a spec

## Workflow follow-up

- Arquivar a mudança com `openspec-archive-change` após a implementação e verificar que `openspec/specs/` reflete as três capacidades.
