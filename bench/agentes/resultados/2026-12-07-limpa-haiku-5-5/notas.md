# Notas da rodada limpa v2 (limpa3), Haiku, 07/12/2026

Para a nota do artefato. Horários em Brasília.

## Commits

- Células A-loja a A-microblog e A-realworld (express, spring, gin, rails): VVPost 44de396e (#257).
- 13:36: troca de commit **entre células** para 184e7648 (#261 bancada FastAPI/ASP.NET e corretor das notas quebradas;
  #262 PYTEST_ADDOPTS=--numprocesses=2 no agente fastapi). A-realworld aspnet e fastapi, a rodada refeita
  express.rw-busca.baseline.3 e as células seguintes usam 184e7648. O manifesto da fase até a troca ficou em
  `cheia/manifesto-44de396e.json`; o v2.mjs seguiu com `--forcar`.
- Caixa herdado: US$ 7,20 das tentativas pausadas (limpa-pausada-cb0f0bdc e limpa2), contado no teto de US$ 160.

## Corretor

- A-loja, A-python e A-dotnet recorrigidas offline com o corretor da main (bb8f5b7 #260 e 05e65c2 #261): nota
  histórica de dependência removida, campo renomeado e header trocado não conta como sobra, inclusive quando a frase
  quebra entre duas linhas. A nota anterior fica em `qualidadeAntes` de cada resultado.json e nos
  `rodadas.antes-*.jsonl`.
- conferir-pdf **não** se recorrige offline: o critério confere o PDF e o diagrama gerados na rodada (binário e
  horário), que o diff.patch não leva. Ficam as notas da hora.
- 5 rodadas baseline do A-dotnet não se recorrigiram (diff com binário de bin/Debug); ficaram com a nota da hora (1).

## Bancada

- A-realworld fastapi e aspnet rodaram depois do #261/#262 (antes, o agente não conseguia rodar os testes: faltava
  DATABASE_URL e -p no:cov no fastapi, e o build/build.csproj no aspnet, nos dois braços). O fastapi rodou com
  --paralelo 2.
- express.rw-busca.baseline.3 caiu com "too many clients already" no Postgres da bancada: causado pela minha
  conferência do #261 (pytest com --numprocesses=auto, 28 workers, no mesmo container). Rodada descartada
  (`_descartadas/…pg-cheio`) e refeita.
- Retry do aceite (#229) não migrava o banco novo nas stacks postgres que migram no construir (fastapi, express):
  o 2º app subia sem tabelas e dava "não subiu de novo". Correção no #263; as rodadas afetadas são recorrigidas
  offline depois (só o aceite, sem rodar o agente).

## Limitações registradas

- **Claude Code em `-p` e aprovação de comandos (braço baseline):** em aspnet.rw-consultar.baseline.2 o agente montou
  a chamada autenticada com expansão do token do .env.homolog, header lido de arquivo e um script Python; o Claude
  Code em modo não interativo pediu aprovação ("requires approval") e não rodou. A regra é a mesma nos dois braços; o
  braço vvpost chama a API pelo `execute_dry_run` e não passa por isso.
- Falhas por nota histórica e por corretor estrito (peso em "quilos"/pesoKg, X-Api-Key "não vale mais") foram
  corrigidas no corretor e recorrigidas; ver acima.
- 14:10: o fastapi da A-realworld caiu no meio (5 de 18 rodadas) com `fetch failed (ECONNRESET)` não tratado na
  semeadura da homologação (realworld/api.mjs). Hipótese: keep-alive do undici contra o timeout de 5 s do uvicorn. As 13
  rodadas restantes rodam depois da correção da bancada, na mesma pasta.
- 14:25: só a bancada do RealWorld (bench/agentes/realworld) veio do 7259ff4 (#263: retry do aceite migra o banco,
  uvicorn com --timeout-keep-alive 75, req() repete em ECONNRESET, homologação que não sobe vira infra). O produto
  ficou em 184e7648; o #264 (code.root, de outra frente) não entrou na corrida.
- 15:00: fastapi completo (13 rodadas com a bancada do realworld do 7259ff4, TEMP próprio, --paralelo 2; pico de
  conexões no pg abaixo de 40). fastapi.rw-busca.vvpost.1 recorrigida offline com o retry do #263: 0,75 → 1.
- 15:25: corrida PAUSADA por regressão do VVPost na E-grandes (braço mcp: link 12/12 → 8/12, resumo 12/12 → 10/12 em
  relação à 1ª corrida cheia). O agente não acha o upsertBackend: as instruções do #249 listam só ops de catálogo e o
  help de op desconhecida não sugere a certa. A F-serie tinha 6 tarefas; será apagada e refeita depois da correção.
- 15:55: checkout da corrida para 393e932c (#268: linha do upsertBackend nas instruções e help de link/resumo/relação
  apontando para ele; traz também #264 e #265). Conferido sem custo: help ["link","upsertRelation"] e ["resumo"] →
  "a op é upsertBackend". **E-grandes (inteira: json, ob, mcp) e F-serie (do zero) rodaram em 393e932c**; as demais
  células em 44de396e/184e7648 como acima. A E-grandes anterior (184e7648, mcp 66/72) e a F-serie parcial ficaram em
  `descartadas/`. Manifesto da fase até aqui: `cheia/manifesto-184e7648.json`.
- 16:20: E-grandes refeita em 393e932c: json 69/72, ob 72/72, mcp 70/72 (link 11/12, resumo 12/12). Corrida PAUSADA
  de novo: em saleor.link.mcp.2 o upsertBackend criou em silêncio um objeto de kind inexistente ("mutation") em vez de
  ligar o operation "mutation orderLineDiscountRemove" (contract-edit.ts:148-154). F-serie tinha 4 tarefas.
- 17:30: checkout da corrida para add39a5d (#271: upsertBackend recusa kind errado para objeto que existe e aponta o
  certo; create: true cria; todo objeto criado avisa). CI do #271 rodado no Windows do PC (Actions sem minutos): ci,
  typecheck, build, 2.197 testes e bench, tudo passou. Conferido sem custo: a op do saleor.link.mcp.2 (kind "mutation")
  agora volta VALIDATION apontando operation:"mutation orderLineDiscountRemove". **E-grandes (inteira) e F-serie (do
  zero) rodaram em add39a5d**; as tentativas em 393e932c ficaram em `descartadas/` (manifesto em
  `cheia/manifesto-393e932c.json`).
- 18:15: Haiku encerrado. F-serie em add39a5d: vvpost 0 falsas nas 3 séries; baseline 1/1/2 falsas, possivelmente
  notas de migração/changelog (auditar antes do artefato). Total US$ 21,96. O cabeçalho do resumo.md cita só o commit do
  manifesto raiz (44de396e); as células rodaram em 44de396e, 184e7648 e add39a5d, como acima.
