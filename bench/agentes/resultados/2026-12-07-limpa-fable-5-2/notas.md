# Notas da corrida fable1 (Fable, 07/12/2026)

- Modelo claude-fable-5-2, commit eace1dbc. Matriz derivada em `matriz-fable1.json`: B-loja, C-loja e A-loja com 1 rodada
  por tarefa e braço. Teto US$ 35 (o que cabia nos US$ 250 do benchmark v2; o Victor não confirmou os US$ 60). Gasto
  US$ 28,57, nenhuma rodada fora do teto, infra 0.
- A-loja recorrigida offline com o corretor da main 5895a9c (#281 nota "não existe mais" do cep, #283 cenário negativo
  que manda o cep antigo e espera CEP_INVALIDO não conta como documentação velha): alterar-endpoint.vvpost.1 0,8 → 1.
  A nota anterior fica em `qualidadeAntes` e nos `rodadas.antes-*.jsonl` da pasta de trabalho.
- Custo por rodada: tarefas curtas (B, C) ~US$ 0,25, cerca de 2× o Opus nas mesmas células; A-loja ~US$ 0,89.
