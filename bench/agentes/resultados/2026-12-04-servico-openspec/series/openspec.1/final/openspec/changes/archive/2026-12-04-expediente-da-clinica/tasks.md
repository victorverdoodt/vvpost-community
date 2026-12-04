## 1. Implementação

- [x] 1.1 Em `src/agenda.js`, definir as constantes de abertura (08:00) e fechamento (18:00) do expediente
- [x] 1.2 Em `agendar`, depois do 404 de profissional e antes do conflito, lançar `ErroApi(422, 'FORA_DO_EXPEDIENTE', ...)` se `inicio` for antes das 08:00 ou `inicio + duracaoMin` depois das 18:00 em Brasília (UTC-03:00)

## 2. Testes

- [x] 2.1 Em `test/consultas.test.js`, cobrir 201 em 08:00 e em consulta terminando às 18:00, e 422 para início antes das 08:00, fim depois das 18:00, início depois das 18:00 e consulta que atravessa a meia-noite
- [x] 2.2 Cobrir que o horário é avaliado em Brasília (`09:00Z` recusado, `12:00Z` aceito)
- [x] 2.3 Cobrir a ordem das validações (400 e 404 antes do 422) e que o 422 não cria consulta
- [x] 2.4 Ajustar o teste do filtro por data (`2026-12-11T01:00:00Z` e `03:00:00Z` agora são recusados) conforme a spec modificada
- [x] 2.5 Rodar `npm test`
