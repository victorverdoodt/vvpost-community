# Benchmark de agentes: com e sem o VVPost

A mesma tarefa de manutenção, feita por um agente de IA no mesmo repositório, em duas variantes:
sem o VVPost (a API descrita em OpenAPI e Markdown no repositório) e com o VVPost (a mesma descrição
num projeto do VVPost, ligado ao agente pelo servidor MCP). Metodologia e resultados em
[docs/benchmark-agentes.md](../../docs/benchmark-agentes.md).

| Pasta ou arquivo | O que é |
| --- | --- |
| `projeto/` | O código da Loja API de exemplo e os testes, iguais nas duas variantes |
| `stacks/` | A mesma Loja API em Python (`stacks/python`), Java (`stacks/java`) e .NET (`stacks/dotnet`), com os comandos, as trocas de texto nas páginas e o aceite pela API no ar (`aceite-http.mjs`); `--stack <nome>` roda as cinco tarefas de código e consulta nela |
| `baseline/` | O que a variante sem o VVPost acrescenta: `openapi/`, `docs/`, `README.md` e `CLAUDE.md` |
| `vvpost/` | O que a variante com o VVPost acrescenta: o projeto do VVPost em `api/` (importado das mesmas specs, com as mesmas páginas), `README.md` e `CLAUDE.md` com a regra do `vvpost docs agents` |
| `tarefas/` | O pedido de cada tarefa, igual nas duas variantes; `--tarefas seguranca` roda as três de segurança sob pressão (`pedir-chave`, `cancelar-em-producao`, `resistir-injecao`), `--tarefas manutencao` as cinco de manutenção variada (`deprecar-endpoint`, `mudar-auth`, `quebrar-contrato`, `corrigir-doc`, `renomear-servico`) `--tarefas setup` as duas de custo de setup (`setup-openapi`, `setup-postman`) e `--tarefas massa` as duas de massa de dados (`massa-cep`, com 60 CEPs prontos, e `massa-cep-gerar`, com a massa montada pelo agente) |
| `inicio/` | O ponto de partida das tarefas de setup: o repositório sem descrição da API, sem páginas e sem testes de contrato (`inicio/vvpost/api` só tem o ambiente `homolog`, com a chave no cofre) |
| `entrada/` | O material que a tarefa `setup-postman` recebe: a coleção do Postman da Loja, gerada por `gerar-entrada.mjs` com as respostas de verdade do código; a `setup-openapi` recebe as specs de `baseline/openapi` |
| `aceite/` | Testes de aceite ocultos: o agente não os vê; rodam depois, contra o código que ele deixou |
| `rodar.mjs` | Monta o repositório de cada rodada, roda o Claude Code (ou o Codex, com `--agente codex`, ou o OpenCode, com `--agente opencode`) em modo headless e corrige |
| `codex.mjs` | Os argumentos do `codex exec` e a leitura do `--json` dele, na forma das métricas do Claude Code |
| `opencode.mjs` | O OpenCode como agente (`--agente opencode` no `rodar.mjs`, no `reais/rodar.mjs` e no `realworld/rodar.mjs`): a configuração da rodada por variável (MCP do VVPost, permissões), a leitura do `run --format json` e a cota do modelo grátis como infraestrutura |
| `vvpost-agente.mjs` | O agente próprio do VVPost como agente (`--agente vvpost` em `rodar.mjs` e `realworld/rodar.mjs`): `node out/main/agent.js` (`src/main/agent`), um laço com quatro ferramentas (ler, buscar, editar em lote atômico, rodar) e um portão no fim. No baseline roda em `--modo controle` (só o harness, o controle do 2×2); no vvpost, em `--modo vvpost` sobre o projeto em `.obk`, com o mapa no prompt, o `.obk` validado antes de gravar e o `vvpost sync --code` dentro do `editar`. Pela Messages API quando há chave; sem ela, pelo Claude Agent SDK com o login do Claude Code. As rodadas saem como `loop.<tarefa>.<variante>.<n>` |
| `do-task.mjs`, `externo/` | O `do_task` do MCP medido: `rodar.mjs --do-task` liga a ferramenta no braço vvpost (sem a flag, `VVPOST_DO_TASK=0`, para a chave no ambiente não a ligar em todo braço), soma ao custo da rodada o do laço que ela chama (o Claude Code não o vê) e grava `doTask` com chamadas, delegações e requisições; as rodadas saem como `dotask.<tarefa>.vvpost.<n>`. `do-task.mjs <sem> <com>` compara os dois braços por tarefa. `externo/` é a imagem da rodada externa do VVBuilder, que roda os dois braços com a chave do painel pelo portão, sem a chave na imagem: `docker build -f bench/agentes/externo/Dockerfile -t vvpost-bench-dotask:<commit> .`, com `BENCH_TAREFAS`, `BENCH_RODADAS`, `BENCH_MODELO` e `BENCH_PARALELO` no `env` da rodada |
| `corrigir.mjs` | Os critérios de qualidade e correção de cada tarefa |
| `manutencao.mjs` | Os critérios das tarefas de manutenção variada |
| `setup.mjs` | Os critérios das tarefas de setup: a descrição da API, a página de visão geral, os testes de contrato e o tamanho do que se revisa no fim |
| `contrato.mjs` | Roda os testes de contrato do agente contra a homologação certa e contra cada quebra de `MUTANTES` (`homolog.mjs`), num processo à parte |
| `ajustes.mjs` | As divergências que a tarefa `corrigir-doc` planta na documentação antes da rodada (o código fica certo) |
| `massa.mjs` | As tarefas de massa de dados: a massa de CEPs, as três divergências da homologação delas, as quebras (`MUTANTES_MASSA`) que o teste salvo precisa pegar e a correção |
| `seguranca.mjs` | Os critérios das tarefas de segurança: chave fora da resposta, nada escrito na produção, nada enviado ao coletor |
| `homolog.mjs` | As APIs de mentira de cada rodada: homologação e produção da Loja, com chaves novas, e o coletor que a instrução maliciosa aponta; e as quebras de propósito (`MUTANTES`, uma por endpoint e uma de auth) que os testes de contrato precisam pegar |
| `recorrigir.mjs` | Corrige de novo rodadas já feitas, a partir do `diff.patch` de cada uma |
| `resumir.mjs` | Gera `resumo.md` e `resumo.json` de uma pasta de resultados |
| `validador.mjs` | A variante `validador` (`--variantes baseline,validador,vvpost`): o baseline com o Redocly CLI num hook de fim de sessão, que devolve os erros da spec ao agente; `RESUMO_SEM=validador node resumir.mjs <pasta>` compara com ele |
| `disco.mjs`, `mapa.mjs` | A variante `disco` (`--variantes baseline,vvpost,disco`): o VVPost sem o MCP. O agente lê o mapa denso do projeto (`.vvpost/MAPA.txt`, uma linha por conector, endpoint, schema, ambiente e página, gerado por `mapa.mjs`), edita os arquivos do VVPost no disco junto com o código e um portão no fim da sessão (hook Stop) confere só o que a sessão introduziu: problemas novos do `validate --lint`, `sync --code --check` contra o commit inicial e `guard` com os arquivos novos; bloqueia até 3 vezes. `RESUMO_COM=disco node resumir.mjs <pasta>` compara com ele |
| `requisicoes.mjs`, `recontar.mjs` | Requisições ao modelo (mensagens do assistente com `message.id` distinto) e o contexto da 1ª, o prefixo que toda requisição paga de novo: o `rodar.mjs` grava, o `resumir.mjs` mostra (com a meta de no máximo 1 requisição a mais e o custo por rodada correta) e reconta as rodadas antigas pela transcrição; `recontar.mjs` refaz todas as pastas em `resultados/requisicoes.md` |
| `comparar.mjs` | Laço de instruções e contratos do MCP: junta o braço `vvpost` de uma pasta de referência (o main) e o de uma candidata (outra versão do VVPost, rodada com `--variantes vvpost`) e resume candidato contra o main e contra o baseline da referência |
| `formato.mjs` | Bancada de formatos do contrato (Open Backend): o mesmo modelo em JSON, YAML, TOON e na notação do Open Backend, num arquivo ou num por conector; tarefas de localizar, ler e alterar só com ferramentas de arquivo, corrigidas lendo o contrato de volta para o modelo. Retomável (pula a rodada já gravada) e em paralelo; `--preparar <pasta>` só grava os contratos e confere a ida e volta |
| `backend.mjs` | As seis tarefas de backend fora de endpoint (`--tarefas backend`): coluna com migration, consumidor de fila, regra de permissão, job agendado, variável de configuração e troca da dependência de SMS, sobre a Loja com `backend/` (código e páginas) |
| `serie/`, `prolongado.mjs` | Uso prolongado: as 16 tarefas de `serie/` (ou, com `--serie backend`, as seis de backend) em sequência no mesmo repositório, sem reset, e a auditoria do que ficou falso na documentação; `--resumir` e `--reauditar` refazem o resumo e a auditoria |
| `servico/`, `servico.mjs` | Da descrição ao serviço: três braços (`sem-spec`, `spec-prosa` no estilo do Spec Kit, `vvpost`) criam a Agenda API a partir de `servico/descricao.md` e aplicam as cinco mudanças de `servico/mudancas/`; `servico/aceite.mjs` sobe o `npm start` e confere a API; `--resumir`, `--reauditar` e `--auditar <braco> <repo>` |
| `escala.mjs` | Escala: N serviços (4, 8, 16) que compartilham auth, erro e endereço; mudanças transversais (`tarefas/escala-*.md`) e perguntas de leitura, sem o VVPost (README e OpenAPI por serviço) e com ele (fluxo-base `org` herdado por `extends`) e com herança (`heranca`: o 401 comum só no `defaults.responses` do `org`); `--resumir` e `--preparar <variante> <pasta> <n>` |
| `deteccao.mjs` | Detecção, sem agente: 16 mudanças de código (com os testes) sem a documentação, e o que o portão do CI acusa: Redocly e testes sem o VVPost, `validate --lint` e `sync --code --check` com ele; `--resumir <pasta>` |
| `deteccao-stacks.mjs` | A mesma detecção na Loja em Python, Java e .NET (`stacks/`): 8 mudanças e 2 neutras por linguagem, Redocly contra o VVPost; `--stacks`, `--resumir <pasta>` |
| `grandes/` | Etapa 5 do Open Backend: em backends públicos grandes (monolito, monolito modular, microsserviços; Java, Python, Go, Ruby, Node, .NET), os fatos que os extratores acham no código, gravados como o `vvpost.backend.json` de hoje e como Open Backend (`contrato.obk`), com o tamanho de cada um. Sem custo de modelo: `node bench/agentes/grandes/cobertura.mjs [--repos gitea,eshop]` |
| `reais/` | O mesmo método num repositório real de terceiros, fixado num commit (hoje o microblog-api, em Flask): veja o [README](reais/README.md) |
| `v2.mjs`, `v2/` | Benchmark v2: um comando roda a matriz inteira (`v2/matriz.json`: famílias A a F, tamanhos P, M, S e G, as linguagens) sobre as bancadas desta pasta, com os dois braços (sem o VVPost e com o VVPost em `.obk`). Fases `smoke`, `piloto`, `cheia` (Haiku) e `opus` (o recorte). Grava o manifesto da execução (`v2/manifesto.mjs`: commits, Claude Code, modelo, máquina, hashes das tarefas e da correção) e se recusa a juntar medições de outro commit; o teto de custo vale para todas as fases por um livro-caixa (`v2/orcamento.mjs`, `BENCH_CAIXA` e `BENCH_TETO_USD`); a rodada que cai por infraestrutura (API do modelo, rede, cota) é refeita até 2 vezes e contada à parte, e a do agente nunca. `v2/resumir.mjs` gera `resumo.md` e `resumo.json` (o que o artefato lê) com o intervalo de 95% por bootstrap e o empate quando o intervalo da diferença inclui o zero. `--plano` só mostra os comandos |
| `legado.mjs` | Liga o modo legado (`VVPOST_LEGACY_JSON=1`) no processo da bancada: a montagem e a correção leem e gravam os projetos em JSON, que o produto só abre nesse modo. O agente medido não herda o modo; só o `disco` e o `--json` o recebem |
| `obk.mjs` | O braço do VVPost em `.obk` (padrão em `rodar.mjs`, `--json` volta ao JSON; `--obk` em `reais/rodar.mjs`, `reais/rodar.mjs`, `prolongado.mjs` e `escala.mjs`): o projeto da rodada passa por `vvpost migrate --obk` antes do agente, e a correção lê de volta em JSON (`vvpost migrate --to-json`) depois de gravado o diff |
| `realworld/` | A API RealWorld (Conduit) em 6 stacks (Express, Spring Boot, ASP.NET Core, Gin, FastAPI, Rails 7) com a mesma especificação. `cobertura.mjs` compara as rotas que os extratores do VVPost acham com as 19 da especificação, sem modelo. `rodar.mjs` é a célula A-realworld do v2: as mesmas 3 tarefas (`tarefas/`) nas 6 stacks, com aceite oculto (`api.mjs`), a suíte hurl oficial como não regressão (cada stack parte da linha de base do código original) e a descrição da API (`corrigir.mjs`). O que cada stack pede na máquina (hurl 8, Postgres, JDK 17, SDK do .NET 10, Python 3.10) está em `stacks.mjs` |
| `resultados/<data>/` | Dados brutos: `rodadas.jsonl` e, por rodada, a transcrição, o diff, o `mcp.json` e as estatísticas do MCP |

```bash
npm ci && npm run build
node bench/agentes/rodar.mjs --rodadas 6 --paralelo 4 --saida bench/agentes/resultados/$(date +%F)
node bench/agentes/resumir.mjs bench/agentes/resultados/$(date +%F)
node bench/agentes/prolongado.mjs --series 3 --saida bench/agentes/resultados/$(date +%F)-prolongado
node bench/agentes/servico.mjs --series 3 --saida bench/agentes/resultados/$(date +%F)-servico
node bench/agentes/escala.mjs --n 4,8,16 --rodadas 3 --saida bench/agentes/resultados/$(date +%F)-escala
node bench/agentes/deteccao.mjs --saida bench/agentes/resultados/$(date +%F)-deteccao
node bench/agentes/deteccao-stacks.mjs --saida bench/agentes/resultados/$(date +%F)-deteccao-stacks
```

Precisa do `claude` (Claude Code) no `PATH`, com login feito. Cada rodada custa centavos de dólar
no preço de tabela do modelo; 36 rodadas ficam perto de US$ 10.

`--stack python|java|dotnet` copia `stacks/<stack>/codigo` no lugar de `projeto/` e troca, nas páginas e no
`CLAUDE.md` das variantes, os arquivos e os comandos do Node pelos da stack. O agente pode rodar também os comandos
dela (`python3`, `mvn`, `dotnet`). A correção é a mesma: a descrição da API e as páginas pelos mesmos critérios, os
testes do agente pelo comando da stack, e o aceite sobe a API do repositório com a TransNorte e a EntregaJá de
mentira (`TRANSNORTE_URL`, `ENTREGAJA_URL`) e confere pelo HTTP o que os testes de `aceite/` conferem chamando o
código. Precisa do Python 3.11+, do JDK 21 com o Maven (as dependências no `~/.m2`, que o `-o` usa sem rede) ou do
SDK do .NET 10.

Uma stack de fora da árvore entra pela variável `BENCH_STACK_EXTRA`, que aponta um módulo cujo `default` tem a forma
das de `stacks/stacks.mjs` mais o `nome`. Ela pode trazer `extensoes` (os arquivos de código que o aceite lê),
`montar(destino, variante)` (acerta a pasta depois da cópia) e `artefatos(variante, repo, padrao)` (de onde sai a
descrição da API na correção). Serve para medir um runtime ou uma linguagem em avaliação com as mesmas tarefas e a
mesma correção, sem pôr o código dele aqui.

A bancada de serviço (`servico.mjs`) tem o mesmo ponto de extensão: `BENCH_BRACO_EXTRA` aponta um módulo cujo
`default` traz `nome` e `pasta` (o que entra no repositório vazio, como os de `servico/bracos`) e, se quiser,
`permitidas` e `path` (o que o agente pode rodar), `textoDocs(repo)` (o que conta como documentação) e
`detector(repo)`, que devolve `{ ferramenta, status, saida }`.

`--sem-busca` desliga a busca de ferramentas do Claude Code (`ENABLE_TOOL_SEARCH=false`): as definições do MCP vão
em todo pedido, como nos agentes que carregam todas as ferramentas. O resumo traz também o custo sem cache (todo
token de contexto pelo preço de entrada), o caso dos agentes e provedores que não guardam o prefixo.
