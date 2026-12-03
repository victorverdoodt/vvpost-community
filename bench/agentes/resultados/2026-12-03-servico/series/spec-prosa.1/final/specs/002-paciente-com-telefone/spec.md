# Especificação: Paciente com telefone

**Pasta**: `specs/002-paciente-com-telefone` | **Criada em**: 2026-12-03 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Registrar o telefone do paciente (Prioridade: P1)

A recepção agenda a consulta informando nome e telefone do paciente, para poder contatá-lo.

**Por que esta prioridade**: a clínica precisa de um contato para confirmar ou remarcar.

**Teste independente**: `POST /consultas` com `paciente` e `GET /consultas/{id}`.

**Cenários de aceite**:

1. **Dado** `paciente: { nome: "Maria", telefone: "11987654321" }`, **quando** `POST /consultas`, **então** `201` e a consulta traz `paciente: { nome, telefone }` (e não `pacienteNome`).
2. **Dado** um telefone de 10 dígitos (`1134567890`), **então** `201`.
3. **Dado** `paciente` ausente ou que não é objeto, `paciente.nome` vazio/não texto, ou `paciente.telefone` ausente, não texto, com algo além de dígitos ou com menos de 10 ou mais de 11 dígitos, **então** `400 DADOS_INVALIDOS`.
4. **Dado** o campo antigo `pacienteNome` no corpo (mesmo com `paciente` válido), **então** `400 DADOS_INVALIDOS`.

### Casos de borda

- Telefone com máscara (`(11) 98765-4321`) ou numérico em JSON (`11987654321`): `400 DADOS_INVALIDOS`.
- `paciente.nome` é devolvido sem espaços nas pontas.

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: `POST /consultas` DEVE receber `paciente: { nome, telefone }` no lugar de `pacienteNome`, e a consulta devolvida (em todas as rotas) DEVE trazer `paciente: { nome, telefone }`.
- **FR-002**: `paciente.nome` DEVE ser texto não vazio; `paciente.telefone` DEVE ser texto obrigatório com só dígitos, 10 ou 11.
- **FR-003**: `pacienteNome` DEVE ser rejeitado com `400 DADOS_INVALIDOS`.

### Entidades principais

- **Paciente**: nome e telefone, parte da consulta.

## Critérios de sucesso *(obrigatório)*

- **SC-001**: `npm test` passa cobrindo os cenários de aceite acima.
