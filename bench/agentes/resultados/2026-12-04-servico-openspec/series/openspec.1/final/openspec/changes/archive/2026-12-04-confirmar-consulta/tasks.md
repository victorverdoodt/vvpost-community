## 1. Implementação

- [x] 1.1 Em `src/agenda.js`, criar `confirmar(id)`: 404 `CONSULTA_NAO_ENCONTRADA` se não existe, 409 `CONSULTA_NAO_CONFIRMAVEL` se o `status` não for `agendada`, senão `status = 'confirmada'`
- [x] 1.2 Em `src/servidor.js`, rotear `POST /consultas/{id}/confirmacao` para `agenda.confirmar`, respondendo 200

## 2. Testes

- [x] 2.1 Em `test/consultas.test.js`, cobrir confirmação de consulta agendada (200, `status` "confirmada", `GET` reflete)
- [x] 2.2 Cobrir 409 `CONSULTA_NAO_CONFIRMAVEL` para consulta já confirmada e para cancelada, e que o status não muda
- [x] 2.3 Cobrir 404 `CONSULTA_NAO_ENCONTRADA` para id inexistente
- [x] 2.4 Cobrir que a consulta confirmada ainda bloqueia o horário (`HORARIO_OCUPADO`) e ainda pode ser cancelada
- [x] 2.5 Rodar `npm test`
