## Context

`duracaoMin` é validado em `agendar` (`src/agenda.js`) como inteiro positivo, com padrão 30, e é usado para calcular o
intervalo de conflito e o limite do expediente. A consulta é guardada com o mesmo nome do campo e devolvida por cópia,
então o formato da resposta segue o nome interno.

## Goals / Non-Goals

**Goals:**
- Renomear o campo na entrada e em todas as respostas, com um único nome em todo o código.
- Aceitar somente 15, 30 e 60, com erro próprio `DURACAO_INVALIDA`.

**Non-Goals:**
- Migrar ou manter alias de `duracaoMin`.
- Alterar o expediente ou a regra de conflito, além do nome do campo.

## Decisions

- **Lista fechada de valores**: a validação compara com `[15, 30, 60]`; qualquer valor informado fora dela, de
  qualquer tipo (incluindo `0`, `1.5`, `"30"` e `null`), resulta em `DURACAO_INVALIDA`. Só a ausência do campo usa o
  padrão 30. Isso evita dois códigos para o mesmo campo.
- **Ordem das validações**: `DURACAO_INVALIDA` entra no ponto em que `duracaoMin` era validado, depois de `inicio` e
  antes da checagem do profissional, mantendo a ordem atual (400 antes de 404, 422 e 409).
- **Sem alias**: a mudança é breaking por pedido. Não há persistência, então não há dados a migrar.
- **Campo antigo ignorado**: `duracaoMin` enviado no corpo é tratado como campo desconhecido, sem erro, e a duração
  usa o padrão. Diferente de `pacienteNome`, não houve pedido para rejeitá-lo.

## Risks / Trade-offs

- [Cliente antigo envia `duracaoMin` e recebe uma consulta de 30 minutos sem aviso] → documentado no proposal; rejeitar
  o campo antigo fica como evolução, se for desejado.
- [Com no máximo 60 minutos, o cenário antigo de 1440 minutos deixa de ser possível] → o cenário "Consulta que
  atravessa a meia-noite" é mantido, mas com início às 23:30 e 60 minutos; a verificação de expediente não muda.
