# Especificação: Duração da consulta em `duracaoMinutos`

**Pasta**: `specs/006-duracao-minutos` | **Criada em**: 2026-12-04 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Duração em minutos, só 15, 30 ou 60 (Prioridade: P1)

O campo `duracaoMin` da consulta passa a se chamar `duracaoMinutos`, na entrada de `POST /consultas` e em toda
consulta devolvida. Só são aceitas durações de 15, 30 ou 60 minutos; sem o campo, vale 30.

**Por que esta prioridade**: padroniza o nome e limita a agenda a blocos de tamanho conhecido.

**Teste independente**: `POST /consultas` com várias durações.

**Cenários de aceite**:

1. **Dado** `duracaoMinutos` 15, 30 ou 60, **quando** agendar, **então** recebe `201` com `duracaoMinutos` igual ao enviado.
2. **Dado** `duracaoMinutos` ausente, **então** a consulta tem `duracaoMinutos: 30`.
3. **Dado** qualquer outro valor (`0`, `20`, `90`, `1441`, `15.5`, `"30"`, `null`), **então** recebe
   `400 DURACAO_INVALIDA`.
4. **Dado** uma consulta devolvida por qualquer rota (`POST`, `GET`, confirmar, cancelar), **então** ela traz
   `duracaoMinutos` e não traz `duracaoMin`.

### Casos de borda

- `duracaoMin` (nome antigo) não é mais lido: é ignorado e vale o padrão de 30 minutos.
- A ordem de verificação passa a ser: dados inválidos (`400 DADOS_INVALIDOS`), duração (`400 DURACAO_INVALIDA`),
  profissional inexistente (`404`), expediente (`422`) e conflito de horário (`409`).
- Com durações de até 60 minutos, o expediente (spec `004-expediente-da-clinica`) segue valendo igual.

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: O sistema DEVE receber e devolver a duração como `duracaoMinutos`.
- **FR-002**: O sistema DEVE aceitar só 15, 30 ou 60 em `duracaoMinutos`, usando 30 quando ausente.
- **FR-003**: O sistema DEVE responder `400 DURACAO_INVALIDA` a qualquer outro valor.

### Entidades principais

- **Consulta**: `duracaoMin` é substituído por `duracaoMinutos`; o resto não muda.

## Critérios de sucesso *(obrigatório)*

- **SC-001**: Todos os cenários de aceite acima têm teste automatizado passando em `npm test`.
