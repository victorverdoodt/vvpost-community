# Tasks

## 1. Base do projeto

- [x] 1.1 Adicionar os scripts `start` (`node src/index.js`) e `test` (`node --test`) ao `package.json`, sem dependências, e verificar que `npm test` executa (mesmo sem testes ainda)
- [x] 1.2 Criar `src/erros.js` com `ErroApi` e `src/servidor.js` com `criarServidor()`, roteamento, leitura de corpo JSON, resposta de erro padrão, `ROTA_INEXISTENTE` e `ERRO_INTERNO`; criar `src/index.js` (porta `PORT`, padrão 3000); cobrir com `test/erros.test.js` (rota/método desconhecido e formato `{ erro: { codigo, mensagem } }`) e verificar que passa

## 2. Profissionais

- [x] 2.1 Implementar `GET /profissionais` com `p-1` e `p-2`; cobrir com `test/profissionais.test.js` e verificar que passa

## 3. Agenda de consultas

- [x] 3.1 Implementar em `src/agenda.js` a validação (`DADOS_INVALIDOS`), o profissional existente, a sobreposição (`HORARIO_OCUPADO`) e `POST /consultas`; cobrir com testes unitários e de rota (duração padrão, ISO sem fuso, duração inválida, `p-9`, sobreposição parcial, adjacente, outro profissional, horário de consulta cancelada) e verificar que passam
- [x] 3.2 Implementar `GET /consultas` com filtros `profissionalId` e `data` (dia em Brasília, `data` inválida gera 400) e `GET /consultas/{id}` (`CONSULTA_NAO_ENCONTRADA`); cobrir com testes, incluindo `2026-12-11T01:00:00Z` contado como dia 10, e verificar que passam
- [x] 3.3 Implementar `POST /consultas/{id}/cancelamento` (motivo opcional, `null` sem motivo, `CONSULTA_JA_CANCELADA`, `CONSULTA_NAO_ENCONTRADA`, motivo não textual gera 400); cobrir com testes e verificar que passam

## 4. Verificação final

- [x] 4.1 Rodar `npm test` completo e subir `npm start`, exercitando as rotas com `curl` e conferindo as respostas contra as specs

## Workflow follow-up

- Arquivar a mudança com `openspec-archive-change` para que `openspec/specs/` reflita a API.
