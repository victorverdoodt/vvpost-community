# Especificação: Paciente com telefone

**Pasta**: `specs/002-paciente-com-telefone` | **Criada em**: 2026-12-03 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Agendar informando o contato do paciente (Prioridade: P1)

A recepção agenda a consulta informando nome e telefone do paciente, para poder contatá-lo.

**Por que esta prioridade**: sem telefone a clínica não consegue confirmar nem remarcar.

**Teste independente**: agendar com `paciente: { nome, telefone }` e conferir a consulta devolvida.

**Cenários de aceite**:

1. **Dado** um profissional existente, **quando** se agenda com `paciente: { nome: "Ana", telefone: "11999998888" }`, **então** responde `201` e a consulta (também em `GET`) traz `paciente: { nome, telefone }`, sem `pacienteNome`.
2. **Dado** um `telefone` ausente, não textual, com caracteres que não são dígitos ou com menos de 10 ou mais de 11 dígitos, **quando** se agenda, **então** responde `400 DADOS_INVALIDOS`.
3. **Dado** `paciente` ausente, que não é objeto, ou com `nome` vazio ou ausente, **quando** se agenda, **então** responde `400 DADOS_INVALIDOS`.
4. **Dado** o campo antigo `pacienteNome` no corpo, **quando** se agenda, **então** responde `400 DADOS_INVALIDOS`, mesmo com `paciente` válido.

### Casos de borda

- Telefone com máscara (`(11) 99999-8888`), espaços ou `+55`: `400 DADOS_INVALIDOS` (só dígitos).
- Telefone numérico em JSON (`11999998888` sem aspas): `400 DADOS_INVALIDOS`.

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: `POST /consultas` DEVE exigir `paciente: { nome, telefone }`; `nome` é texto não vazio e `telefone` é texto com só dígitos, 10 ou 11 no total.
- **FR-002**: A consulta devolvida (`POST /consultas`, `GET /consultas`, `GET /consultas/{id}` e cancelamento) DEVE trazer `paciente: { nome, telefone }` no lugar de `pacienteNome`.
- **FR-003**: `pacienteNome` no corpo do `POST /consultas` DEVE ser recusado com `400 DADOS_INVALIDOS`.

### Entidades principais

- **Consulta**: como na spec 001, com `paciente` (`nome`, `telefone`) no lugar de `pacienteNome`.

## Critérios de sucesso *(obrigatório)*

- **SC-001**: Todos os cenários de aceite acima são cobertos por testes que passam com `npm test`.
