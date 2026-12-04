# Especificação: Paciente com telefone

**Pasta**: `specs/002-paciente-com-telefone` | **Criada em**: 2026-12-04 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Agendar informando o telefone do paciente (Prioridade: P1)

A recepção agenda a consulta com o nome e o telefone do paciente, para a clínica poder contatá-lo.

**Por que esta prioridade**: sem telefone a clínica não consegue confirmar nem remarcar.

**Teste independente**: `POST /consultas` com `paciente` e ler a consulta devolvida.

**Cenários de aceite**:

1. **Dado** `paciente: { nome, telefone }` válido, **quando** `POST /consultas`, **então** `201` e a consulta traz `paciente: { nome, telefone }` (também em `GET /consultas` e `GET /consultas/{id}`).
2. **Dado** `telefone` ausente, não texto, com algo além de dígitos, ou com menos de 10 ou mais de 11 dígitos, **quando** se agenda, **então** `400 DADOS_INVALIDOS`.
3. **Dado** `paciente` ausente ou que não é objeto, ou `paciente.nome` vazio, **quando** se agenda, **então** `400 DADOS_INVALIDOS`.
4. **Dado** o campo antigo `pacienteNome` no corpo, **quando** se agenda, **então** `400 DADOS_INVALIDOS`.

### Casos de borda

- Telefone com máscara ou símbolos (`(11) 91234-5678`, `+5511...`) ou como número JSON: `400 DADOS_INVALIDOS`.

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: O sistema DEVE receber em `POST /consultas` o `paciente` como `{ nome, telefone }`, com `nome` texto não vazio e `telefone` texto de 10 ou 11 dígitos, apenas dígitos.
- **FR-002**: O sistema DEVE devolver `paciente: { nome, telefone }` em toda consulta.
- **FR-003**: O sistema NÃO DEVE aceitar `pacienteNome`; o campo presente no corpo resulta em `400 DADOS_INVALIDOS`.

### Entidades principais

- **Consulta**: `pacienteNome` é substituído por `paciente` (`nome`, `telefone`).

## Critérios de sucesso *(obrigatório)*

- **SC-001**: Todos os cenários de aceite acima são cobertos por testes que passam em `npm test`.
