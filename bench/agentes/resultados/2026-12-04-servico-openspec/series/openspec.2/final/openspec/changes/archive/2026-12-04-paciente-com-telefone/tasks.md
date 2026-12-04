# Tasks

## 1. Regras da agenda

- [x] 1.1 Em `src/agenda.js`, trocar `pacienteNome` por `paciente: { nome, telefone }` na validação (objeto, `nome` não vazio, `telefone` com 10 ou 11 dígitos, `pacienteNome` rejeitado) e na consulta guardada, e atualizar `test/agenda.test.js` (base, entradas inválidas, telefone de 10 e 11 dígitos, campo antigo)

## 2. Camada HTTP

- [x] 2.1 Atualizar `test/api.test.js` para o novo formato (`consulta()`, erros de validação, `paciente` devolvido em `POST` e `GET /consultas/{id}`, `pacienteNome` rejeitado com `400 DADOS_INVALIDOS`) e rodar `npm test`

## Workflow follow-up

- Arquivar a mudança com `openspec-archive-change` e verificar que `openspec/specs/consultas/spec.md` reflete o novo formato.
