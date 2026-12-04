# Especificação: Paciente com telefone

**Pasta**: `specs/002-paciente-com-telefone` | **Criada em**: 2026-12-04 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Agendar informando o telefone do paciente (Prioridade: P1)

A recepção registra, junto do nome, o telefone do paciente para poder contatá-lo sobre a consulta.

**Por que esta prioridade**: sem o telefone não há como avisar o paciente de mudanças.

**Teste independente**: `POST /consultas` com `paciente: { nome, telefone }`.

**Cenários de aceite**:

1. **Dado** `paciente: { nome: "Maria", telefone: "11987654321" }` e os demais dados válidos, **quando**
   agendar, **então** recebe `201` e a consulta traz `paciente: { nome: "Maria", telefone: "11987654321" }`.
2. **Dado** um telefone de 10 dígitos (fixo), **quando** agendar, **então** recebe `201`.
3. **Dado** `paciente` ausente, que não é um objeto, ou com `nome` vazio, só com espaços ou que não é texto,
   **então** recebe `400 DADOS_INVALIDOS`.
4. **Dado** `telefone` ausente, que não é texto, com caracteres que não são dígitos (como `(11) 98765-4321`
   ou `+5511987654321`) ou com menos de 10 ou mais de 11 dígitos, **então** recebe `400 DADOS_INVALIDOS`.
5. **Dado** o campo antigo `pacienteNome` no corpo, **então** recebe `400 DADOS_INVALIDOS`, mesmo com
   `paciente` válido.
6. **Dado** uma consulta agendada, **quando** listar, buscar por id ou cancelar, **então** a consulta traz
   `paciente` com `nome` e `telefone`, e não traz `pacienteNome`.

### Casos de borda

- O `nome` é guardado sem os espaços das pontas; o `telefone` é guardado como recebido.
- O telefone é texto: um número JSON (`11987654321`) é inválido.

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: O sistema DEVE receber em `POST /consultas` o campo `paciente` com `nome` (texto não vazio) e
  `telefone` (texto só de dígitos, com 10 ou 11 dígitos), ambos obrigatórios.
- **FR-002**: O sistema DEVE devolver `paciente: { nome, telefone }` em toda consulta, no lugar de `pacienteNome`.
- **FR-003**: O sistema DEVE responder `400 DADOS_INVALIDOS` a `paciente` ou `telefone` inválidos e a qualquer
  corpo que traga `pacienteNome`.

### Entidades principais

- **Consulta**: o `pacienteNome` é substituído por `paciente` (`nome`, `telefone`).

## Critérios de sucesso *(obrigatório)*

- **SC-001**: Todos os cenários de aceite acima têm teste automatizado passando em `npm test`.
