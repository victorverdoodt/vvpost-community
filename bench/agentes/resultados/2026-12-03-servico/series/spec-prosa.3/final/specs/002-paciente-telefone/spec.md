# Especificação: Paciente com telefone

**Pasta**: `specs/002-paciente-telefone` | **Criada em**: 2026-12-03 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Contato do paciente na consulta (Prioridade: P1)

A recepção agenda a consulta informando nome e telefone do paciente, para poder contatá-lo.

**Por que esta prioridade**: sem telefone a clínica não consegue confirmar ou remarcar.

**Teste independente**: `POST /consultas` com `paciente` e ler com `GET /consultas/{id}`.

**Cenários de aceite**:

1. **Dado** um `paciente` com nome e telefone de 10 ou 11 dígitos, **quando** `POST /consultas`, **então** `201` com `paciente: { nome, telefone }` na consulta, também em `GET`.
2. **Dado** `paciente` ausente ou que não é objeto, `nome` vazio ou não texto, **então** `400 DADOS_INVALIDOS`.
3. **Dado** `telefone` ausente, não texto, com caracteres que não sejam dígitos (espaços, parênteses, hífen, `+`) ou com menos de 10 ou mais de 11 dígitos, **então** `400 DADOS_INVALIDOS`.
4. **Dado** o campo antigo `pacienteNome`, **então** `400 DADOS_INVALIDOS`.

### Casos de borda

- O `nome` é devolvido sem espaços nas pontas; o `telefone` é devolvido como recebido.

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: `POST /consultas` DEVE receber `paciente: { nome, telefone }` no lugar de `pacienteNome`, e a consulta devolvida DEVE trazer `paciente: { nome, telefone }`.
- **FR-002**: `paciente.nome` DEVE ser texto não vazio; `paciente.telefone` DEVE ser texto obrigatório só com dígitos, 10 ou 11.
- **FR-003**: `pacienteNome` DEVE ser recusado com `400 DADOS_INVALIDOS`.

### Entidades principais

- **Paciente** (parte da Consulta): nome e telefone.

## Critérios de sucesso *(obrigatório)*

- **SC-001**: `npm test` passa cobrindo todos os cenários de aceite.
