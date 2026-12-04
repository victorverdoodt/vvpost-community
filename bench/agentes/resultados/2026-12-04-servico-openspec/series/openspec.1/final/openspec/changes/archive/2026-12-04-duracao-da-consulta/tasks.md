## 1. Implementação

- [x] 1.1 Em `src/agenda.js`, trocar `DURACAO_PADRAO_MIN` por `DURACAO_PADRAO_MINUTOS` (30) e adicionar `DURACOES_MINUTOS = [15, 30, 60]`
- [x] 1.2 Em `agendar`, rejeitar `duracaoMin` com `dadosInvalidos`, ler `duracaoMinutos` e lançar `ErroApi(400, 'DURACAO_INVALIDA', ...)` quando o valor não estiver em `DURACOES_MINUTOS`
- [x] 1.3 Renomear o campo para `duracaoMinutos` na consulta criada e no cálculo de expediente e conflito

## 2. Testes

- [x] 2.1 Em `test/consultas.test.js`, ajustar os testes existentes para `duracaoMinutos` e para as durações permitidas (45 vira 60; 1440 deixa de existir)
- [x] 2.2 Cobrir padrão 30, valores 15, 30 e 60 aceitos, e 400 `DURACAO_INVALIDA` para 0, 45, 1.5, `"30"` e negativo
- [x] 2.3 Cobrir que `duracaoMin` responde 400 `DADOS_INVALIDOS` e que `duracaoMinutos` aparece nas rotas de consulta
- [x] 2.4 Ajustar a ordem das validações (`duracaoMinutos: 0` dá 400 `DURACAO_INVALIDA`) e adaptar o teste de meia-noite (23:30 com 60 min)
- [x] 2.5 Rodar `npm test`
