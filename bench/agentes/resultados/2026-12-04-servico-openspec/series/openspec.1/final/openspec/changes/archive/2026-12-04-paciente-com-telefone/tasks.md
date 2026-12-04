## 1. Validação e modelo

- [x] 1.1 Em `src/agenda.js`, rejeitar com `DADOS_INVALIDOS` corpo que contenha `pacienteNome`
- [x] 1.2 Validar `paciente` como objeto, `paciente.nome` como texto não vazio e `paciente.telefone` como texto com 10 ou 11 dígitos
- [x] 1.3 Guardar e devolver `paciente: { nome, telefone }` na consulta, no lugar de `pacienteNome`

## 2. Testes

- [x] 2.1 Atualizar o corpo válido em `test/ajuda.js` e os testes em `test/consultas.test.js` para `paciente`
- [x] 2.2 Cobrir paciente ausente, nome vazio, telefone ausente, com não dígitos, com 9 e 12 dígitos, com 10 dígitos válido, e `pacienteNome` recusado
- [x] 2.3 Verificar que `GET /consultas/{id}` e o cancelamento devolvem `paciente`
- [x] 2.4 Rodar `npm test`
