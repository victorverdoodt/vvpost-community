## Context

`agendar` em `src/agenda.js` lê `duracaoMin` do corpo, valida como inteiro positivo, usa no expediente e no conflito de horário, e guarda o valor na consulta devolvida por todas as rotas.

## Goals / Non-Goals

**Goals:** renomear o campo para `duracaoMinutos` e restringir a 15, 30 ou 60 (padrão 30), com `400 DURACAO_INVALIDA` para o resto.

**Non-Goals:** mudar o expediente, os conflitos ou outras rotas.

## Decisions

- Uma constante `DURACOES_MINUTOS = [15, 30, 60]` substitui a checagem de inteiro positivo; a validação mantém a posição atual (depois de `inicio`, antes do 404 de profissional), preservando a ordem das validações.
- A verificação usa `includes` sobre o valor cru, então `"30"`, `1.5`, `0`, `null` e `-15` são todos `DURACAO_INVALIDA`. Só a ausência (`undefined`) aplica o padrão 30.
- `DURACAO_INVALIDA` é um `ErroApi(400, ...)`, no mesmo formato dos demais erros.
- O campo antigo `duracaoMin` é rejeitado com `400 DADOS_INVALIDOS`, junto da checagem de `pacienteNome`, evitando que um cliente desatualizado seja agendado com 30 min sem perceber (decisão assumida; o pedido não menciona o campo antigo).

## Risks / Trade-offs

- Mudança incompatível para clientes atuais; aceita por ser intencional e sem dados persistidos.
