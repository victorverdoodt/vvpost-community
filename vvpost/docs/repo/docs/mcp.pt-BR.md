<!-- vvpost:translation-of 38aa3cb280e8 -->
[English](mcp.md) · **Português**

# Servidor MCP do VVPost

O VVPost expõe o workspace para agentes de IA (Claude Code, Cursor, GitHub Copilot) pelo
[Model Context Protocol](https://modelcontextprotocol.io), sobre `stdio` ou HTTP (Streamable HTTP
e o SSE antigo). A IA lê o catálogo de APIs, roda testes pelo motor do VVPost e edita o projeto
(conectores, endpoints, cenários, ambientes, fluxos e documentação), mas nenhuma credencial real
chega a ela pelo servidor nem é gravada por ela: tudo o que sai passa pelo **Secret Sanitizer**
([modelo de segurança](security-model.pt-BR.md), que explica também a diferença entre ler e usar um segredo).

As ferramentas foram desenhadas para o agente, não adaptadas para ele: seguem um
[contrato](#contrato-para-agentes) de versões, erros acionáveis e escritas atômicas, e levam a
documentação junto quando o agente muda o código ([código e documentação juntos](#código-e-documentação-juntos)).

O VVPost não traz modelo próprio: quem escreve é o agente que você liga, e qualquer cliente que fale
MCP serve. O servidor dá a ele a estrutura, as regras e as conferências do projeto.

## Ferramentas

| Ferramenta | O que faz |
| --- | --- |
| `list_projects` | Os [projetos do workspace](git-workspace.pt-BR.md#projetos) e em qual a sessão está (`current`). `open: "<id>"` abre um projeto na sessão: as ferramentas chamadas sem `project` passam a ir para ele, então o agente navega entre os projetos sozinho, e o seletor de projeto do app troca junto (o servidor MCP do app não reinicia, e o agente não perde a sessão). `"/"` é o Compartilhado (a raiz do workspace, que todos os projetos herdam), também num servidor aberto dentro de um projeto. `project: "<id>"` em qualquer ferramenta lê, edita ou roda naquele projeto só naquela chamada. Sem nenhum dos dois, vale a pasta em que o servidor abriu, ou o `--project` dele; no servidor do app, o projeto aberto na janela. Um [projeto de referência](git-workspace.pt-BR.md#projeto-de-referência) lê o catálogo de outro repositório, só para leitura. |
| `get_api_catalog` | Sem argumentos: os conectores (herança `extends` resolvida, com a cadeia em `chain`), a hierarquia em `tree` (cada conector sob o pai), endpoints, ambientes e fluxos. Com `connectorId`: o detalhe do conector, com headers efetivos e a origem de cada um, auth, `bodySchema` e campos de cada endpoint, corpo padrão, cenários com asserções e a documentação Markdown. As páginas de `docs/` que citam o id do conector vêm em `docs.pages` (até 10), porque regras como códigos de erro ou limites muitas vezes só existem na prosa. |
| `execute_dry_run` | Roda requisições pelo dispatcher, pela herança e pela auth headless do VVPost, sem gravar nada (nem histórico, nem arquivos). Sem `request`: os cenários declarados do conector (filtros `endpointId`, `scenarioIds` e `filter`) em um ou mais `environmentIds`, com o mesmo resultado da matriz de cenários: o cenário que passou volta numa linha (endpoint, cenário, status e os nomes capturados) e o detalhe vem só das falhas, ou de todos com `detail: true` (ou só de alguns com `detail: ["<endpoint>/<cenário>"]`). Uma falha sem detalhe traz só as asserções que falharam, o status e o corpo, sem id da requisição, headers da resposta nem auth. Na mesma sessão, o cenário que já passava e continua passando fica de fora e é contado em `unchangedPassed`, e o que passou a passar vem em `fixed`: o agente corrige e roda de novo sem reler o que não mudou. O `filter` escolhe e tira por [tags](tests.pt-BR.md#grupos-e-filtros) como o `vvpost run` (`tags`, `excludeTags`, `skip` e `expression`, a do `--filter`), e o que ele tirou vem em `excluded`; o `get_api_catalog` lista as tags em uso em `testTags`. `profile` roda os cenários com um [perfil de execução](tests.pt-BR.md#perfis-de-execução) (os ambientes, o filtro, a massa e as vars dele, com o `filter` valendo junto com o do perfil); não vai com `request` nem `requests`, e o `get_api_catalog` lista os perfis em `profiles`. `baseline: "last"` compara com a última execução igual no Histórico (o mesmo perfil, ou o mesmo conector nos mesmos ambientes) e devolve `comparison` com `regressions` (a chave do teste e o motivo) e `fixed` ([histórico comparado](tests.pt-BR.md#histórico-comparado-e-regressões)). Com `request`: um endpoint (`request.endpointId` aceita `"<conector>.<endpoint>"` ou o id do endpoint quando ele é único, sem `connectorId`) com `overrides` (`body`, `headers`, `query`, `pathParams`) e `assertions` opcionais; `select` (`"pedidos[].id"`, `"pedidos[].status"`) devolve só esses campos do corpo JSON, até 20 mil caracteres em vez do começo de 4 mil, e é o jeito de consultar um dado da API sem `curl` nem script. Quando a lista é paginada (parâmetro de query `offset`, `skip` ou `page` e, na resposta, um `total`, o número de páginas ou o `limit` da página) e o agente não escolheu a página, o VVPost segue as páginas até o fim e a lista vem inteira, com `pages` (no máximo 51 páginas). `aggregate` faz a conta no VVPost, e não no modelo: `{"from": "pedidos[]", "filter": {"status": "cancelado"}, "groupBy": "motivoCancelamento", "sum": ["totalCentavos"]}` devolve `rows` (as linhas lidas), `matched` (as que passaram no `filter`: um valor, uma lista, que é "qualquer um", ou operadores como `{"totalCentavos": {"gte": 1000}}`, com `equals`, `ne`, `in`, `notIn`, `gt`, `gte`, `lt`, `lte`, `contains`, `icontains` (sem diferenciar maiúsculas) e `exists`), `count` e, por campo, `sum`, `min`, `max`, `avg` e `distinct`, com `groups` pelo `groupBy` (os 100 maiores, o resto em `moreGroups`). Sem `from`, a conta é sobre a própria resposta: a lista, ou o objeto como uma linha (num lote de `GET /pedidos/{id}`, cada resposta é uma linha). Texto de número (`"12.50"`) entra na conta; o que não é número fica em `notNumeric`. Com `aggregate` e sem `select`, o corpo não volta. A resposta paginada é seguida até a última página, como no `select`, e a conta é sobre todas (`responses`). A conta roda sobre a resposta mascarada: agrupar, contar distintos ou filtrar por um campo com dado pessoal ou segredo é recusado em `aggregateError`, porque todos os valores viraram o mesmo marcador. No lote, o `aggregate` de um item soma as respostas dele (as páginas de uma massa, por exemplo; com `where`, só as que batem) e volta em `aggregate`, uma conta por ambiente, com `responses` e, em `leftOut`, as que ficaram fora da conta e o motivo. Resposta de erro (status fora de 2xx) não entra na conta. **Lote:** `requests` (várias requisições numa chamada, de um endpoint ou de vários, cada uma com `id`, `capture` e `dependsOn` para outros ids, opcionais; `endpointId` como `"<conector>.<endpoint>"` dá o `connectorId`), `data` (uma massa: lista de objetos ou o caminho de um CSV ou JSON do projeto; o lote roda uma vez por linha, com as colunas em `{{coluna}}`), `concurrency` (padrão 4, até 16, por ambiente: cada ambiente tem a própria fila, e o limite de 4 ao mesmo tempo do servidor também vale por ambiente) e `stopOnFailure` (não começa nada novo depois do primeiro item que não passa; as requisições já enviadas terminam normalmente, porque requisição enviada não se desfaz, e o que nem começou volta em `skipped`, com `stoppedOnFailure`). É validação funcional de muitos casos de uma vez, não teste de carga. Cada linha e cada ambiente têm as próprias variáveis, capturas e token: um login que usa coluna da massa ganha um token por linha, e um 401 renova o token uma vez só para todas as requisições que esperavam. 429, ou 503 com `Retry-After`, é repetido até 3 vezes, esperando o que a API pede (no máximo 30 s; `retried` conta). O lote tem 10 minutos: passou disso, o que está em voo é cancelado (`aborted`), o resto volta em `skipped` e o resumo traz `timedOut`; cancelar a chamada faz o mesmo, com `canceled`. O lote volta como resumo, sem as respostas: `totals`, a contagem por `status`, `latencyMs` (`n`, p50, p95, máximo: só as execuções que tiveram resposta HTTP, inclusive as que falharam numa asserção, na última tentativa; erro de rede, abortadas e puladas não entram) e `failures` agrupadas pelo motivo (item, quantas, as iterações e o começo de um corpo mascarado). Sem `where`, os itens que têm `select` voltam em `rows` com os campos escolhidos: um lote de `requests` com `select` sonda vários endpoints numa chamada. `where` (asserções) é uma condição sobre cada resposta: `rows` traz só as execuções que batem (até 100, com `moreRows` para o resto, e até 2 mil caracteres de valores por linha), com os campos do `select` e, com arquivo, os valores da linha; o agente procura algo na massa inteira sem ler cada resposta. `where` e `assertions` veem a resposta mascarada, como o agente: um campo com segredo ou dado pessoal (CPF, e-mail, token) já está trocado pela máscara e não dá para filtrar pelo valor; `capture` lê a resposta original, e uma captura com nome ou campo sensível (`token`, `password`, `authorization`...) é encadeada nas próximas requisições sem nunca aparecer no resultado, no Histórico nem em mensagem de erro. Coluna da massa não pode ter o nome de variável do ambiente nem de segredo; o arquivo tem no máximo 5 MB e 5 mil linhas; `requests` × `environmentIds` × linhas conta no orçamento da chamada. O lote entra no Histórico como uma execução do agente. `baseUrl` aponta o conector para uma API subida na máquina (`http://localhost:3000`; só localhost, 127.0.0.1 ou ::1), para rodar os cenários contra o código antes do merge: o teste unitário não passa pelo servidor HTTP, e header duplicado ou status trocado só aparecem ali. `startApi: true` faz isso na mesma chamada: roda o `npm start` do repositório numa porta livre (em `PORT`), roda contra ela e para, com `localApi` no resultado. As dependências da API (os conectores do catálogo que não são o código do repositório) respondem pelo [mock](mock.pt-BR.md), com os exemplos delas, quando o código lê o endereço de uma variável de ambiente (a da linha com o host da `baseUrl`, a da variável da `baseUrl` ou `<CONECTOR>_URL`): a API sobe sem rede e sem chave de terceiro, e `localApi.dependenciesOnMock` diz quais. Quando o `edit_project` muda o contrato de um conector cujas rotas estão no código do repositório, o `review` traz `runAgainstCode` com essa chamada pronta (`startApi: true`), e em `untested` as respostas que o lote mudou sem cenário que confira o status delas. Com uma tag no Git, o `review` traz também `breaking`: as quebras de contrato desde a última tag que nenhuma página registra, com o `{{> changes <tag>}}` sugerido. `variableAliases` (`{"LOJA_API_KEY": "LOJA_APIKEY"}`, também no `execute_flow`) cobre a variável que a auth ou a configuração do conector cita e o ambiente escolhido não tem com outra variável do mesmo ambiente, só naquela chamada: nada é gravado, o valor não passa pelo agente, o apelido vira segredo como o original (overrides continuam sem poder citá-lo) e o resultado traz `variableAliases` e uma nota dizendo para corrigir o nome no conector ou no ambiente. A variável que falta com um nome parecido no ambiente volta com `variableAliasesHint`. Um conector, endpoint ou ambiente que não existe volta com os ids certos no `hint`. `plan: true` só monta as requisições, sem enviar, e mostra para onde vai o pedido de token ou de login (`tokenUrl`/`loginUrl` resolvidos, com uma nota quando o caminho relativo junta com uma `baseUrl` que tem caminho), além de `dependsOn` e `capture` dos cenários. Um resultado que casa uma [dica viva](tests.pt-BR.md#dicas-vivas) traz `hints` (título, seção e linha da tabela); a prévia, sanitizada e cortada em 600 caracteres, vem só na primeira vez que a mesma dica aparece na chamada. |
| `execute_flow` | Roda um fluxo do workspace pelo Context Engine (herança e auth dos conectores), sem gravar nada, e devolve cada nó: status, erro, requisição montada, status HTTP, saída (`$nodes.<nome>.data`, cortada em 4000 caracteres depois de sanitizada) e os logs dos nós Python. A URL da requisição vem inteira, com a baseUrl do conector e as variáveis comuns do ambiente (segredos como `[REDACTED_SECRET]`), e um nó com polling traz `attempts`. `plan: true` só lista os nós (com a espera e as asserções) e as requisições (com o polling). Antes de rodar, um nó com polling conta como uma requisição; durante a execução, cada tentativa gasta o orçamento da chamada (200 requisições, `--max-requests` muda). Um fluxo com casos (`cases`) roda uma vez por caso, ou só o `caseId` ou os casos que passam no `filter` (o mesmo do `execute_dry_run`), e cada caso traz o que não valeu (`case.failures`). `profile` aplica um [perfil de execução](tests.pt-BR.md#perfis-de-execução) (filtro e vars; com mais de um ambiente no perfil, `environmentId` escolhe um). `baseline: "last"` compara cada caso com a execução anterior dele no Histórico e devolve `comparison` (`regressions`, `fixed`). Os fluxos do `dependsOn` rodam antes, no mesmo ambiente, e vêm resumidos em `dependencies`; se um deles não passar, o fluxo volta com `skipped` (`DEPENDENCY_FAILED`) e sem nós, e `plan: true` mostra o que rodaria antes em `runsFirst` ([ordem entre fluxos](flows.pt-BR.md#ordem-entre-fluxos)). Um nó com erro que casa uma [dica viva](tests.pt-BR.md#dicas-vivas) traz `hints`. Nós de plugin não rodam pelo MCP. |
| `validate_body` | Confere um corpo com o `bodySchema` do endpoint, sem enviar nada. |
| `get_source` | Um documento como está no arquivo, sem a herança aplicada: `connector` (com endpoints e cenários), `environment`, `flow`, `doc` (o `.connector.vvpost.md`, ou o `.flow.vvpost.md` de um fluxo-base) ou `page` (uma página `.md` do workspace, ou só uma seção dela com o id `docs/x.md#âncora` que o `search_docs` devolve: a seção com as subseções, a linha em que começa e a `version` para o `write_docs_page`). Sem id, `flow` lista os fluxos. Um conector guardado como [fluxo-base](flows.pt-BR.md#herança-entre-fluxos) vem com `flows` (o arquivo da base e o de cada endpoint) e `versions`, e um fluxo que é base ou endpoint vem com `is` (`{connector, endpoint?}`). Com `endpoint`, só esse endpoint vem inteiro (os outros em `otherEndpoints`). Um `doc` acima de 30 mil caracteres vem em trechos: `truncated.next.offset` diz de onde pedir o resto (`offset`). |
| `get_schema` | O JSON Schema v1 de `connector`, `environment`, `flow`, `bundle` (o pacote de importação e exportação) ou `docs` (o modelo `vvpost.docs.json`), sem as descrições (cerca de metade do tamanho); `full: true` traz o schema inteiro. |
| `edit_project` | Lote atômico de operações sobre o projeto (abaixo). `dryRun: true` só valida e lista os arquivos que mudariam. Um lote grande volta com as mudanças contadas por pasta e a lista de arquivos, em vez de uma linha por mudança. Um lote recusado também volta com `planId`: o agente manda só o conserto, `{ planId, fix: [{ at: <índice>, op: {...} }] }` (`op: null` tira), em vez do lote inteiro de novo. A descrição cita o nome de todas as ops e o formato só das comuns; `{ help: ["<op>"] }` devolve os campos de qualquer op sem gravar, e o erro de validação traz o formato da op que falhou (`formats`). |
| `import_postman` | Converte uma coleção do Postman (e ambientes) em operações de `edit_project`; com `apply: true` grava direto. `collection` aceita o JSON ou o caminho (ou URL) do arquivo, para o agente não ler a coleção no contexto. |
| `export_project` | Pacote do VVPost (`bundle.json`) do projeto inteiro ou de uma seleção (`connectors`, `endpoints` como `"conector/endpoint"`, `environments`, `flows`, `scenarios`, `docs`). Com `format: "postman"`, devolve a coleção v2.1 em `collection` e os ambientes do Postman em `environments`; com `format: "openapi"`, a spec 3.1 em `spec` ([formatos](import-export.pt-BR.md#exportar-para-o-postman-e-openapi)). Com `format: "zip"`, grava a pasta do projeto (ou, com `scope: "workspace"`, o workspace inteiro) num `.vvpost.zip` dentro do projeto (`out`, padrão `dist/<pasta>.vvpost.zip`) ([zip](import-export.pt-BR.md#workspace-ou-projeto-em-zip-vvpostzip)). Nenhum valor de segredo sai (a auth vai como variáveis `{{VAR}}`); a exportação é recusada se algum escaparia. |
| `import_bundle` | Importa um pacote do VVPost pelo mesmo plano da revisão do app: `adjustments`, `conflicts`, `environmentConflicts` e `flowConflicts` (`merge`, `rename`, `replace`). Sem `apply`, mostra o plano, os arquivos que mudariam e as operações; com `apply: true`, grava. Com `archive` (um `.vvpost.zip` dentro do projeto), o zip entra como projeto novo (`as`, `name`), e os conectores com credencial e os fluxos com código dele ficam aguardando revisão. |
| `import_openapi` | Importa ou reimporta uma spec OpenAPI 3.x/Swagger 2.0 de `location`, ou várias de uma vez em `locations` (cada uma URL, caminho dentro do projeto ou, com `--repo`, dentro do repositório de código, como `../entrada/loja.yaml`), ou a `spec` mandada pela IA (sem `location`, importa sem vínculo com arquivo), pelo mesmo plano da revisão do app. O caminho vale a partir da pasta do projeto ou da raiz do repositório (`entrada/loja.yaml`). `detach: true` grava os conectores sem o vínculo com o arquivo de origem, para spec que não vai ser reimportada dali. Um servidor da spec que é uma variável (`{{LOJA_URL}}` ou `{{LOJA_URL}}/v1`) vira a URL base como está. Com endpoints novos gravados, a resposta traz em `scenarios` o formato de um cenário, para o próximo passo. `derive: "<ambiente>"` monta os cenários que só a spec permite afirmar (sucesso contra o exemplo documentado, campo obrigatório ausente esperando o 400/422 documentado, id inexistente esperando o 404 documentado e o encadeamento criar → ler por capture), roda no ambiente e grava só os que passam: `derived.written`, `derived.failed` (a API diverge da spec, ou o caso precisa de massa que a spec não dá) e `derived.gaps` (status documentados ainda sem caso, fora 401/403 e 5xx), que é o que falta escrever. A expectativa vem sempre da spec, nunca do que a API respondeu. Quando o ambiente já tem a credencial com outro nome (`LOJA_API_KEY` para a spec "Loja API"), a auth importada cita a dele e a resposta diz em `credentialsFromEnvironment` (o mesmo para a URL base, `LOJA_URL`, em `baseUrlFromEnvironment`; só variável com o prefixo do próprio serviço, para a chave de uma API nunca ir para o host de outra). Conector que não roda no ambiente (falta variável ou credencial) volta em `derived.skipped`, sem falhas nem gaps; o `import_postman` aceita `derive` e faz o mesmo; como a coleção não traz schema, o sucesso confere o formato do corpo salvo (`matchesSchema` com os campos presentes, até três níveis; campo a mais não falha), e sai sem ele quando a API não manda um campo do exemplo. Na reimportação, cada conector traz `specSync` (atualizado, em conflito, fora da spec) e `syncDecisions` (`spec` ou `keep` por `<conector>/<endpoint>`) decide. Sem `apply`, mostra o plano; com `apply: true`, grava. |
| `sync_openapi` | A [spec OpenAPI do código como fonte do contrato](openapi-sync.pt-BR.md): relê a spec de cada conector vinculado e devolve, por spec, o drift (endpoints `new`, `updated`, `conflict`, `edited`, `linked` e `removed`, com os campos que diferem e o que depende de um removido; schemas; `onlyInProject`) e as quebras (`breaks`: o que a validação acusaria depois do sync), mais `inSync`. A spec ganha nos campos de contrato; cenários, exemplos, docs, fluxos, ambientes e a config do conector ficam. Sem `apply`, só relata; com `apply: true`, grava. `link` com `connector` vincula um conector feito à mão; `prune` apaga o que saiu da spec; `keepEdits` mantém as edições do projeto. |
| `sync_code` | Um passo depois de mudar o código ([Um passo só](openapi-sync.pt-BR.md#um-passo-só)): roda o comando que regenera cada spec vinculada (`source.command`), troca nos fluxos, exemplos e páginas o campo renomeado na spec, aplica a spec no catálogo e faz o [sync pelo diff](documentation.pt-BR.md#sync-pelo-diff-do-código) (diff do Git desde o último sync concluído, ou o `HEAD`; `since` escolhe outra base), trocando nas páginas e diagramas o nome que mudou. Devolve o que fez (`regenerated`, `renamed`, `spec`, `applied`) e em `pending` só o que sobrou, com arquivo e linha; `pending` vazio quer dizer que não há o que conferir. `apply: false` só relata (e não roda comando); `done: true` marca a documentação em dia. `create` cria a API nova **código primeiro** (receita `criar-servico`): `create: "<conector>"` ou `{ connector, baseUrl?, requests? }`. As rotas que os extratores leem e o catálogo não tem viram endpoints do conector (criado com a URL do ambiente, a única variável com URL), a API do repositório sobe numa porta livre (`npm start`, como o `startApi`) e cada rota nova é chamada uma vez: a resposta vira exemplo com o formato do corpo, e o pedido que dá erro sem estado (corpo vazio, id que não existe) vira cenário; o corpo de um pedido que só dá certo com dados (o POST que cria) vem em `requests` (`{ "POST /consultas": { body } }`), e o id que ele cria alimenta as rotas com parâmetro. O código de erro que o handler devolve e a sondagem não provocou (o 409 de horário ocupado) vira exemplo com o status da mesma linha do código. A página-fonte do documento ganha a seção que cita os endpoints (`{{> endpoint}}`), os códigos de erro (`{{> facts error}}`) e a configuração (`{{> facts config}}`); a resposta traz em `created` o que entrou e, em `pending`, o que sobrou. No terminal, `vvpost sync --create <conector>`. |
| `backend_contract` | O contrato do backend em lote, como o `vvpost backend` do terminal: `action: "init"` grava o `contrato.obk` com os fatos do código (`kinds` escolhe os tipos; `force` grava de novo), `"sync"` atualiza os objetos extraídos, acrescenta os novos e renomeia os que mudaram sem tocar no que foi escrito à mão, `"migrate"` passa o `vvpost.backend.json` de antes para `.obk` e `"project"` troca os conectores, fluxos, ambientes e schemas em JSON pelo par `.obk` (o `vvpost migrate --obk`). `check: true` só relata (no `sync`, `behind: true` quando o contrato está atrás do código). Com a documentação num [repositório separado](documentation.pt-BR.md#documentação-num-repositório-separado-do-código), lê o código do `code.root`. Objeto a objeto, `edit_project` com `upsertBackend`. |
| `vvpost_cli` | O mesmo comando do terminal, no processo do MCP, para o que não tem ferramenta própria: `docs coverage`, `docs files`, `docs asyncapi`, `docs translated`, `docs agents`, `docs skills`, `validate`, `guard`, `migrate` e `report`. `args` como no terminal (`["docs", "coverage", "--json", "-"]`), sem `--workspace` (vale o projeto da sessão); a saída JSON volta em `json`, o resto em `stdout`/`stderr`, com o `exitCode`. Com o servidor em `--no-write`, só roda o que lê (`--check`, `--dry-run`, cobertura, validate). Arquivo de saída só dentro do projeto ou do repositório. Todo comando do `vvpost` tem uma ferramenta do MCP que faz o mesmo ou, para o que é da pessoa (`mock`, `connect`, `secrets`, `login`, `plugin`), o porquê; o teste `cli-mcp-paridade` falha quando um comando novo do terminal não tem caminho pelo MCP, e o `cli-app-paridade` faz o mesmo com a interface (`CLI_APP_PARITY`: o método da tela ou o porquê de ficar no terminal, hoje só `plugin`, `release` e `secrets engine-token`). |
| `import_collection` | Importa uma exportação do Insomnia, uma coleção do Bruno (pasta, `.bru` ou JSON), um HAR ou um WSDL de `location` (URL, ou arquivo ou pasta dentro do projeto) ou do `content` mandado pela IA (com `file` dizendo o nome), pelo mesmo plano da revisão do app; `adjustments`, `conflicts` e `environmentConflicts` como no `import_bundle`. Sem `apply`, mostra o plano; com `apply: true`, grava. Segredos ficam pendentes para o usuário. |
| `generate_data` | A massa de um campo do corpo (`field`: `cep` ou `entrega.cep`) pelo schema do catálogo: parte de um valor de exemplo (o corpo do endpoint, o `example` ou o `default` do schema, ou o `seed`), gera variações de borda (vazio, curto, longo, letra no lugar de dígito, espaços, sem separador, limites) e marca cada uma `valido` pelo schema do campo, nunca pela resposta da API. `expect: { valid, invalid }` põe a coluna `esperado` por classe, e `file` grava o CSV no projeto para o `data` de um cenário. |
| `lint_project` | O [lint](lint.pt-BR.md) do projeto: as regras do ruleset do time (`.vvpost/ruleset.yaml`, formato do Spectral) ou do `vvpost:recommended`, e as de OpenAPI quando o ruleset pede. Cada achado tem `code` (a regra), `severity`, `file`, `line`, `where` e `hint` de como corrigir. `severity` (o nível mínimo), `file` (arquivo ou pasta) e `code` filtram; `limit` vai até 200. |
| `get_brand` | Os tokens da [marca](brand.pt-BR.md) de `brand/*.tokens.json`, já resolvidos, uma linha por token (`color.primary=#bd948a (theme.palette.primary.main)`), no modo pedido (`mode`), de um grupo (`group`) e com a descrição de uso (`withDescriptions`). Traz também os pares de contraste que não passam. É o que o agente lê antes de mexer em tela, CSS ou tema: a marca da VV inteira cabe em uns 150 tokens. |
| `query_database` | Uma consulta salva ou um SQL no banco de um conector, com a senha do cofre: só lê por padrão, escrever pede `plan: true` e o `confirmWrite` dele, produção só monta. Veja [Bancos de dados](databases.pt-BR.md#pelo-agente-mcp). |
| `app_settings` | Só no servidor do app (barra de status), para a central e outros agentes: lista as configurações do app com o valor de agora (histórico, servidor de mock, servidor de webhooks) e grava uma, pelo mesmo caminho da tela de Configurações (objeto é mesclado). As do cliente HTTP (proxy, TLS) e as credenciais ficam com a pessoa. |
| `search_plugins` | Busca nas fontes ligadas do [catálogo de plugins](plugins.pt-BR.md#explorar-o-catálogo-de-plugins) (Comunidade e índices privados) por nome, resumo e o que o plugin traz: id, resumo, fonte, versão, a rede e as credenciais que pede e o comando `vvpost plugin install`. Nunca instala: só pessoas instalam plugins, depois de ver as permissões. |
| `install_plugins` | Uma lista de plugins do catálogo de uma vez (`plugins: ["vvpost-vvbuilder", "vvpost-vvbuilder-codex"]`, ou `id@versão`), como o setup da CLI do agente. Quem instala continua sendo a pessoa: no servidor do app, ela vê cada plugin com a assinatura e a rede que pede num diálogo do VVPost e escolhe, como no Claude Code: instalar só desta vez, liberar nesta conversa (até fechar o VVPost; a central passa a conversa dela na URL, outro cliente vale pelo `Mcp-Session-Id`) ou liberar sempre; liberado, os próximos pedidos não perguntam, e a tela MCP & IA volta a perguntar. Nenhuma ferramenta muda essa liberação. No `vvpost-mcp`, a resposta traz a prévia de cada um e o comando `vvpost plugin install` para ela rodar. Com `login: true`, o worker passa a usar o login desta máquina das CLIs de agente que os plugins trazem. Com um plugin falho na prévia, nada é instalado. |
| `<namespace>_<comando>` | As ações dos plugins ligados ([comandos de plugin](plugins.pt-BR.md#comandos-na-cli-e-ferramentas-no-mcp)), como `vvbuilder_jobs`: só entram as que o plugin libera ao agente, as de escrita somem com `--read-only`/`--no-write`, as destrutivas vão marcadas para o cliente pedir confirmação, e nenhuma roda em ambiente protegido nem fora do `--allow-env`. Um plugin com [página com containers](plugins.pt-BR.md#contêineres-na-máquina-containers) ganha também `<namespace>_containers_status`, só leitura. `--tools plugins` traz todas. |
| `list_webhook_events` | Com o [servidor de webhooks](webhooks.pt-BR.md) ligado (no app ou com `--webhooks`): a URL, os hooks e os eventos recebidos, do mais novo ao mais antigo, com hook, status, assinatura e disparo. `hook` filtra, `afterId` traz só os novos e `limit` vai até 100. |
| `get_webhook_event` | Um evento inteiro: query, headers e corpo (cortado em 4000 caracteres), sanitizados. |
| `generate_docs` | Documentação rica em Markdown (a mesma do app e do `vvpost docs`): sem argumentos, o projeto; com `connector`, `endpoint` e `scenario`, o conector, o endpoint ou a request. Herança efetiva com origem, auth, schemas, exemplos, cenários, fluxos e diagramas Mermaid; segredos só pelo nome. Sem argumentos, havendo documento do projeto, devolve o documento montado (`generated: true` traz a referência gerada). `lang` monta num [idioma traduzido](documentation.pt-BR.md#documentação-em-mais-de-um-idioma), listando em `untranslated` o que entrou no nativo. |
| `get_docs_project` | O [documento do projeto](documentation.pt-BR.md): o modelo `vvpost.docs.json`, o documento-fonte, as diretivas em uso, os Markdown e seções que dá para incluir, as imagens e os diagnósticos por linha. A referência completa das diretivas (com `hideParts`, o que o `hide=` deixa de fora de um trecho) e os modelos de documentação vêm com `reference: true`, ou sozinhos quando o projeto ainda não tem documento. Um documento-fonte acima de 30 mil caracteres vem em trechos (`sourceTruncated.next.offset` e o argumento `offset`). Com traduções, `languages` e `translations` (cada uma com `stale` quando a nativa mudou depois). |
| `save_docs_project` | Grava o modelo e o documento-fonte; `template` começa de um modelo (ex.: `builtin:c4`), `dryRun: true` só monta e devolve os diagnósticos. |
| `write_docs_page` | Escreve uma página em `docs/` (visão geral, arquitetura, guias) para incluir no documento com `{{> include}}`, ou um diagrama `docs/diagramas/*.mmd` para `{{> diagram}}`; `markdown: ""` apaga. `lang` grava a tradução de `file` (`docs/guia.en.md`), marcada em dia com a nativa; gravar uma página nativa com traduções devolve `staleTranslations`. |
| `fix_diagrams` | Corrige os diagramas de arquitetura que divergem do catálogo ([C4 que não envelhece](documentation.pt-BR.md#correção-automática)): acrescenta o conector ou fluxo que falta e a relação de um fluxo, tira o elemento de algo removido e a relação que o fluxo não faz mais. Sem `apply`, devolve o plano; `codes` e `file` filtram. |
| `save_docs_template` | Salva o modelo e o documento atuais (ou os mandados) como modelo do projeto em `docs/templates/`. Na raiz de um workspace com projetos, o modelo é do Compartilhado e aparece em todos os projetos com `origin: "shared"`. |
| `export_docs` | Grava a documentação num arquivo dentro do projeto (padrão `docs/export/<projeto>.pdf`): `format: "pdf"` imprime como o "Exportar PDF" do app, com a capa, o logo, as cores, o cabeçalho e o rodapé do modelo e os diagramas desenhados; `format: "md"` grava o Markdown; `format: "site"` grava o site HTML estático do `vvpost docs export` numa pasta (padrão `dist/site`), com a página Mudanças (`label`, `target`, `force`; [Enviar para…](publish.pt-BR.md#pelo-agente-mcp)). Devolve só o caminho, o tamanho e as páginas. Para conferir o PDF sem abrir no navegador, `pages` (`"1-3,7"`, `"5-"` ou o título de uma seção do sumário do PDF) devolve essas páginas na mesma chamada, da mesma impressão: `as: ["png"]` (padrão) como imagens do MCP no tamanho e na proporção reais da página (`dpi`, padrão 96; 72 = os pontos do PDF), `"text"` com as linhas da página e `"html"` com a página no tamanho dela em pontos e cada linha na posição e no tamanho de fonte (o que caiu no rodapé, o que encostou na margem). Até 8 páginas com imagem por chamada, 40 só com texto ou HTML; o resto volta em `omitted`. Título de seção que não bate devolve o sumário do PDF. Com traduções, `pdf` e `md` gravam um arquivo por idioma (`<projeto>.en.pdf`, em `translations`) e o site põe cada idioma em `/<idioma>/`. O PDF abre o executável do VVPost em modo de impressão (no código-fonte, o Electron do `node_modules` com o `out/` do build; `VVPOST_ELECTRON` troca o executável; sem o binário do Electron baixado, o `export_docs` falha na hora pedindo o `npx install-electron`, sem tentar baixar). |
| `create_project` | Cria um [projeto no workspace](git-workspace.pt-BR.md#projetos), como o "Novo projeto…" do app. Repetir com o mesmo nome devolve `existed: true` sem mudar nada. |
| `upload_file` | Recebe um arquivo de qualquer tipo em partes base64 (`{upload?, name, base64, part, total_parts, sha256?}`) para o `start_project`: a primeira parte sem `upload` abre a sessão; partes fora de ordem e repetidas são aceitas. Até 3 MiB por parte decodificada (mande ~2 MiB: o corpo do MCP para em 4 MB), 50 MiB por arquivo, 200 MiB e 200 arquivos por sessão, que expira em 2 h sem uso. Os arquivos ficam numa pasta de trabalho do app (`<userData>/mcp-uploads`), nunca no workspace. |
| `start_project` | Cria o projeto com Git próprio (`git: "new"`, o padrão) ou usa o que tem esse nome, grava os arquivos de contexto em `<projeto>/contexto/` (`{upload, name?}` do `upload_file` ou `{path, text}`), extrai o `.zip` numa subpasta com o nome dele pelo mesmo leitor seguro dos pacotes de plugin (sem caminho absoluto, `..`, links nem duplicados; 5.000 arquivos e 256 MiB descomprimidos), nunca sobrescreve um arquivo e commita só esses arquivos ("Contexto inicial do projeto", depois "Contexto: N arquivos"). A resposta manda abrir o job principal com `vvbuilder_start_project { project_name, text }`. |
| `view_result` | Só no servidor do app, com o plugin `vvpost-vvbuilder`: o que uma execução entregue do VVBuilder muda contra a branch atual da pasta de onde o pedido saiu, com o diff, sem mudar nada ([O resultado do VVBuilder](#o-resultado-do-vvbuilder)). |
| `merge_result` | Junta a entrega de uma execução na branch atual, como o **Trazer para o projeto** do balão; pede a aprovação da pessoa na conversa, a menos que ela tenha ligado **Juntar sozinho**. |
| `restore_files` | Copia só alguns arquivos da entrega de uma execução para a pasta, sem trocar de branch nem commitar. |
| `search_docs` | [Busca](#buscar-na-documentação-e-no-catálogo) por relevância nas seções das páginas, nos endpoints, schemas, conectores e fluxos do catálogo e nos fatos do código (tabelas, migrations, jobs, filas, configuração), tudo local e sem modelo (a menos que a busca por sentido esteja instalada): `id`, `title`, a linha e o `snippet` que casa, do mais pertinente ao menos, e em `related` o que está ligado a eles. Com `focus` (ids, páginas ou rotas) no lugar de `query`, o mapa do que está perto desses objetos, até `budget` caracteres. |
| `find_references` | Onde um ou mais termos aparecem no projeto: páginas e diagramas da documentação, documento do projeto, docs dos conectores e os campos (ids, nomes, descrições, URLs) de fluxos e conectores, com arquivo, linha ou caminho do campo e o trecho (os 20 primeiros; o resto vem em `more`, só o arquivo e as linhas). Sem diferenciar maiúsculas nem acentos. Para usar antes de apagar ou renomear algo e para conferir, depois, que nada ficou para trás. Também procura no contrato do backend (`contrato.obk`, `backend/*.obk`); um objeto do contrato com o nome exato vem em `contract.objects`, com a op `renameBackend` pronta, porque o `replace_references` não troca o contrato (ele também devolve essa op quando o nome só existe lá). |
| `replace_references` | Troca um nome em todo o projeto num lote, tudo ou nada: as chaves e os textos dos fluxos e conectores (schemas, exemplos, `required`, descrições, URLs), os schemas compartilhados em `schemas/`, as páginas e os diagramas em `docs/` e os docs dos conectores. Troca a palavra inteira, com a mesma caixa (`cep` não pega `cepDestino` nem `CEP`), e devolve em `nearMisses` o que só parece o termo. `in` limita a conectores, schemas (`schema:<Nome>`) ou arquivos, e os schemas compartilhados que um conector do alcance cita entram junto; ids não mudam (para isso, `moveConnector` e `moveEndpoint`). Valida como o `edit_project` e aceita `dryRun`. Renomear um campo que aparece no corpo, nas respostas e nos exemplos de vários endpoints vira uma chamada. |
| `check_readiness` | A [prontidão](readiness.pt-BR.md) do projeto: por ambiente e de uma vez, o que impede de rodar (segredo sem valor, variável que o ambiente não define, URL inválida, API que não abre conexão TCP) e o que limita só a IA (ambiente protegido, `--allow-env`, `--read-only`, revisão pendente), com `canExecute`, `agentCanExecute`, o hint de cada achado e `unverified`. `probe: false` não abre conexão. Com `flowId` ou `connectorId`/`endpointId`, só conta o que aquele teste usa, como no app. Nada é enviado para as APIs. |
| `install_agent_rules` | Grava no `AGENTS.md` de um repositório de código (`repo`, caminho absoluto), com o `CLAUDE.md` importando-o (`@AGENTS.md`, criado ou acrescentado; `claudeImport` na resposta diz o que mudou), o trecho do `vvpost docs agents`, já com o workspace e o projeto: a documentação daquele código fica no VVPost e, ao mudar o código, o agente atualiza junto o catálogo, as páginas e o PDF. Num repositório que só tem `CLAUDE.md`, o trecho vai nele e o `hint` avisa que o Codex, que lê só o `AGENTS.md`, não vai ver a regra; `file` escolhe o arquivo. Idempotente; `dryRun` só diz o que faria. Quando o servidor sabe em que repositório o agente trabalha (`--repo`, ou a pasta em que o cliente iniciou o stdio) e ele ainda não tem o trecho, a segunda linha das instruções pede para oferecer a instalação e a primeira resposta de ferramenta traz `agentRules` com o caminho. |

### Código e documentação juntos

O MCP não vê as edições que o agente faz no código; ele só oferece as ferramentas. O que liga as
duas coisas é a regra do VVPost no arquivo de instruções do repositório (`CLAUDE.md` ou
`AGENTS.md`), que o agente lê em toda sessão. Com ela, uma mudança pedida só no código também chega
à documentação: o agente atualiza o catálogo e as páginas e os diagramas que citam o que mudou,
confere com `find_references` que nenhuma menção ficou para trás e gera o PDF de novo com
`export_docs`, no modelo de documentação que o projeto usa.

![Um agente pelo MCP procura onde o endpoint aparece, acrescenta a consulta ao guia de integração e exporta o PDF, e o guia aberto no app mostra a seção nova](assets/gifs/mcp-agente.gif)

O jeito mais simples é ligar o repositório de uma vez: `vvpost connect <repositório>` (ou
**Escolher repositório e ligar**, no módulo MCP & IA) registra o servidor nos clientes de IA e grava
a regra no `CLAUDE.md` e/ou no `AGENTS.md` ([vvpost connect](cli.pt-BR.md#vvpost-connect)). Num
repositório ainda sem a regra, o servidor iniciado nele avisa o agente, que oferece
`install_agent_rules`; e `vvpost docs agents --out CLAUDE.md` grava só a regra. A regra fica no
arquivo de instruções, e não numa skill, porque o arquivo de instruções entra em toda sessão,
enquanto uma skill só é aberta quando o agente decide.

## Contrato para agentes

As ferramentas seguem o mesmo contrato, pensado para um agente ler e agir sem adivinhar. O contrato
torna o trabalho do agente previsível e conferível. Nas mesmas cinco tarefas e no mesmo repositório,
com e sem o VVPost, a qualidade é a mesma e o custo empata. Com o VVPost, a chave da API não
aparece para o agente em nenhuma rodada ([benchmark com e sem o VVPost](benchmark-agentes.pt-BR.md)).

- **Instruções que começam pelo essencial.** A primeira linha das instruções do servidor tem no máximo 250
  caracteres e diz quando usar o VVPost e que uma API se chama por `execute_dry_run`, nunca por `curl`: o Codex
  mostra do servidor só essa linha (cortada em 250 caracteres) até carregar uma ferramenta dele. Algumas ferramentas
  terminam a descrição com `Terms:` em inglês, porque a busca de ferramentas do Codex é BM25 em inglês.
- **Respostas com teto.** Uma resposta passa de 40 mil caracteres (cerca de 10 mil tokens, o teto do Codex para
  saída de ferramenta) só cortada pelo servidor: o fim das listas e dos textos maiores sai por item inteiro, e
  `truncated` diz o tamanho original, o que foi cortado e como pedir menos. Sem isso, o cliente cortaria no meio do
  JSON.
- **Respostas compactas.** O texto é JSON sem indentação. `generate_docs { outline: true }` devolve só
  os títulos, quantos diagramas e o tamanho, para conferir o documento sem trazê-lo para o contexto;
  `get_api_catalog { view: "summary" }` traz uma linha por conector (cerca de 8 vezes menor que o
  catálogo inteiro), com cada rota numa linha (`listarPedidos: GET /pedidos ?status (padrão aberto) → {pedidos[]{id, totalCentavos:int}}`:
  a query com o valor padrão, o corpo e a forma da resposta), a forma dos schemas em `schemaShapes` e os ambientes que só aceitam
  `plan` em `protectedEnvironments`: o agente chama a API sem abrir o conector e `view: "issues"` só os avisos e as contagens; `export_docs` devolve o caminho,
  não o conteúdo, e só as páginas pedidas em `pages`.
- **O contrato em Open Backend.** `get_api_catalog { view: "ob" }` devolve o catálogo em texto, uma linha por
  objeto (conector, endpoint com query, corpo e respostas por status, schema, ambiente), depois o contrato do backend
  (`contrato.obk` e `backend/*.obk`, que já estão na notação, para o agente não precisar ler o arquivo; com mais de 20 mil caracteres, vem só o resumo por tipo e o caminho para achar um objeto com `find_references`), e no fim, em
  comentários,
  os ambientes protegidos, os fluxos, os perfis e a contagem de avisos. É a leitura que as instruções do servidor
  indicam ao agente: no bench de formatos, um quarto dos caracteres do JSON e menos requisições, com o mesmo acerto.
  Sem `view`, o catálogo continua em JSON (o app, a CLI e quem lê por programa usam esse).
- **Menos passos.** `get_source { ids: [...] }` lê vários conectores (ou fluxos, ambientes) numa
  chamada. O `edit_project` sem `dryRun` valida e grava num passo só (o lote é atômico) e devolve
  `catalog` com as contagens e os avisos do catálogo já conferidos; o `write_docs_page` devolve
  `document` com o documento do projeto montado (tamanho, diagramas e diagnósticos). Assim o agente
  não reconsulta o catálogo nem o documento depois de gravar. A escrita também devolve
  `documentErrors` (diretivas do documento do projeto que a mudança quebrou, como um
  `{{> endpoint ...}}` de um conector apagado) e `stalePdf` (PDFs em `docs/export` que ficaram para
  trás), com `hint` para corrigir com `write_docs_page` e gerar de novo com `export_docs`. Um
  endpoint que o lote criou ou mudou com o corpo padrão fora do `bodySchema`, ou com um exemplo de
  resposta fora do `schema` dele, vem em `warnings` (também no `dryRun`): o `vvpost validate` do CI
  reprovaria. E vem `lint`: a contagem do [lint](lint.pt-BR.md) e os achados de erro e aviso que a
  escrita trouxe (`new`, até cinco, com `code` e `hint`; a primeira escrita compara com o projeto
  como estava logo antes dela, então achados antigos não aparecem como dela). O lint não bloqueia a escrita. O app avisa o mesmo depois de uma
  gravação feita nele (conector, cenário, schema do corpo, fluxo ou uma ação do catálogo), só com
  o que aquela gravação causou.
- **Sem reenviar.** O `dryRun` do `edit_project` devolve `planId`: `edit_project { planId }` aplica o
  mesmo lote sem mandar as operações de novo, e é recusado com `CONFLICT` se algum arquivo mudou desde
  o dryRun. Vale também para o lote com páginas (`writePage`, `replaceReferences`, `rename`): o
  dryRun e a recusa de uma op devolvem `planId`, e o `fix` troca só a op do índice. `write_docs_page { file, edits: [{ find, replace }] }` troca trechos da página em vez de
  reenviar o texto inteiro (cada `find` precisa aparecer uma vez só).
- **Erros acionáveis.** Todo erro traz `error` (a mensagem), `code` estável e, quando há uma próxima
  chamada óbvia, `hint`: `INVALID_ARGS` (argumentos fora do `inputSchema`, com `issues`),
  `NOT_FOUND`, `UNKNOWN_PROJECT`, `VALIDATION` (o lote ou a página não passou; nada foi gravado),
  `CONFLICT` (abaixo), `BLOCKED` (servidor em `--read-only`/`--no-write` ou valor de segredo),
  `PRINT_FAILED` e `INTERNAL`.
- **Concorrência por versão.** Uma pessoa pode editar o projeto no app enquanto o agente edita pelo
  MCP. As leituras (`get_source`, `get_docs_project`, que inclui a versão de cada página em `docs/`)
  devolvem `version` ou `versions` de cada arquivo, e as escritas (`edit_project`, `save_docs_project`, `write_docs_page`) aceitam
  `expect: { "<caminho>": "<versão>" }` (`null`: o arquivo não pode existir). Se algum arquivo mudou
  desde a leitura, nada é gravado e o erro `CONFLICT` traz `conflicts` com a versão esperada e a
  atual. Mesmo sem `expect`, o `edit_project` confere, logo antes de gravar, que cada arquivo ainda
  é o que o lote leu e validou: a validação e a gravação operam sobre o mesmo estado. As escritas
  devolvem as versões novas, para o próximo lote mandar em `expect` sem reler. No outro sentido, o
  app também confere: o Flow Studio, o Quick Request (fluxo aberto como requisição), o editor de
  conector e o editor de Markdown salvam com a versão de quando a aba abriu e recusam, sem
  sobrescrever, se o agente gravou no meio ("mudou fora do app desde que foi aberto").
- **O app acompanha o agente.** O app observa a pasta do workspace: o que o agente grava (pelo MCP
  do app ou pelo `mcp.js`), o CLI, um editor ou o Git aparece sem a janela perder o foco. O
  explorador e o catálogo releem; a aba de um `.md`, de um diagrama, de um conector ou de um fluxo
  sem mudanças relê sozinha, e uma com mudanças não salvas avisa e deixa escolher entre
  **Recarregar do disco** e **Manter o meu** (Salvar grava por cima). A documentação de um
  endpoint, a prévia de um `.md` e o módulo Documentação (o Visualizar, no lugar, sem perder a
  rolagem; o Editor, que relê o documento sem mudanças e avisa com elas) remontam a cada mudança.
  Pastas de build, dependências e o `.git` ficam de fora.
- **Lote e idempotência.** `edit_project` é um lote atômico; `write_docs_page { pages: [...] }`
  grava várias páginas tudo ou nada. Repetir um lote que não muda nada devolve `unchanged: true` e
  não regrava arquivo (o Git não suja), e `create_project` repetido devolve `existed: true`.
- **Medir.** `--stats <arquivo>` acrescenta uma linha JSON por chamada (`tool`, `project`, `ms`,
  `inChars`, `outChars`, `error`), para contar chamadas e estimar tokens por tarefa (≈ 4
  caracteres por token).
- **Servir só o que o passo usa.** A lista de ferramentas vai em todo turno do agente: inteira, são
  cerca de 45 mil caracteres (≈ 11 mil tokens) nas CLIs que não adiam as ferramentas do MCP (o Claude
  Code adia e busca pelo nome). `--tools leitura` anuncia 9 ferramentas (≈ 10 mil caracteres),
  `contrato` as 18 de mudar e testar o contrato e `docs` as 15 da documentação; perfis e nomes se
  somam (`--tools contrato,get_brand`). `--usage <arquivo do --stats>` (repetível, um arquivo por
  sessão) mostra quantas vezes cada ferramenta foi chamada, as que ficaram sem uso e o menor perfil
  que cobre o que foi usado. O teto da lista inteira e de cada perfil fica em `perf-budgets.json`
  (`mcpToolsListChars`): uma ferramenta nova que o estoura reprova o teste.
- **Anunciar curto e descrever quando for usar.** `--enxuto` anuncia cada ferramenta só com a primeira
  frase e o tipo de cada argumento (cerca de 12,5 mil caracteres, um quarto da lista inteira) e acrescenta
  `describe_tool`, que devolve a descrição e o `inputSchema` completos das ferramentas pedidas. A validação
  dos argumentos continua com o schema inteiro, e o erro de argumento aponta o `describe_tool`. Soma com
  `--tools` (`--tools contrato --enxuto`).
- **Um perfil por papel.** `--profile orchestrator`, `worker` ou `full` (atalhos `--orchestrator`, `--worker` e
  `--full`; os nomes `orquestrador` e `completo` também valem) escolhe as ferramentas e as instruções por quem conecta.
  O orchestrator é a central: gestão do projeto, do VVPost e dos plugins (as ferramentas `vvbuilder_*`), com as
  definições adiadas e as instruções de gestão. O worker é um passo da esteira: até 10 ferramentas da tarefa (catálogo,
  fonte, busca, `edit_project`, `execute_dry_run`, `execute_flow`, lint, contrato do backend, `sync_code`, prontidão) e
  instruções operacionais curtas, que mandam à central o que for de fora da tarefa. Os dois anunciam o `edit_project`
  enxuto (a primeira frase e os tipos dos argumentos; as ops comuns estão nas instruções e as outras vêm do
  `{ help: ["<op>"] }`), o que leva o prefixo de uns 9.900 caracteres para uns 3.500 (orchestrator) e 3.900 (worker). `full` é o servidor inteiro. O
  servidor do app atende cada um no mesmo endereço com `?profile=` na URL (`http://127.0.0.1:4470/mcp?profile=worker`).
  O prefixo da sessão de cada perfil tem teto em `perf-budgets.json` (`mcpProfilePrefixChars`), conferido por
  `test/mcp-perfis.test.ts`.

#### O prompt da central

A central roda com prompt de sistema próprio (`src/main/central/instructions.ts`) no lugar do prompt de código da CLI:
`--system-prompt-file` no Claude Code e `-c model_instructions_file=<arquivo>` no Codex, regravado com as
regras gravadas de agora sempre que a CLI abre (no Codex, a cada turno). Motivo: a central é autônoma e não escreve código, o caso em que a documentação do Agent
SDK pede prompt próprio. Ele traz a gestão, as travas, o uso das ferramentas que ela tem (MCP, leitura da pasta, web,
lista de tarefas), a frase de que `<system-reminder>` e as mensagens das frentes são contexto do app e nunca a pessoa, e
o ambiente (pasta, sistema e o dia).

#### A esteira opcional

A esteira do VVBuilder (as etapas com gates e revisão do `esteira.yaml`) é escolha da pessoa, por workspace
(`src/main/central/esteira.ts`). O seletor **Modo** de cada conversa da central tem sete opções:

- **Perguntar no pedido**: no primeiro pedido de trabalho, a central pergunta em uma linha se a pessoa quer
  criar a esteira ou seguir sem, e a conversa mostra os botões **Criar esteira** e **Seguir sem**. O toque grava o
  modo; responder por texto não grava, e a central segue sem esteira.
- **Perguntar** responde a dúvidas sobre o projeto sem editar.
- **Planejar** propõe um plano antes da implementação.
- **Revisão assistida** orienta o agente a conferir as mudanças e relatar problemas.
- **Documentação** orienta o agente a escrever no VVPost com `write_docs_page`.
- **Sem esteira** (padrão): a central trabalha como um Claude Code comum, na pasta do workspace, e usa o MCP do VVPost (e o
  VVBuilder, se ajudar, com `skip_pipeline: true`) do jeito que achar melhor. No Claude Code ela ganha `Edit`, `Write` e
  `Bash` (liberados, como o MCP); no Codex, `--sandbox workspace-write`. O perfil do MCP continua `orchestrator`, com as
  travas.
- **Com esteira**: o comportamento de antes. A central é a gestão e o código vai às frentes; repositório sem esteira
  monta a dele com `vvbuilder_configure_pipeline`.

Trocar o modo com a CLI aberta fecha o processo no fim do turno, e a próxima mensagem retoma a sessão com o prompt e as
ferramentas do modo novo. No relay, o pedido leva o modo (`esteira` no `proximo_pedido`) e a instrução do que fazer; em
perguntar, o agente oferece as opções `esteira:com` e `esteira:sem`, e o toque da pessoa grava o modo e volta ao agente
na continuação. Só a pessoa grava o modo: o que o agente responde nunca grava.

#### O resultado do VVBuilder

A entrega de uma execução volta ao projeto pelo agente, como o **Trazer para o projeto** do balão faz para a pessoa
(`src/main/mcp/resultado-tools.ts`, no servidor do app com o plugin `vvpost-vvbuilder`). O app traz o bundle do job
pelo conector do plugin, para o Git da pasta de onde o pedido saiu:

- `view_result { job, file?, diff? }`: os arquivos que a execução muda contra a branch atual (com +/-), os que
  mudaram também aqui desde o ancestral comum (podem conflitar), as mudanças sem commit em risco e o diff (até 60 mil
  caracteres; `arquivo` traz um só). O bundle fica numa ref escondida (`refs/vvpost/resultado/<job>`): nada muda na
  pasta;
- `merge_result { job, request_id?, confirmed? }`: o mesmo caminho do clique (o `trazer` do plugin, com o receive e o
  merge feitos pelo app), e devolve `juntado` ou o conflito, que a pessoa resolve no painel Git;
- `restore_files { job, files, overwrite? }`: copia só esses arquivos (ou pastas) do resultado para a árvore
  de trabalho, sem trocar de branch nem commitar; arquivo com mudança sem commit fica de fora, a menos que
  `sobrescrever`.

Juntar muda a branch da pessoa, então pede a aprovação dela. Pelo relay, a ferramenta põe a pergunta na conversa do
pedido com os botões **Juntar #N**, **Juntar sozinho** e **Agora não**; o toque volta ao agente pela fila (a campainha
toca) e só ele aprova, uma vez, por 30 minutos: o que o agente diz nunca aprova. **Juntar sozinho** aprova este merge e
liga a opção do workspace ali mesmo. Fora do relay (a CLI desta máquina), o agente pergunta na conversa e chama com
`confirmado` depois do sim. O seletor **Juntar resultado** de cada conversa da central tem **Pedir minha aprovação**
(o padrão) e **Juntar sozinho**, por workspace: ligado, a ferramenta junta sem perguntar.

#### Travas da central

A central é autônoma (abre execuções, aprova e junta entregas), então o freio dela é código, não instrução
(`src/main/central/guard.ts`, no perfil `orchestrator` do servidor do app, o que a central usa):

- **O que a pessoa diz vira regra gravada.** "Não junte nada até eu ver", "não abra mais frentes" e "no máximo 2
  frentes" no chat da central ficam no disco, por workspace, aparecem na conversa com o botão **Tirar regra** e entram
  no prompt de sistema de cada sessão, então sobrevivem à compactação. Só as palavras da pessoa ("já vi, pode juntar")
  ou o botão tiram uma regra; a central não tem ferramenta para afrouxar nenhuma.
- **Tetos.** Os comandos de plugin declaram um `effect` ([plugins](plugins.pt-BR.md#comandos-na-cli-e-ferramentas-no-mcp)):
  `start` conta no teto de 4 frentes por pedido da pessoa (ou menos, com a regra dela), `approve` para com a regra "não
  junte", e `reserved` (teto de gasto, liberar permissões) é sempre recusado à central (`CENTRAL_LIMIT`,
  `CENTRAL_RESERVED`).
- **Disjuntor.** 3 recusas ou falhas seguidas das ferramentas de escrita (ou 20 no mesmo pedido) pausam a central: toda
  ferramenta de escrita responde `CENTRAL_PAUSED` até a pessoa escrever ou tocar em **Retomar a central**.
- **Tetos da pessoa.** O teto por pedido e os limiares do disjuntor são o padrão: a pessoa ajusta no chat pelo botão
  **Ajustar tetos** ("frentes 3, disjuntor 5, total 30", ou "padrão"), gravado com as regras. É ação da tela, então a
  central não tem como mudar os próprios tetos.
- **Origem.** O que uma ferramenta de plugin devolve vem de uma frente ou de um serviço; quando o texto cita aprovação,
  permissão ou gates, a resposta leva `origem: { de: "frente" }` com a nota de que só a pessoa aprova.

O orquestrador do VVBuilder soma os tetos dele para as chamadas marcadas `central` (frentes ao mesmo tempo, por hora,
tentativas por execução e um disjuntor das frentes que falham seguidas, que só uma pessoa rearma), também ajustáveis só
pela pessoa (`vvpost vvbuilder travas` ou o painel).

- **Núcleo e portas, para agentes que carregam tudo.** `--nucleo` anuncia inteiras só `get_api_catalog`,
  `execute_dry_run` e `edit_project`, que fazem quase todas as chamadas medidas, e duas portas:
  `vvpost_consultar` (as outras de leitura) e `vvpost_operar` (as que gravam ou chamam APIs), com
  `{ tool, args }`. A porta só troca o nome: a chamada passa pela mesma validação, política, travas de
  revisão e sanitizer da chamada direta, e uma ferramenta que grava não passa pela porta de leitura.
  `{ tool, help: true }` traz a descrição e o schema, e argumento errado volta com o schema. O `tools/list`
  cai de 44 mil para 13 mil caracteres. Vale em qualquer cliente MCP; serve aos que mandam todas as
  definições em todo turno (OpenCode, Cursor, clientes sem busca de ferramentas).

"Dry run" quer dizer que o workspace não muda. A requisição **chega na API** (é o teste), a não
ser com `plan: true` ou com o servidor em `--read-only`. Num [ambiente protegido](security-model.pt-BR.md#ambientes-protegidos)
(produção: `prod`, `produção`, `live`... no id ou no nome, ou `"protected": true` no arquivo) a IA
só aceita `plan: true`, mesmo com `--allow-env`. Para limitar também os outros, use
`--allow-env dev,hml`.

Sem cofre (num job do VVBuilder ou no CI), o servidor lê os segredos de `VVPOST_SECRET_<NOME>` no ambiente do
processo, como o `vvpost run`: o valor vale para todo ambiente que declara a variável, fica só em memória e entra no
sanitizer, e a IA só vê o nome. O `execute_flow` aceita `baseUrl` (só localhost) e `startApi` como o
`execute_dry_run`: os conectores do fluxo vão à API local.

Limites que valem sempre ([limites de disparo](security-model.pt-BR.md#limites-de-disparo)): no máximo 60 requisições por minuto (somadas entre as
chamadas; `--rate` muda), 4 ao mesmo tempo por ambiente, timeout de até 60 s e 200 requisições por chamada
(`--max-requests` muda; num fluxo, as tentativas de polling contam uma a uma). Passar da taxa não
falha: a requisição espera a janela abrir, como passar de 4 ao mesmo tempo espera a vez. Passar do
orçamento da chamada devolve a execução com `POLICY_DENIED` e o motivo. Para deixar a IA só ler,
use `--allow-methods GET,HEAD`: os outros métodos são recusados antes de enviar, e `plan: true`
continua mostrando tudo.

## Buscar na documentação e no catálogo

O `search_docs` responde "onde está isso" sem o agente abrir página por página nem receber todas as linhas
que têm uma palavra, como o `grep` e o `find_references` fazem. Tudo roda na máquina, sem modelo e sem
embedding, a menos que a [busca por sentido](#buscar-na-documentação-e-no-catálogo) esteja instalada:

- **O que entra.** Cada seção de cada página `.md` do workspace (fora as traduções e `docs/export/`), com o
  título dela e os de cima, e os objetos do catálogo: endpoints (método, caminho, descrição, campos do corpo,
  das respostas e da query), schemas compartilhados, conectores e fluxos. Um resultado é `docs/pedidos.md#cancelamento`
  ou `endpoint:loja/criar-pedido`; a seção se lê com `get_source { kind: "page", id }` e o endpoint com
  `get_source { kind: "connector", id, endpoint }`.
- **Os fatos do código.** No workspace dentro de um repositório git, entram também os
  [fatos do backend](documentation.pt-BR.md#fatos-do-backend) que o código declara: tabelas, visões, colunas,
  migrations, chaves de configuração, filas, jobs, permissões e bancos (fora as dependências). O resultado é
  `table:pedidos` ou `job:expirar-pedidos`, com o arquivo e a linha no `snippet`; `kinds: ["fact"]` busca só
  neles. Cada fato fica ligado à página que o cita (a citação `table:pedidos`, a diretiva `{{> facts table}}` ou
  uma seção com o nome dele no título), e o `related` e o `focus` levam de um ao outro: `focus: ["table:pedidos"]`
  devolve a seção que descreve a tabela.
- **A ordem.** BM25F, o ranking do Lucene e do FTS5 do SQLite: termo raro pesa mais que comum, o título vale
  mais que os identificadores, que valem mais que o texto. As palavras perdem acento e plural
  (`permissões` acha `permissão`), e os identificadores se quebram (`cepEntrega` acha `cep` e `entrega`, e o
  nome inteiro também). Dois termos da pergunta seguidos no texto sobem o resultado, e a rota exata
  (`POST /pedidos`) ou o nome exato de um schema vem primeiro. A seção longa que explica o assunto perde menos pelo
  tamanho que um título curto, e não fica atrás de um endpoint que só o cita.
- **Outras palavras para a mesma coisa.** Um dicionário fixo do vocabulário de backend e de API, em português e
  inglês, traduz e alarga a pergunta: `queue` acha a seção "Fila", "comentário" acha `note`. Cada termo da pergunta
  conta uma vez, pela melhor alternativa, e o sinônimo pesa menos que a palavra digitada. Sem modelo, sem embedding,
  sem rede.
- **Busca por sentido (opcional).** Desligada até alguém instalar: `vvpost search --install-semantic` baixa o
  runtime ONNX (`@huggingface/transformers`) e o [EmbeddingGemma](https://ai.google.dev/gemma/terms) 300M quantizado,
  cerca de 700 MB, numa revisão fixa e com o sha256 de cada arquivo conferido, para a pasta do usuário
  (`VVPOST_SEMANTIC_DIR` muda onde). Nada disso é dependência do VVPost. O modelo roda na CPU, só com os arquivos
  locais, sem chave e sem rede. O app indexa num processo à parte ao abrir o workspace (o indicador **Busca** no
  rodapé mostra lendo, carregando o modelo, indexando com a barra, e pronta), e o MCP também ao conectar, também num processo à parte; os
  vetores ficam em cache por texto, num arquivo que os dois dividem (com uma trava: um indexa, o outro acompanha), então só o que mudou é refeito. Enquanto falta indexar, o
  `search_docs` não espera: responde por palavra e diz em `semantic` quanto falta. A lista do sentido se junta à do BM25 por RRF: a seção continua mandando pela palavra, e o
  endpoint e o fato do código ganham pelo sentido, o que acha `ExpiredBookingSweeper` com "reservas vencidas". O
  nome exato segue primeiro. Num backend real, as respostas em 1º lugar foram de 25 para 30 de 60 perguntas e o top 3
  de 32 para 37; cada busca leva cerca de 0,6 s em vez de 0,3 s, e a primeira de cada processo, uns 5 s para carregar
  o modelo. `--no-semantic` ou `VVPOST_SEMANTIC=0` desligam; `--uninstall-semantic` apaga.
- **Variáveis do ambiente.** As variáveis de `environments/*.env.obk` também são fatos (`env:SMS_TOKEN`), com a
  descrição, se é segredo e os ambientes que a definem, nunca o valor. Quando o código também a lê
  (`config:SMS_TOKEN`), são um resultado só: a chave do código, com a descrição do ambiente.
- **O que está ligado.** As citações formam um grafo: a diretiva `{{> endpoint ...}}`, a rota ou o nome entre
  crases no texto, o link para outra página, o `$ref` para um schema, o `afeta:` do cabeçalho da página. O
  `related` traz o que está perto dos resultados nesse grafo (o schema do endpoint achado, a página que o cita),
  pelo PageRank personalizado a partir deles, como o mapa do repositório do aider; um nó que todo mundo cita (o
  schema de erro comum) pesa menos. Com `focus`, o mesmo cálculo parte dos objetos pedidos.
- **O que foi substituído.** Um endpoint `deprecated` com `successor`, ou uma página com `status: substituída`
  ou que outra cita em `substitui:` no cabeçalho, vem mais abaixo, com `supersededBy`, e o sucessor logo depois:
  a busca nunca entrega o velho como se fosse o atual.
- **Sempre em dia.** O índice fica na memória do servidor e se refaz por arquivo: a página que mudou de tamanho
  ou de data é relida na busca seguinte, venha a mudança do app, do MCP, do sync ou de um editor; o catálogo,
  quando um arquivo dele muda. Os fatos do código se conferem em toda busca; num repositório em que lê-los leva mais
  de 300 ms, a leitura vale por alguns segundos (até 30). Num manual de 670 KB, a primeira busca monta o índice em
  cerca de 200 ms e as seguintes levam de 10 a 60 ms.
- **Repositório grande.** O servidor começa a montar o índice quando o cliente conecta, e os arquivos vêm do
  `git ls-files`. No GitLab (3.158 páginas em `doc/` e 33 mil arquivos de código), montar leva cerca de 13 s, antes da
  primeira pergunta do agente na maioria das sessões, e cada busca depois leva cerca de 0,2 s. Páginas numa pasta por
  idioma (`doc-locale/ja-jp/`, `i18n/pt-BR/`) contam como tradução e ficam de fora.

No terminal, o mesmo pelo [`vvpost search`](cli.pt-BR.md#vvpost-search). A medição contra o `grep` e o
`find_references` está no [benchmark](benchmark-agentes.pt-BR.md#busca-na-documentação).

## Documentação do projeto

O servidor vem com instruções para a IA usar o VVPost como ferramenta de documentação, em vez de
criar arquivos `.md` soltos pelo repositório:

- O `instructions` do `initialize` diz para documentar pelo documento do projeto, a partir de um
  modelo, com páginas em `docs/` e as diretivas `{{> ...}}`.
- Resources: `vvpost://docs/guia` (o guia completo, em Markdown) e `vvpost://docs/modelos` (os
  modelos de documentação disponíveis, em JSON).
- Prompts: `documentar_projeto` (argumentos opcionais `template` e `foco`), `documentar_conector`
  (`connector`) e `aplicar_template` (`template`, padrão `builtin:c4`). No Claude Code eles aparecem
  como `/mcp__vvpost__documentar_projeto` e assim por diante.

- Skills (abaixo): os mesmos passo a passos no formato Agent Skills, que o cliente carrega quando precisa.

Para o mesmo valer fora do MCP, `vvpost docs agents --out AGENTS.md` (ou `CLAUDE.md`) acrescenta ao
arquivo de instruções do repositório um trecho curto que aponta para essas ferramentas. Veja
[Documento do projeto](documentation.pt-BR.md).

### Skills over MCP

O servidor publica skills junto com as ferramentas pela extensão
[`io.modelcontextprotocol/skills`](https://skills.extensions.modelcontextprotocol.io/specification/beta/skills)
(SEP-2640). A skill vem e se atualiza com o servidor: não há nada para instalar à parte, e o cliente só lê o
conteúdo quando o agente decide usá-la.

| Skill | Para quê |
| --- | --- |
| `criar-servico` | Criar uma API nova a partir de uma descrição, código primeiro: o código e os testes, e depois um `sync_code { create }` que deriva o catálogo, os exemplos, os cenários e a página do código, sem spec escrita à mão. |
| `montar-projeto` | Montar o projeto de uma API a partir de specs OpenAPI ou coleção do Postman que já existem: import, testes de contrato (`matchesExample` no sucesso) e a página de visão geral. |
| `renomear-integracao` | Renomear um serviço no projeto e no código com um `find_references` e um `edit_project`. |
| `deprecar-endpoint` | Marcar um endpoint como obsoleto, com data de desligamento e sucessor, no catálogo, nos testes e nas páginas. |
| `mudar-autenticacao` | Trocar a auth de uma API: o `config.auth` novo, a variável da credencial pelo nome e o exemplo 401 em cada endpoint que exige auth, num lote só. |
| `testar-com-massa` | Testar um endpoint com uma massa: um cenário com `data` em vez de um por caso, e o `generate_data` quando ainda não há massa. |
| `editar-fluxos-e-conectores` | Mudar fluxos (nós, arestas, casos, dependências), conectores e ambientes pelo `edit_project`, nunca editando o arquivo (`.obk` ou JSON) no disco. |
| `atualizar-docs-com-o-codigo` | Atualizar catálogo, páginas e PDF no mesmo trabalho em que uma API muda (`sync_code`, `find_references`, `sync_openapi`, `edit_project`). |
| `chamar-api` | Chamar uma API do catálogo por `execute_dry_run`, com a credencial do cofre, e não por `curl`. |
| `documentar-projeto` | Escrever a documentação do projeto inteiro a partir de um modelo; traz o guia em `references/guia.md`. |
| `documentar-conector` | Documentar um conector e os seus endpoints e ligá-lo ao documento do projeto. |
| `aplicar-modelo-de-docs` | Reorganizar o documento num modelo de metodologia (C4, arc42, Diátaxis, ADR) sem perder conteúdo. |

As quatro primeiras são receitas: `install_agent_rules`, o `vvpost connect` (para o Claude Code) e `vvpost docs skills --out <repo>` também as gravam em `<repo>/.claude/skills/vvpost-<skill>/SKILL.md`, e o agente carrega os passos pelo nome sem ler as instruções do servidor. Com as receitas instaladas, as instruções do servidor encolhem para poucas linhas.

Cada arquivo é um resource `skill://<skill>/<arquivo>`, lido por `resources/read`. `skills/list` e
`skills/get` devolvem o manifesto (frontmatter, e o SHA-256 e o tamanho de cada arquivo), que o cliente confere
antes de carregar, e `resources/directory/read` lista uma pasta da skill. As instruções do servidor citam `editar-fluxos-e-conectores`,
`atualizar-docs-com-o-codigo`, `chamar-api` e `documentar-projeto` pelas URIs.

No Claude Code (v2.1.331 ou mais nova, beta público) as skills aparecem como `/vvpost:<skill>` e em `/skills`.
Ele só lê skills de servidores que falam a revisão 2026-07-28 do MCP, que o VVPost fala desde esta versão (abaixo).
As skills completam a regra no `CLAUDE.md`/`AGENTS.md`, não a substituem: a regra entra em toda sessão, e a
skill só quando o agente a abre.

## Versões do protocolo

O servidor é "dual-era": atende os clientes que abrem a sessão com `initialize` (2024-11-05 a 2025-11-25) e os da
revisão 2026-07-28, sem sessão, em que cada pedido traz a versão e as capacidades em `params._meta`.

- `server/discover` devolve as versões suportadas, as capacidades (com a extensão de skills) e as instruções.
- Num pedido moderno, todo resultado leva `resultType` e o servidor em `_meta`, e as listas e leituras levam
  `ttlMs` e `cacheScope`. Versão que o servidor não fala volta `-32022` com a lista `supported`.
- No Streamable HTTP moderno, os headers `MCP-Protocol-Version`, `Mcp-Method` e `Mcp-Name` têm de bater com o
  corpo (senão `400` com `-32020`); versão desconhecida volta `400` e método desconhecido `404`. Pedidos sem a
  versão moderna seguem as regras da revisão do `initialize`.
- No stdio, `notifications/cancelled` para a ferramenta em andamento.

### Nomes de antes do contrato em inglês

A versão 0.5.56-beta passou o MCP para o inglês (`enviar_arquivo` virou `upload_file`, `proximo_pedido` virou
`relay_receive`, `vvbuilder_pegar_tarefa` virou `vvbuilder_claim_task`, `unlock { chave }` virou `unlock { key }` e assim
por diante). Até a 0.6.0 o servidor ainda aceita os nomes antigos, para um relay já pareado e os prompts salvos
continuarem funcionando (`src/main/mcp/legacy-names.ts`):

- `tools/call` com o nome antigo da ferramenta ou argumentos em português roda a ferramenta pelo nome novo, com a mesma
  trava, validação e histórico, e a resposta termina com uma linha dizendo o nome a usar. Uma chave que o esquema já
  conhece nunca é trocada, e os valores de enum em português (`codigo`, `novo`) viram os em inglês.
- No túnel do relay, o `tools/list` também anuncia as entradas do gate antigo (`instrucoes`, `listar_acoes`, `esquema`,
  `executar`) e da fila (`proximo_pedido`, `responder_pedido`, `baixar_anexo`), marcadas `Deprecated`, porque alguns
  clientes só chamam ferramentas da lista. `executar { acao, argumentos, token_etapa }` chama a ação direto, com o token
  no argumento `token`.
- As respostas continuam com os campos em inglês. Quando dois campos em português de uma resposta viram o mesmo nome
  (`vazia` e `vazio` em `empty`, `pulados` e `ignorados` em `skipped`), o primeiro fica com o nome em inglês e o outro
  com o original, e nenhum valor some.

## Como iniciar

### Pela barra de status do app

Com o VVPost aberto, o botão **MCP** do rodapé liga o servidor HTTP para o workspace aberto em
`http://127.0.0.1:4470` (Streamable HTTP em `/mcp`, SSE em `/sse`). Com o servidor ligado, **Copiar
URL** copia o endereço do `/mcp` para colar na configuração do cliente. Trocar de workspace no
painel Git reinicia o servidor na pasta nova. Ele tem dispatcher e cache de tokens próprios: um
token que o Quick Request já obteve não é reaproveitado pela IA. A porta muda com
`VVPOST_MCP_PORT` e o token com `VVPOST_MCP_TOKEN` (variáveis de ambiente do app). Para os modos
`--read-only`, `--allow-env`, `--allow-methods` e `--rate`, use a linha de comando abaixo; os
limites padrão valem também aqui.

### Pela linha de comando

Com o pacote npm do CLI (`npm install -g vvpost`, veja [cli.md](cli.pt-BR.md)), o servidor é o comando
`vvpost-mcp`, com as mesmas opções: `vvpost-mcp --workspace /caminho/do/workspace`. No código-fonte,
é o arquivo `out/main/mcp.js` do build (`npm run build`). Roda em Node {{> value package.json#engines.node major}} ou no próprio Electron do
VVPost com `ELECTRON_RUN_AS_NODE=1`, sem abrir janela.

```sh
node out/main/mcp.js --workspace /caminho/do/workspace                  # stdio
node out/main/mcp.js --workspace /caminho/do/workspace --transport http # http://127.0.0.1:4470
```

| Opção | Efeito |
| --- | --- |
| `--workspace <pasta>` | Workspace VVPost. Padrão: `$VVPOST_WORKSPACE` ou a pasta atual. |
| `--project <id>` | Projeto do workspace em que as ferramentas trabalham sem o argumento `project`. Padrão: `$VVPOST_PROJECT`, ou o projeto que contém a pasta; senão, o Compartilhado. |
| `--repo <pasta>` | Repositório de código em que o agente trabalha. Padrão no stdio: o da pasta atual, quando ela fica fora do workspace. Sem a regra do VVPost no `CLAUDE.md` ou `AGENTS.md` dele, o servidor pede ao agente para oferecer `install_agent_rules`. |
| `--transport stdio\|http` (ou `--sse`) | `http` serve Streamable HTTP em `/mcp` e HTTP+SSE em `/sse` (com `POST /messages`). |
| `--port <n>` | Porta do `http`. Padrão `4470`. |
| `--token <valor>` | Exige `Authorization: Bearer <valor>` no `http` (ou `$VVPOST_MCP_TOKEN`). |
| `--oauth` | No `http`, com o módulo Enterprise: sem token compartilhado, cada cliente MCP traz o próprio access token do IdP da organização, e cada chamada vale com a política e a trilha de quem chamou ([HTTP com OAuth](#http-com-oauth-módulo-enterprise)). Não combina com `--token` nem com `--approve-review`. |
| `--read-only` | Nada é enviado para as APIs nem gravado no projeto: `execute_dry_run` vira `plan` e a edição é recusada. |
| `--no-write` | A IA não edita o projeto (`edit_project`, `import_postman`, `import_bundle`, `import_openapi` e `import_collection` com `apply` recusam), mas ainda dispara. |
| `--approve-review` | Comando do usuário: confirma as alterações de auth, destino e código que a IA fez e sai (veja abaixo). Com a [política central](#política-central-módulo-enterprise) mandando aprovar no console, recusa com `POLICY_DENIED` (código de saída 3). |
| `--allow-env <ids>` | Ambientes em que a IA pode disparar, separados por vírgula. Os outros só aceitam `plan`. Com um só, o `execute_dry_run` e o `execute_flow` sem ambiente rodam nele. Quando o ambiente liberado não existe no workspace, a recusa diz isso e traz no `hint` o `upsertEnvironment` que o cria. |
| `--allow-methods <m>` | Métodos HTTP que a IA pode disparar, separados por vírgula (ex.: `GET,HEAD`). Padrão: todos. |
| `--rate <n>` | Requisições por minuto que a IA pode disparar. Padrão `60`. Quem passa espera a janela abrir. |
| `--max-requests <n>` | Requisições por chamada de `execute_dry_run` ou `execute_flow`, tentativas de polling incluídas. Padrão `200`. |
| `--pii-detect` | Mascara também dados pessoais em campos sem `x-sensitive`, reconhecidos pelo formato (CPF, CNPJ, e-mail, telefone, cartão). Soma com o `.vvpost/privacy.json` ([dados pessoais](security-model.pt-BR.md#dados-pessoais-para-o-agente)). |
| `--pii-types <tipos>` | O mesmo, só com estes tipos, separados por vírgula (ex.: `cpf,email`). |
| `--webhooks` | Liga o servidor local de webhooks junto: a IA lê os eventos e `execute_flow` roda fluxos com nó webhook (cada espera vai até 120 s). Os hooks não disparam fluxos neste modo. |
| `--webhook-port <n>` | Porta do servidor de webhooks (padrão: a de `.vvpost/webhooks.json` ou `4480`). |
| `--catalog <arquivo>` | Conectores e fluxos compartilhados, somente leitura (repetível), como no [CLI](cli.pt-BR.md#catálogo-centralizado-no-ci): a resposta de `GET /api/v1/catalog` do Control Plane, uma lista de conectores ou um conector só. Os do workspace herdam deles com `extends`. Com o módulo Enterprise, o catálogo central da organização entra sozinho depois do login, sem esta opção. |
| `--tools <lista>` | Anuncia e atende só estas ferramentas: perfis (`leitura`, `contrato`, `docs`, `plugins`, `tudo`), nomes, curingas (`*`, `vvbuilder_*`, `*_docs*`), as que um plugin contribui (`plugin:<id>/*` ou `plugin:<id>/<comando>`, pelo id do plugin, não pelo namespace) e `-item` para tirar (a negação vence: `*,-install_plugins`), separados por vírgula. Curinga que não casa com nada não é erro; nome exato desconhecido é. Padrão: `tudo`. Sem `install_agent_rules` na lista, o servidor não pede para instalar a regra. |
| `--profile <papel>` | O perfil do agente pelo papel: `orchestrator` (a central), `worker` (um passo da esteira) ou `full`; atalhos `--orchestrator`, `--worker`, `--full`. `--tools`, quando vem, troca as ferramentas do perfil. |
| `--enxuto` | O `tools/list` traz só a primeira frase e os tipos dos argumentos, e `describe_tool` devolve o resto. |
| `--nucleo` | Anuncia inteiras só `get_api_catalog`, `execute_dry_run` e `edit_project`; as outras atendem por `vvpost_consultar` e `vvpost_operar` (`{ tool, args }`). |
| `--usage <arquivo>` | Lê arquivos do `--stats` (repetível), mostra o uso de cada ferramenta, as sem uso e um `--tools` sugerido, e sai (`--json` para JSON). |

### Política central (módulo Enterprise)

Com o módulo Enterprise e uma organização que usa Control Plane, a política do agente da
organização vale por cima das opções acima, no `mcp.js` e no servidor do app. A organização vem
do workspace (`.vvpost/organization.json`, abaixo) ou do `vvpost login <url>` na máquina; o resto
da configuração (o IdP, a política, os cofres, o catálogo central) vem do Control Plane depois do
login. O core só define o
ponto de extensão (`controlPlane.agent` em `src/main/enterprise/control-plane.ts`); a regra de cada
campo e o console ficam no módulo.

- **Só restringe.** Cada limite é o mais restrito entre a opção local e a política: os métodos e
  os ambientes liberados são a interseção, `--read-only` e `--no-write` somam com os da política,
  e a taxa e a concorrência ficam com o menor valor. A política pode proteger ambientes por id
  (só `plan`, como os de produção), e o `"protected": false` do arquivo não libera esses. Também
  pode ligar a detecção de dados pessoais pelo formato, como `--pii-detect`.
- **Relida durante a sessão.** O módulo lê a política ao iniciar e de tempos em tempos; o servidor
  aplica a de agora em cada chamada, sem reiniciar.
- **Fail-closed.** Sem política válida (sem login, Control Plane fora, cache vencido), o servidor
  fica no modo mais restrito: lê o catálogo, as fontes e a documentação, mas não envia nada para as
  APIs nem grava no projeto, e mascara os dados pessoais. A recusa traz `policy` com o motivo.
- **Login.** No stdio, o login corporativo abre no navegador ao iniciar (a URL vai para o log); até
  ele terminar, vale o modo restrito. No app, vale a conta corporativa aberta no menu da conta.
- **Revisão no console.** Com a política mandando aprovar no console, a revisão de auth, destino e
  código não é mais local: o app e o `--approve-review` recusam, salvar no editor não conta como
  revisão, e o VVPost abre sozinho um pedido de revisão com o hash de cada item (o documento do
  conector, ou o código dos nós do fluxo). A aprovação só se aplica se o conteúdo ainda tem aquele
  hash; se a IA mudar o item depois, um pedido novo é aberto.
- **Trilha por chamada.** Cada chamada de ferramenta vira um evento `mcpToolCall` para a auditoria
  da organização: ferramenta, projeto, conector, endpoint, fluxo, ambientes, resultado, código de
  erro e duração. Nunca vão argumentos de corpo, headers, overrides, valores ou a resposta.

- **Recursos desligados.** A organização pode desligar o próprio MCP (toda ferramenta responde
  `POLICY_DENIED`) e recursos que o agente usaria, como o nó Python, os scripts ou o
  `--webhooks` ([modelo de segurança](security-model.pt-BR.md#recursos-desligados)).
- **Catálogo central.** Depois do login, o módulo sincroniza o catálogo da organização e as bases
  herdadas com `extends` resolvem no `mcp.js` como no app, num workspace que só tem o conector do
  serviço. Sem rede, vale a última cópia em disco.

#### HTTP com OAuth (módulo Enterprise)

```sh
node out/main/mcp.js --workspace /caminho/do/workspace --transport http --oauth
```

No `http` comum, todo cliente usa o mesmo `--token`, e a política é a do login do processo. Com
`--oauth` não há token compartilhado nem login do processo: cada cliente MCP (Claude Code, Cursor,
um agente da esteira) traz o **próprio access token** do IdP da organização, o mesmo que o app pede
para o Control Plane, e o servidor segue a
[autorização do MCP](https://modelcontextprotocol.io/specification/2025-06-18/basic/authorization):

- **Descoberta.** `GET /.well-known/oauth-protected-resource` (RFC 9728) diz o emissor do IdP
  (`authorization_servers`) e o escopo da API do Control Plane (`scopes_supported`). Sem token, ou
  com um recusado, a resposta é 401 com `WWW-Authenticate: Bearer resource_metadata="…"`, e o
  cliente abre o login no navegador da pessoa. O cliente precisa de um app registrado no IdP
  (no Entra ID, um app público com o escopo da API; no Okta e no Keycloak, também por registro
  dinâmico, quando a organização liga).
- **Conferido no Control Plane.** O servidor não valida o JWT sozinho: manda o token ao Control
  Plane (`/api/v1/me` e `/api/v1/policy`), que confere emissor, assinatura, validade e o papel da
  pessoa no projeto. Token vencido ou de outro emissor é 401 (`invalid_token`); sem papel, 403
  (`insufficient_scope`); Control Plane fora, 503 com `Retry-After`: sem saber quem chama, não há
  modo restrito que sirva.
- **A política de quem chamou, em cada chamada.** Cada chamada roda com a política do agente da
  pessoa (ou do service account) dona do token, cruzada com as opções locais como acima, e o evento
  `mcpToolCall` vai para a trilha com `surface: "http"` e o usuário que o Control Plane tira do
  token. Duas pessoas no mesmo servidor não herdam os limites uma da outra, e a taxa de uma não
  zera a da outra.
- **Revogação em até um minuto.** Um token conferido vale por 60 s (ou até vencer, se antes); depois
  o servidor pergunta de novo, então um papel tirado no console ou uma política mudada valem na
  próxima conferência. Tokens nunca vão para o log, para a resposta nem para a trilha.
- **SSE preso ao token.** No HTTP+SSE, o `POST /messages` de um stream só vale com o token de quem
  abriu o `GET /sse`.
- **Revisão no console.** Com a política mandando aprovar no console, o pedido de revisão é aberto
  com o token de quem fez a alteração. A aprovação local (`--approve-review`) não existe neste modo.

O servidor continua só em loopback. O ganho é tirar o segredo compartilhado da configuração de cada
agente e pôr a identidade de cada um na política e na trilha.

#### O workspace declara a organização

```json
{ "controlPlane": "https://vvpost.contoso.com", "project": "payments" }
```

Em `.vvpost/organization.json` (na raiz do workspace ou na pasta do projeto, que vence), versionado
com o resto. `environment` escolhe o ambiente do broker. Com ele, o MCP desse workspace não roda
sem a política: sem o módulo Enterprise (o build Community), com um módulo anterior a esta
configuração ou com o Control Plane fora, fica no modo mais restrito e diz por quê.

Um repositório clonado pode apontar para qualquer host, inclusive um Control Plane falso que mostre
um login falso. Por isso o `mcp.js` só abre o login sozinho para um host que a pessoa confirmou,
com `vvpost login <url>` ou entrando pelo menu da conta do app (que mostra o host). Até lá, o modo
restrito diz como confirmar.

Sem o módulo e sem organização declarada, nada disso existe e só as opções locais valem.

O transporte HTTP só escuta em `127.0.0.1` e recusa `Host` e `Origin` que não sejam locais
(proteção contra DNS rebinding de páginas abertas no navegador). Mesmo assim, use `--token` (ou,
com o módulo Enterprise, `--oauth`) se outras pessoas usam a máquina.

Nos exemplos abaixo, troque `/caminho/vvpost` pela pasta do VVPost e `/caminho/do/workspace`
pela pasta do workspace (a que tem `connectors/` e `environments/`).

## Módulo MCP & IA

![Módulo MCP & IA](assets/screenshots/mcp.png)

No app, o módulo **MCP & IA** (grupo Integrações da sidebar, ou "MCP & IA" na paleta) junta o que
está nesta página: liga e desliga o servidor, **Copiar URL**, a configuração de cada cliente
(Claude Code, Cursor, GitHub Copilot) pronta para copiar, **Ligar um repositório de código** (o
`vvpost connect` num clique: o servidor do app nos clientes marcados e a regra no repositório), a
tabela das ferramentas do servidor, a **Atividade do agente** e as edições feitas pela IA que
esperam revisão. A tela é dividida em cartões por assunto, em três grupos: **Nesta máquina** (o servidor MCP, conectar
um cliente e ligar um repositório), **Pela internet (relay)** (o túnel, os agentes pareados e a campainha) e
**Controle** (a atividade do agente, as liberações, as alterações para revisar e as ferramentas). Cada cartão mostra o
estado em uma linha e o botão principal; as explicações ficam em **Saiba mais**, recolhido.

### Túnel do MCP (modo relay)

**Ativar túnel**, no módulo MCP & IA, publica este servidor MCP para um chat na nuvem (ChatGPT, Claude ou outro
cliente MCP), por exemplo para trabalhar nos passos da esteira do VVBuilder pelas ferramentas `vvbuilder_*`:

- o VVPost liga um ouvinte próprio do MCP em `127.0.0.1:8190`, com o servidor completo (sem perfis) e um token no
  caminho: o endereço do conector é `https://<túnel>/<token>/mcp` (o token fica em `<userData>/relay/secrets.json` e
  não muda entre aberturas). Sem o token certo, o ouvinte responde 404; só o Host do túnel aberto é aceito além dos
  locais;
- o túnel é o Dev Tunnels quando o `devtunnel` está instalado e com login (um túnel persistente só do relay: o mesmo
  endereço nas próximas aberturas); senão, um Cloudflare quick tunnel no contêiner `vvpost-relay-tunnel` (Docker ou
  Rancher Desktop, sem conta; o endereço muda quando o contêiner é recriado, e a tela sempre mostra o atual). No
  cartão do túnel, **Túnel** escolhe **Automático** (esse comportamento), **Dev Tunnels** ou **Cloudflare**; a escolha
  fica guardada e vale no próximo **Ativar túnel**, na central e no `--relay` sem o tipo. Trocar com o túnel no ar
  religa pelo escolhido, e quando o endereço do conector muda a tela avisa até você confirmar **Já atualizei** (o
  conector do chat precisa do endereço novo);
- o chat começa travado: só `unlock` e `instrucoes` respondem (a `instrucoes` travada diz como parear e, com o
  VVBuilder ligado, as contagens da esteira, para a conferência agendada); o resto é recusado (`RELAY_LOCKED`). O
  chat chama `unlock`, recebe um código curto (como `K7-42`) e o mostra na conversa; o VVPost mostra o mesmo código na
  tela do MCP (e num aviso do sistema) com **Aprovar** e **Recusar**. Aprovado, o acesso vale até 30 minutos sem uso, e
  cada chamada renova o prazo. O pedido expira em 5 minutos; depois de uma recusa, o `unlock` espera 15 s para pedir de
  novo;
- a aprovação também entrega ao chat uma **chave do agente** (`vvk_...`), uma vez só. Com ela, `unlock { key }` libera
  de novo sem pedir à pessoa, e um agente acordado depois (como o dots) entra sozinho. O VVPost guarda só o hash da chave
  em `<userData>/relay/agentes.json`, com o nome do cliente MCP e o último uso; a tela do MCP lista os agentes pareados
  com **Revogar**. A chave expira com 30 dias sem uso, e 5 chaves erradas em 10 minutos bloqueiam o unlock com chave por
  15 minutos. **Trocar endereço** dá um token novo ao conector e revoga todas as chaves, e **Ligar o túnel ao abrir o
  VVPost** traz o túnel de volta depois de reiniciar, como o `--relay`;
- o chat vê um gate, não as ferramentas: o `tools/list` dessa instância traz exatamente `unlock`, `instrucoes`,
  `listar_acoes`, `esquema` e `executar` (mais as duas ferramentas de pedido, abaixo). As ações por baixo são todas as do servidor completo (as do VVPost e as dos
  plugins ligados) e respondem só por `executar { acao, argumentos }`, pelo mesmo caminho do `tools/call` (trava,
  atividade, histórico e Secret Sanitizer iguais); uma chamada direta a outra ferramenta volta `RELAY_GATE`.
  `instrucoes` sem `token_etapa` é o modo controller: o que fazer agora (iniciar um projeto com arquivos de contexto
  por `upload_file` e `start_project`, pedir um job, ver o estado, pegar a próxima etapa com
  `executar { acao: "vvbuilder_claim_task" }`) e a lista das ações. Com o `token_etapa` que a tarefa devolve,
  `instrucoes` pergunta ao VVBuilder (`vvbuilder_stage_instructions`) o papel, como entregar e os tipos de ação da
  etapa, e lista só as ações dela (os comandos de etapa do plugin que esses tipos permitem); `executar` com o token só
  aceita essas e põe o `token` nos argumentos da ação do plugin, e uma ação de etapa sem o token é recusada com a dica
  de pegar a tarefa. O VVBuilder confere o token e o papel de novo no servidor dele. `esquema { acao }` devolve o
  `inputSchema` da ação (sem o `token`, nas de etapa) e `listar_acoes { token_etapa?, busca?, cursor? }` pagina a
  lista; ação desconhecida volta com as 5 mais parecidas. As ferramentas de plugin no worker que a esteira libera na
  etapa (`acoes.ferramentas_do_passo.kits` do VVBuilder: o Blender de `vvpost-ferramenta-blender`, por exemplo) entram
  no `instrucoes` da etapa, com o jeito de chamar pelo servidor `kit` do passo
  (`vvbuilder_call_step_tool`, ferramenta `executar`).
- um comando de plugin pode devolver imagens no campo `imagens` (`[{mimeType, data}]`, base64; png, jpeg, webp ou
  gif, até 4 de cerca de 1,5 MB cada): elas saem do JSON e vão ao chat como conteúdo `image` do MCP, ao lado do
  texto, com `attached_images` no JSON. O `vvbuilder_read_file` do relay usa isso para o chat ver um render.
- o chat central pode mandar o pedido para o agente do relay (o chat ou agente externo ligado pelo túnel): a opção
  **Agente do relay** aparece no seletor de CLI da central só com o túnel no ar. A mensagem vira um pedido numa fila
  (`<userData>/relay/pedidos.json`, só do dono) com o modelo, o esforço, se trabalha num subagente (padrão: sim) e
  o modo da [esteira](#a-esteira-opcional) do workspace; o
  gate ganha `proximo_pedido { pedido?, esperar_s? }` e `responder_pedido { pedido, texto, final, pergunta?, opcoes?,
  erro?, modelo_usado?, esforco_usado?, subagente_usado?, anexos? }` e `relay_download_attachment { pedido, anexo, parte? }`, travados
  como o resto. O `instrucoes` travado só conta os
  pedidos esperando, e toda resposta do gate liberado termina com uma linha sobre eles. O pedido pego e sem resposta
  em 15 minutos volta para a fila (falha na terceira volta); o que ninguém pega em 24 horas expira. As respostas
  parciais aparecem como progresso, a pergunta com opções vira botões na conversa, e a próxima mensagem da pessoa
  entra no pedido aberto. Com o túnel desligado, o pedido espera na fila e a conversa oferece **Ativar túnel** e
  **Mandar para o … desta máquina**. O VVPost conta o agente como ativo enquanto uma espera do `proximo_pedido` está
  aberta, enquanto ele segura um pedido dentro dos 15 minutos (sem mensagem nova da pessoa nele), ou por 2 minutos
  depois de qualquer chamada, a não ser que a última busca tenha achado a fila vazia (`RelayPedidos.agenteAtivo()`).
  Sem CLI nesta máquina, o passo de preparo da central aceita o relay: com o túnel no ar, um agente pareado ou a
  campainha ligada, a conversa não trava em "falta uma CLI".
- os anexos da conversa da central vão nos dois sentidos. O que a pessoa anexa na caixa (até 5 arquivos de 10 MB por
  mensagem) fica na pasta da conversa, em `<userData>/central/<hash do workspace>/anexos/<conversa>/`; o pedido do relay mostra cada um
  com id, nome, tipo e tamanho (nunca o caminho), e o agente baixa com `relay_download_attachment` (base64 em partes de 2 MiB; a
  imagem de até 1 MiB vem também como conteúdo `image`). Para mandar arquivos à pessoa, o agente sobe cada um com
  `upload_file` (pelo `executar`) e chama `responder_pedido` com `attachments: [{ upload, name? }]`: o VVPost copia o
  arquivo para `<userData>/relay/anexos/<pedido>/` e ele aparece como anexo da mensagem do agente. Na conversa, tocar
  num anexo mostra o arquivo na pasta (não abre nem roda). Com o Claude Code ou o Codex desta máquina, a mensagem
  leva os caminhos e o Claude Code recebe a pasta dos anexos em `--add-dir`.

Com o túnel ligado, a barra de status mostra **MCP (Relay)**. **Desligar túnel** fecha o ouvinte e o túnel, remove o
contêiner do Cloudflare e trava o acesso de novo. Pela linha de comando, `VVPost --relay` (ou
`--relay=devtunnel|cloudflare`; `--gpt-relay` ainda vale) faz o mesmo que o botão na abertura e mostra o endereço num
diálogo. O túnel não depende do VVBuilder no ar.

#### Campainha (Slack)

Um agente como o dots só lê a fila quando algo o acorda. O cartão **Campainha**, na seção do túnel do MCP, recebe um
webhook de entrada do Slack: crie um app "VVPost" a partir do manifesto que o cartão copia (só o escopo
`incoming-webhook`), instale num canal privado só seu e do agente, e cole o webhook (`https://hooks.slack.com/
services/...`) no cartão ou direto na caixa da conversa do relay no chat central (ali ele vira a campainha e nunca
chega ao agente). No agente, crie um gatilho para mensagem nova nesse canal com autor o app VVPost.

- o webhook é segredo: o VVPost cifra com o cofre do sistema (`safeStorage`) em `<userData>/relay/campainha.json` (só
  do dono) e a tela mostra só o fim; sem cofre, vale até fechar o VVPost. **Tirar a campainha** apaga;
- a campainha só toca com o túnel pronto e o agente parado (`agenteAtivo()` falso), 30 s depois de o pedido entrar na
  fila. A mensagem leva só `VVPost: pedido 42` (ou `VVPost: pedidos 42, 43`): nunca o texto, o endereço ou o token.
  Pedidos próximos dividem um toque (no máximo um por minuto e 30 por hora);
- sem ninguém pegar, toca de novo aos 5, 15 e 30 minutos; 10 minutos depois do quarto toque a conversa diz que o agente
  não atendeu e oferece **Tocar de novo** e **Mandar para o … desta máquina**. Uma recusa do Slack (`no_service`,
  `channel_is_archived`, ...) para a campainha e aparece na conversa com **Colar outro webhook** e **Tentar de novo**;
  um erro de rede tenta de novo em 1 minuto;
- com o plugin do VVBuilder (0.43.0 ou depois), o VVPost também vigia a esteira pelo
  `vvbuilder_pipeline_status { vigia: true }` (a chamada do app não passa pela trava nem conta como uso do agente): quando uma etapa espera o relay, a
  campainha toca `VVPost: etapa da esteira` com as mesmas regras, no mesmo toque de algum pedido. O plugin lê o
  `GET /api/relay/vigia` do VVBuilder (v0.46.0 ou depois), que também não conta como uso do relay; com a campainha
  ligada, testada e sem pedido que o agente deixou de atender, o modo `auto` do VVBuilder conta o relay como ativo. Um
  VVBuilder mais antigo não tem a vigia, e o VVPost olha de novo a cada 5 minutos;
- **Testar** manda um pedido de teste com um código (`T-1234`) na conversa `relay-teste`; o agente responde com
  `responder_pedido` e o cartão mostra **Eventos ok** com o tempo de ida e volta. Sem resposta em 10 minutos, o cartão
  avisa e o pedido de teste é cancelado;
- toda resposta da pessoa acorda o agente: o toque numa opção e o texto no pedido esperando entram na fila; a
  mensagem nova num pedido que o agente ainda segura toca se ele não chamar o MCP em 2 minutos; aprovar o acesso
  (pareamento) toca na hora os pedidos esperando ou, sem nenhum, `VVPost: acesso liberado` uma vez (em até 10
  minutos); a aprovação de uma etapa da esteira toca pela vigia;
- com a campainha ligada, o `instrucoes` do controlador ensina o gatilho ao agente: em `VVPost: pedido N`, chamar
  `proximo_pedido` e responder; a fila vazia diz que o agente pode dormir até o próximo toque;
- sem campainha nada trava: o pedido espera na fila, e com um agente pareado a conversa mostra um aviso com **Colar
  webhook do Slack**, **Configurar campainha** (abre a tela do MCP) e **Não mostrar de novo**.

#### Campainha (GitHub)

Sem Slack, o mesmo cartão toca pelo GitHub. Entre com a conta do GitHub no VVPost (no Explorador), escreva um
repositório privado como `dono/nome` e clique em **Usar o GitHub**. O VVPost cria a branch `vvpost-relay` (com um
arquivo `.vvpost-relay.md`) e abre um PR rascunho "VVPost relay (não juntar)", ou usa o que já está aberto, e cada toque
é um comentário nele com a mesma mensagem (`VVPost: pedido 42`). No agente, crie um gatilho para comentário novo nesse
PR.

- só repositório privado: os comentários ficam visíveis para quem vê o repositório. Nenhum segredo fica guardado: o
  token é o da conta do GitHub, lido a cada toque, e o `campainha.json` guarda só o repositório e o número do PR;
- as regras são as do Slack (carência, insistência, teto, teste e **Eventos ok**). Uma recusa do GitHub (`401`, `403`,
  `404`) para a campainha e mostra o motivo; `5xx` ou sem rede tenta de novo em 1 minuto;
- um canal de cada vez: colar um webhook do Slack tira o GitHub, e **Usar o GitHub** tira o webhook. **Tirar a
  campainha** deixa o PR aberto: feche no GitHub quando quiser.

### Atividade do agente ao vivo

Enquanto um agente usa o MCP no workspace aberto, o painel **Agente · MCP do VVPost** abre no canto da
janela com o log da sessão: cada ferramenta chamada e a resposta, como o agente as vê (`→ write_docs_page
{ file: "docs/guia.md", edits }` e, quando responde, `✓ documentErrors: 0` ou `✗ BLOCKED: ...`), e os
avisos de alteração da IA que pedem revisão. Entra todo pedido do agente ao MCP: as ferramentas de leitura,
busca, execução e edição, e as leituras de resources, skills e prompts. Leituras seguidas da mesma
ferramenta viram uma linha só (`→ get_source ×4 · leituras`), que abre com cada uma. O que o agente lê
direto do disco, com as ferramentas do próprio cliente, não passa pelo MCP e não aparece. O painel tem altura máxima e o log rola (fica na última
linha, a não ser que você suba para ler). Pela alça à esquerda do título ele se arrasta e se ancora no
canto mais perto (um clique na alça troca de canto; o canto fica salvo). A seta recolhe o painel num
botão **Agente**, que mostra o que está rodando e quantas alterações esperam revisão; ele nunca some.
Uns segundos depois da última chamada, sem nada para revisar, ele recolhe sozinho e abre de novo na
próxima. O módulo MCP & IA também guarda a lista da sessão.

Vale para os dois jeitos de ligar o agente: o servidor da barra de status e o `vvpost-mcp` que o
cliente inicia por stdio. Os dois gravam o início e o fim de cada chamada num arquivo por workspace
na pasta temporária do usuário (fora do projeto, nada vai para o Git), e o app acompanha esse
arquivo. Só vai o resumo: nomes dos argumentos, valores curtos e alguns campos da resposta, depois do
Secret Sanitizer e da máscara de dados pessoais. Por isso os argumentos aparecem quando a ferramenta
responde: antes, a linha mostra só o nome dela. `VVPOST_MCP_ACTIVITY=0` no ambiente do `vvpost-mcp`
desliga a gravação.

A barra de status e o módulo MCP & IA também mostram quando o cliente iniciou o `vvpost-mcp` por stdio no workspace
aberto: **MCP: Ativo (CLI)**, com o ponto aceso, mesmo com o servidor do app desligado. Enquanto roda, cada servidor
por stdio deixa um arquivo com o id do processo numa pasta ao lado do arquivo de atividade, e o app conta os que
ainda estão vivos. O clique no toggle continua ligando o servidor HTTP do app, que só os clientes configurados pela
URL precisam. `VVPOST_MCP_ACTIVITY=0` também esconde essa presença.

### Execuções do agente no app

O que o agente roda aparece onde aparecem as execuções que você dispara, marcado como dele:

- **Histórico:** cada `execute_flow` e `execute_dry_run` (lote de cenários, lote de requisições ou requisição avulsa) vira uma entrada,
  com a marca **Agente** e a ferramenta no inspector; o filtro **Agente** lista só essas. O nível é o configurado
  para a origem (Fluxos, Cenários, Requisições), e a máscara é a mesma do app, somada à de dados pessoais do agente.
  O servidor da barra de status grava no banco do app; o `vvpost-mcp` por stdio abre o mesmo arquivo (`vvpost.db` na
  pasta de dados do app, ou `VVPOST_HISTORY_DB`), como o `vvpost run --history`. `VVPOST_MCP_HISTORY=0` no ambiente
  dele desliga.
- **Flow Studio:** com o fluxo aberto (e nada seu rodando), os nós acendem enquanto a execução do agente anda, e o
  resultado fica no canvas, com o aviso de que veio do agente.
- **Testes:** enquanto o agente roda um lote de cenários do conector escolhido ou um fluxo da matriz, as células
  ficam "rodando", como quando você aperta o play; o resultado entra quando cada um termina, com uma faixa dizendo
  que foi o agente.

As execuções chegam ao app pelo mesmo arquivo de atividade, depois do Secret Sanitizer e da máscara de dados
pessoais do agente; saídas e logs grandes de nó vão cortados (o Histórico guarda até o limite dele). `plan: true`
não roda nem mostra nada. O que o agente muda em arquivos (conectores, fluxos, ambientes, docs) já chega às abas
abertas pelo observador do workspace, e as marcas de revisão da IA em `.vvpost/` também: o aviso de revisão se
atualiza quando o agente marca um fluxo sem mudar o arquivo dele.

## Claude Code

```sh
claude mcp add vvpost -- node /caminho/vvpost/out/main/mcp.js --workspace /caminho/do/workspace
```

Para o projeto inteiro, num `.mcp.json` na raiz do repositório do workspace:

```json
{
  "mcpServers": {
    "vvpost": {
      "command": "node",
      "args": ["/caminho/vvpost/out/main/mcp.js", "--workspace", "."]
    }
  }
}
```

Com o servidor em HTTP: `claude mcp add --transport http vvpost http://127.0.0.1:4470/mcp`
(com token: `--header "Authorization: Bearer <token>"`), ou `--transport sse` com
`http://127.0.0.1:4470/sse`.

## Cursor

Em `.cursor/mcp.json` no projeto (ou `~/.cursor/mcp.json` para todos):

```json
{
  "mcpServers": {
    "vvpost": {
      "command": "node",
      "args": ["/caminho/vvpost/out/main/mcp.js", "--workspace", "/caminho/do/workspace"]
    }
  }
}
```

Em HTTP: `{ "mcpServers": { "vvpost": { "url": "http://127.0.0.1:4470/mcp", "headers": { "Authorization": "Bearer <token>" } } } }`.

## GitHub Copilot (VS Code)

Em `.vscode/mcp.json` no workspace (o Copilot usa as ferramentas no modo Agent):

```json
{
  "servers": {
    "vvpost": {
      "type": "stdio",
      "command": "node",
      "args": ["/caminho/vvpost/out/main/mcp.js", "--workspace", "${workspaceFolder}"]
    }
  }
}
```

Em HTTP: `{ "servers": { "vvpost": { "type": "http", "url": "http://127.0.0.1:4470/mcp", "headers": { "Authorization": "Bearer <token>" } } } }`.

Sem Node instalado, use o Electron do VVPost: `"command": "/caminho/do/electron"`, os mesmos
`args` e `"env": { "ELECTRON_RUN_AS_NODE": "1" }`.

## Editar o projeto

A IA conhece o projeto por `get_api_catalog` (com o arquivo de cada conector e a lista de fluxos),
`get_source` e `get_schema`, e o altera com `edit_project`. O lote é uma lista de operações
aplicadas em ordem sobre uma cópia em memória, então uma operação vê o efeito das anteriores (criar
o conector pai e depois os filhos, por exemplo). No fim tudo é validado com os JSON Schemas, a
herança (pai inexistente, ciclos), as credenciais e o leak guard do commit, e só então os arquivos
são gravados; com qualquer erro, nada muda e cada erro aponta a operação (`ops[3] (upsertEndpoint)`).

As operações de conector, endpoint e cenário valem do mesmo jeito num conector guardado como
fluxo-base: a camada de escrita grava nos fluxos dele, só os arquivos que mudam (o endpoint novo
ganha o arquivo dele ao lado da base). Renomear uma base ou mudar o arquivo dela é com `upsertFlow`.
Uma credencial literal num fluxo (auth, nó OAuth2, mTLS ou header sensível) é recusada como num conector.

| Operação | O que faz |
| --- | --- |
| `upsertConnector {connector, file?}` | Cria ou substitui o conector inteiro. Sem `file`, o conector novo nasce no formato do workspace, como no app e no import: num workspace sem arquivos `.connector.obk`, vira [fluxo-base](flows.pt-BR.md#herança-entre-fluxos) em `flows/<id>/` (o `edit_project` acrescenta o `migrateConnector` no fim do lote, e grava como `.connector.obk` se a conversão não passar nas regras da IA, como um `{{SEGREDO}}` num header do endpoint); senão, `connectors/<id>.connector.obk`. Um conector existente fica no arquivo atual. |
| `patchConnector {id, set}` | Troca `name`, `description`, `version`, `extends` ou `config`; `null` remove. `config` mescla por chave (mudar a `baseUrl` não exige reenviar a `auth`), e `headers` mescla pelo nome, no formato `{"Nome": "valor"}` (`null` remove um header; a lista `[{name, value}]` é aceita e convertida). |
| `moveConnector {id, newId?, extends?, file?}` | Renomeia (o `extends` dos filhos e os nós dos fluxos acompanham, e o arquivo e o `.md` também, se seguiam o nome padrão), troca o pai (`null`: vira raiz) ou muda de pasta. Num fluxo-base, renomear leva também a pasta, o id e o `extends` dos fluxos de requisição e as diretivas `{{> connector ...}}` e `{{> endpoint ...}}` de `docs/`, numa chamada só. |
| `deleteConnector {id}` | Apaga o conector e o `.md`; recusado se alguém herda dele. Avisa dos fluxos que o usam. |
| `upsertEndpoint {connectorId, endpoint, keepScenarios?, index?, folder?}` | Cria ou substitui pelo id. Sem `bodySchema`, `query` ou `queryParams`, os já declarados ficam, com um aviso (`null` tira), e um corpo JSON mandado como texto é gravado como objeto. Sem `endpoint.scenarios`, os cenários que já existiam ficam. Uma consulta de banco nova que cabe num `.sql` vira `databases/<banco>/<folder>/<id>.sql` ([Bancos de dados](databases.pt-BR.md#consultas-em-arquivos-sql)). |
| `deprecateEndpoint {connectorId, endpointId, sunset, successor?}` | Marca o endpoint como obsoleto: `deprecated: true`, uma nota com a data (`sunset`, `AAAA-MM-DD`) e o substituto na descrição (chamar de novo troca a nota) e os headers `Deprecation`, `Sunset` e `Link` (RFC 8594, quando o `successor` é uma URL) nos exemplos de resposta 2xx. |
| `moveEndpoint {connectorId, endpointId, toConnectorId?, newId?, index?}` | Muda de conector, de id ou de posição; os fluxos acompanham. |
| `deleteEndpoint`, `upsertScenario`, `deleteScenario` | Endpoints e cenários de teste (`{id, name, overrides?, assertions}`). |
| `setBodyField {connectorId, endpointId, path, field}` | Cria, troca ou remove (`field: null`) um campo do schema do corpo pelo caminho (`cliente.nome`, `itens[].sku`), sem escrever JSON Schema: `field` é `{type, required?, description?, enum?, format?, items?, default?, example?, minimum?, maximum?, minLength?, maxLength?, pattern?}`. É o que monta o formulário tipado do app. |
| `setQueryParam {connectorId, endpointId, name, param}` | Cria, troca ou remove (`param: null`) um parâmetro de query documentado do endpoint (`queryParams`: os que a API aceita e o pedido não manda), sem mandar o endpoint inteiro: `param` é `{description?, required?, schema?}`, e `type`, `format`, `enum` e `example` fora de `schema` entram nele. A definição de um parâmetro posta em `query` (que guarda os valores que o pedido manda) no `upsertEndpoint` ou no `upsertFlowNode` vai para `queryParams`. |
| `upsertSchema {name, schema}`, `setSchemaField {name, path, field}`, `deleteSchema {name}` | [Schemas compartilhados](catalog.pt-BR.md#schemas-compartilhados) (`schemas/<name>.schema.obk`), citados com `{"$ref": "schema:<name>"}`. Mudar um muda todos os endpoints que o citam; `setBodyField` num corpo que é `{"$ref": "schema:X"}` muda o `X`. Com `fillExamples: true`, o `setSchemaField` também põe o campo novo (com `field.example`, ou um valor vazio do tipo) nos exemplos de resposta que citam o schema, inclusive numa lista, e o tira deles com `field: null`. Sem ele, um campo opcional novo (pelo `setSchemaField` ou numa propriedade nova do `upsertSchema`) volta com um aviso que lista os exemplos que citam o schema e não têm o campo, porque eles seguem válidos mas mostram a resposta de antes. Um lote que tira um campo obrigatório e cria outro no mesmo objeto sem `required` volta com um aviso: se é um renome, o campo novo precisa de `required: true`. `deleteSchema` é recusado se alguém ainda cita o schema no fim do lote (uma op depois, no mesmo lote, pode tirar a citação). `get_source { kind: "schema" }` lista e lê os schemas, com os usos. |
| `extractSchemas {minUses?}` | Migração: toda entrada de `$defs` igual em `minUses` (padrão 2) schemas ou mais vira schema compartilhado, citado no lugar das cópias. |
| `setBodySchema {connectorId, endpointId, schema?, fromBody?}` | Troca o `bodySchema` inteiro (`null` remove) ou, com `fromBody: true`, gera do corpo padrão do endpoint. O schema atual e os campos já vêm em `get_api_catalog` com `connectorId`. |
| `upsertEnvironment {environment, overwriteValues?}` | Cria o ambiente ou mescla variáveis; sem `overwriteValues`, o valor, o tipo e o `isSecret` das que já existem ficam. |
| `setVariable {environmentId, name, value?, secret?, description?, placeholder?, overwrite?}`, `deleteVariable`, `deleteEnvironment` | Variáveis e ambientes. `secret: true` grava `__REQUIRED_SECRET__`. |
| `renameVariable {from, to, environmentId?}` | Renomeia uma variável em todos os ambientes que a têm (ou só em `environmentId`), na mesma posição. O valor de uma secreta vai junto para o nome novo no cofre local, sem passar pela IA. As citações `{{...}}` mudam com `replaceReferences` (ou `rename`). |
| `upsertFlow {flow, file?}`, `deleteFlow {id}` | Fluxos inteiros (`flow.json`). Um nó de requisição que já existe mantém o `bodySchema`, a `query` e os `queryParams` que o novo não trouxer, como no `upsertFlowNode`. Para mudar um fluxo que já existe, as ops por partes abaixo evitam reenviar o arquivo inteiro. |
| `patchFlow {id, set}` | Troca `name`, `description`, `version`, `extends`, `order`, `defaults`, `hints`, `requiresAuth` ou `deprecated` sem mexer nos nós; `null` remove (o `name` fica). No fluxo-base de um conector (`loja-api`), `name`, `description` e `version` vão pelo `patchConnector`. Quando a `version` de um conector muda e o documento do projeto estava na versão antiga, ele acompanha (`docsVersion` na resposta). |
| `upsertFlowNode {flowId, node, index?, after?}`, `deleteFlowNode {flowId, nodeId}` | Cria ou troca um nó pelo id; o nó de requisição que troca outro mantém o `bodySchema`, a `query` e os `queryParams` que não trouxer, com um aviso (`null` tira) (o nó novo entra em `index`, ou no fim; com `after`, também ganha a aresta `after → nó`). Apagar o nó leva as arestas dele. |
| `setFlowEdges {flowId, edges}` | Troca as arestas do fluxo (`[{from, to, branch?}]`; `[]` remove todas); aresta para um nó que não existe é recusada. |
| `upsertFlowCase {flowId, case, index?}`, `deleteFlowCase {flowId, caseId}` | Um caso do fluxo ([casos do fluxo](flows.pt-BR.md#casos-do-fluxo)): `{id, name, vars?, assertions?, expectError?}`. Vários cenários do mesmo caminho viram um fluxo com um caso cada. |
| `setFlowDependsOn {flowId, caseId?, dependsOn}` | O que roda antes do fluxo (ou, com `caseId`, do caso): `"<fluxo>"`, `"<fluxo>#<caso>"` ou `"#<caso>"`; vazio ou `null` remove ([ordem entre fluxos](flows.pt-BR.md#ordem-entre-fluxos)). |
| `migrateConnector {id}` | Converte um conector `.connector.obk` em [fluxos](flows.pt-BR.md#converter-conectores-em-fluxos) (uma base e um fluxo por endpoint, em `flows/<id>/`), com a mesma herança resolvida; a doc vai junto. Um conector que não cabe no formato de fluxo é recusado com o motivo. |
| `writeDoc {connectorId, markdown}` | O `.connector.vvpost.md` do conector (`""` apaga). |
| `replaceReferences {from, to, in?, code?}`, `writePage {file, edits \| markdown}` | A troca do `replace_references` e uma página de `docs/` (como no `write_docs_page`) no mesmo lote do catálogo, tudo ou nada. As trocas vêm antes das outras ops, e um `find` copiado da página de antes da troca ainda acha o trecho. Uma mudança de API inteira, como renomear um campo, acrescentar outro com `setSchemaField { fillExamples: true }` e contar no guia, cabe numa chamada. Com `code: true` (e `--repo`), ou `code: ["src/", "tests/"]` para limitar a algumas pastas ou arquivos (quando o termo também é de outra API, como um parâmetro de terceiro), a troca chega também aos arquivos de texto versionados do repositório de código (código, testes, README; fora o workspace, `.claude/` e `.vvpost/`), no mesmo lote tudo ou nada, e a resposta os lista em `code`: sem script de troca à parte. |
| `rename {from, to, in?}` | Renomeia uma integração numa op: o conector cujo id é o nome antigo (`moveConnector`), as variáveis com o nome como palavra (`TRANSNORTE_API_KEY` vira `NORTELOG_API_KEY`, com `renameVariable`) e o nome em todas as caixas (`TransNorte`, `transnorte`, `TRANSNORTE`, `trans-norte`) nos fluxos, conectores, schemas e páginas, pelo `replaceReferences`. A resposta traz `renamed` e, com `--repo`, `inCode`: os arquivos e linhas do repositório de código que ainda têm o nome antigo, para o agente trocar lá sem procurar. |

A mesma camada (`src/main/project`, `applyProjectOps`) grava o import do Postman no app, que
também usa `storeSecret` para mandar os valores ao vault. A IA não tem essa operação.

### Migrar uma coleção do Postman pela IA

Quando o importador do app não resolve sozinho (coleção grande, hierarquia que precisa de ajuste,
requests repetidas que deveriam virar cenários), passe o JSON para a IA e peça a migração:

1. `import_postman { collection, environments? }` converte e devolve as operações (`ops`), um resumo
   e os avisos (scripts ignorados, auth não suportada). Nada é gravado.
2. A IA ajusta as operações: renomeia ids, muda o `extends`, junta requests como cenários de um
   endpoint, apaga duplicadas, escreve a documentação.
3. `edit_project { ops, dryRun: true }` confere; sem `dryRun`, grava.

`import_postman` com `apply: true` grava direto; `onConflict: "merge"` acrescenta endpoints e
variáveis a conectores e ambientes que já existem, e `"replace"` substitui os documentos.

### Levar um projeto para outro pela IA

`export_project` devolve o pacote em `bundle` (com `summary` e `warnings`), e `import_bundle`
recebe o objeto ou o texto do arquivo noutro projeto. Os ids que já existem seguem o modo de
cada mapa de conflitos, pela chave que aparece no plano: `merge` (padrão) acrescenta só o que é
novo e mantém o fluxo do projeto, `rename` importa ao lado com outro id (os nós dos fluxos
acompanham) e `replace` regrava. Se o pacote trouxer um valor numa variável secreta, a IA não
grava o valor: ele entra no sanitizer e a variável fica em `pendingSecrets` para o usuário.

### Uma auth para várias APIs

Quando duas APIs usam a mesma auth, a IA monta uma base de auth só, sem `baseUrl`. Cada API vira
uma base com `"extends"` para a auth e a própria `baseUrl` ([flows.md](flows.pt-BR.md#herança-entre-fluxos)).
O `get_api_catalog` mostra a auth com as APIs como filhas em `tree`, e o login roda uma vez para
as duas. Se a auth fica no Compartilhado de um workspace com projetos, ela vale para todos os
projetos, e dentro deles aparece com `readOnly`.

O mesmo vale para a documentação de um workspace com projetos: o modelo salvo na raiz
(`save_docs_template` sem `project`) aparece em todos os projetos como `shared:<arquivo>`, e um
logo que não está no projeto (`"logo": "docs/assets/marca.svg"`) vem do Compartilhado. Assim os
PDFs de todos os projetos saem no mesmo padrão, com a marca num lugar só.

### Regras da escrita pela IA

- **Fluxos e conectores só pelas ferramentas, nunca pelo arquivo.** A instrução do servidor, a skill
  `editar-fluxos-e-conectores`, a descrição do `edit_project` e o trecho do `install_agent_rules` dizem ao agente
  que esses arquivos mudam só pelo `edit_project`: escrito à mão, o `.obk` ou o JSON pula a validação, a revisão de auth e de
  código e o histórico. O app e o servidor sabem o que o VVPost gravou (um registro por usuário, fora do projeto,
  com a versão de cada fluxo e conector gravado pelo app, pelo MCP e pelo CLI). O que muda no disco sem estar
  nesse registro, e não é igual ao HEAD do Git (checkout, pull), foi editado por fora:
  - a próxima resposta do MCP traz `externalEdits { files: [{file, problems?}], hint }`, uma vez por versão do
    arquivo, com o que o `vvpost validate` reprova nele, e manda refazer pelo `edit_project`;
  - o app mostra um aviso com o arquivo e, se ficou inválido, o motivo (o arquivo inválido já fica fora do catálogo).

  O trecho do `AGENTS.md`/`CLAUDE.md` ganhou essa regra (`<!-- vvpost:edit-by-mcp -->`): num repositório com o
  trecho antigo, o servidor volta a oferecer o `install_agent_rules`, que só acrescenta a regra.

  Um projeto que ainda tem arquivos em JSON (conectores, fluxos, ambientes ou schemas), que o VVPost não abre mais e
  deixa fora do catálogo, ganha mais uma linha nas instruções, com a conta, pedindo ao agente que ofereça
  `backend_contract { action: "project" }`, que troca cada um pelo `.obk` no mesmo lugar sem perda (`check: true` só
  mostra). O agente não converte por conta própria. A linha só aparece com o `backend_contract` no perfil e a edição
  ligada.

- **Nenhum valor de segredo passa pela IA.** Variáveis secretas são criadas com
  `__REQUIRED_SECRET__` e o usuário preenche os valores no app (Git › pendências) ou importando o
  ambiente do Postman pelo app. Os valores secretos de uma coleção mandada a `import_postman` não
  são gravados e entram no sanitizer, então não voltam nem em mensagens de erro. A IA também não
  transforma um segredo em texto puro, nem cria variável de nome de credencial (`*_TOKEN`,
  `*_PASSWORD`...) com valor.
- **Nada de credencial nos arquivos.** O lote é recusado, sem ecoar o valor, se um arquivo ganhar
  credencial literal (auth, passphrase, header sensível sem `{{VAR}}`), um valor do vault em
  qualquer codificação, uma chave PEM ou uma credencial que o sanitizer conhece.
- **`[REDACTED_SECRET]` é preservado.** O que a IA leu mascarado volta, ao gravar, ao valor que
  estava no mesmo lugar do arquivo (casando endpoints, cenários e nós pelo id); sem valor anterior
  ali, é erro.
- **Código de fluxo escrito pela IA exige revisão.** Um fluxo com nós Python ou de plugin que a IA
  criou ou mudou (só o código conta; renomear não) fica "aguardando revisão" no mesmo
  `.vvpost/mcp-review.local.json`, com a chave `flow:<id>`. Até o usuário aprovar no painel de
  revisão do Catálogo, salvar o fluxo no Flow Studio ou rodar `--approve-review`, `execute_flow` só aceita `plan: true` nele: sem isso, a IA
  rodaria código arbitrário na máquina do usuário escrevendo um nó Python. O código aprovado fica
  registrado por hash em `.vvpost/mcp-reviewed.local.json` (fora do Git), e um fluxo com código que
  ninguém revisou nesta máquina (editado à mão ou vindo de um `git pull`, por exemplo) ganha a marca na próxima vez que o MCP ou o painel olham os fluxos.
- **`{{SEGREDO}}` não entra em fluxos**: um nó pode mandar o valor para qualquer URL quando o
  usuário rodar o fluxo. Nós com código (Python, plugin) escritos pela IA geram um aviso para o
  usuário revisar. Num [fluxo-base](flows.pt-BR.md#herança-entre-fluxos), a exceção é a auth da base: os
  `defaults` (auth, mTLS e headers) e os nós de login e OAuth2 podem citar segredos, como o
  `config.auth` de um conector. Um endpoint (nó de requisição) não pode, nem num header: um
  `Authorization: Bearer {{TOKEN}}` escrito no endpoint é recusado com
  `num fluxo, a credencial vem da auth do conector do nó`. Ponha o header nos `defaults.headers` da
  base ou use a auth dela. Por isso um conector `.connector.obk` com `{{SEGREDO}}` num header de
  endpoint não é convertido pelo `upsertConnector` e continua como está. Essa regra vale só
  para o que a IA escreve: pelo app, o usuário pode pôr o `{{SEGREDO}}` no header do endpoint.
- **Mudanças de auth e destino exigem revisão.** Quando um lote muda, num conector com credencial,
  a auth, o mTLS, os headers de credencial, as referências a segredos ou a origem da `baseUrl` ou
  da URL de token/login (inclusive pela variável de ambiente que ela usa), o conector fica
  "aguardando revisão" em `.vvpost/mcp-review.local.json` (fora do Git). Até o usuário revisar,
  `execute_dry_run` só aceita `plan: true` nele e o catálogo do MCP marca `review`. Desligar a
  verificação do certificado do servidor (`tls.insecure` no conector, `insecureTls` num endpoint ou
  num nó de requisição) também pede revisão, com ou sem credencial: a IA pode ligar a opção, mas só
  dispara com ela depois que o usuário confirmar.
- **Destino e chave de um ambiente seu não pedem revisão.** A exceção é o conector que tira tudo de
  ambientes que você configurou: a `baseUrl` (e a URL de token ou de login, quando absoluta) começa por
  uma `{{VARIÁVEL}}` comum, todo segredo citado é declarado num desses ambientes, os headers de
  credencial são só `{{REF}}`, e não há mTLS nem `insecureTls`. Assim a IA monta o projeto, aponta para
  `{{LOJA_URL}}` com `{{LOJA_API_KEY}}` e roda os cenários sem esperar você: ela só escolhe entre os
  destinos e as chaves que você já deu, sem escrever host nem ver o valor. Não vale um ambiente que a IA
  escreveu, neste lote ou antes (o VVPost guarda quais em `.vvpost/mcp-ai-environments.local.json`, fora
  do Git), até você mudá-lo no app. Uma marca de antes, como a do host que veio da spec importada, sai
  quando o conector passa a apontar só para o ambiente (`reviewCleared` na resposta).
- **Revisar no app.** Assim que a IA faz uma alteração dessas, o aviso aparece no topo do log do agente,
  em qualquer tela, com **Ver detalhes** (o que se confirma e o diff do arquivo desde a última revisão,
  com o botão de abrir o conector no Catálogo ou o fluxo no Flow Studio) e **Aprovar** ali mesmo. Ele
  fica até ser resolvido: o tempo não o tira e recolher o painel só o resume no botão (**1 para
  revisar**). Resolvido, o log guarda como saiu: aprovado ali, ou resolvido em outro lugar (salvo no
  editor, aprovado no Catálogo ou pela linha de comando). O Catálogo mostra o painel "Alterações da IA para revisar", com o que se
  confirma em cada item (a auth e o destino efetivos do conector, com a herança, ou os nós de código
  do fluxo) e os botões **Aprovar** e **Aprovar todas**. Salvar o conector no editor também conta como
  revisão, e `node out/main/mcp.js --workspace <pasta> --approve-review` aprova tudo pelo terminal (com a
  [política central](#política-central-módulo-enterprise) mandando aprovar no console, só o console aprova). Sem isso, uma IA poderia
  trocar a `baseUrl` para outro host e disparar com o token real. Renomear e reorganizar não pedem
  revisão.

O modelo de ameaça é o de um cliente que só fala com o VVPost pelo MCP. Os valores ficam no
[cofre local](security-model.pt-BR.md#cofre-local), cifrado e fora da pasta do workspace: um agente com
acesso só à pasta do projeto (o Claude Code nela, por exemplo) não acha nenhum valor ali, e o
arquivo do cofre sozinho não abre sem a chave do cofre do sistema.

## Secret Sanitizer

Toda saída das ferramentas, inclusive mensagens de erro, passa pelo sanitizer antes de ir para o
cliente, e o texto final passa de novo como rede de segurança. Credencial real vira
`[REDACTED_SECRET]`; uma referência `{{NOME}}` (sozinha ou depois do esquema, `Bearer {{NOME}}`)
continua visível, porque é o nome da variável e não o valor. São três camadas:

1. **Valores conhecidos.** Os valores do cofre local, as variáveis `isSecret` e as
   de nome sensível (`*_PASSWORD`, `*_TOKEN`, `*_SECRET`, `*_KEY`...), literais escritos na auth
   ou em headers sensíveis dos conectores, e tudo o que o dispatcher vê passar: headers e
   parâmetros sensíveis das requisições (inclusive o header do `inject` de um login), tokens
   devolvidos pelos fluxos OAuth2 e de login e cookies de `Set-Cookie`. Cada valor é procurado
   também em URL-encode, form-encode, JSON-escape, base64 e hex. JSON com `\u` escapes é lido antes de
   comparar.
2. **Estrutura.** Valor de header, campo JSON, parâmetro de query ou form, ou par `chave=valor`
   em texto cujo nome é de credencial (`Authorization`, `Cookie`, `password`, `client_secret`,
   `access_token`, `api_key`...).
3. **Formato.** JWT, chave privada PEM, `Bearer`/`Basic`/`Token` seguido da credencial, usuário e
   senha na URL e tokens de provedores (AWS, GitHub, GitLab, Slack, Stripe, OpenAI/Anthropic,
   Google, npm).

Além de mascarar, o servidor fecha os caminhos para a IA extrair um segredo de forma indireta:

- `overrides` e `assertions` enviados pela IA não podem referenciar variáveis secretas
  (`{{CLIENT_SECRET}}`, `{{$totp:SEED}}`): segredos só entram pela auth do conector.
- As asserções da IA rodam sobre a resposta já sanitizada. Um `matches: "^ab"` sobre um token
  refletido pela API não revela nada pelo passou/falhou.
- O corpo é sanitizado inteiro e só depois cortado (4000 caracteres): um segredo no limite do
  corte não sai pela metade.
- Com conector, a URL só aceita caminhos na origem da `baseUrl` (regra do Quick Request), então a
  IA não manda a credencial herdada para outro host.

Dados pessoais são outra camada, antes do sanitizer: os campos marcados com `x-sensitive` nos
schemas do projeto vêm como `[REDACTED_PII:<tipo>]` em todo dado de execução (respostas, `select`,
asserções, `captures`, saída e logs dos nós, eventos de webhook), e a detecção por padrão é
opcional. A IA não tira a marca pelo `edit_project`. Detalhes em
[dados pessoais para o agente](security-model.pt-BR.md#dados-pessoais-para-o-agente).

Limites: um segredo com menos de 4 caracteres só é mascarado quando é o valor inteiro (senão
toda ocorrência de "abc" sumiria das respostas), e uma API que devolve o segredo transformado
(invertido, cifrado, com hash) não é reconhecida. A garantia vale para o que o VVPost entrega ao
agente: um agente que também tem terminal ou leitura de arquivos alcança o que o usuário do sistema
alcança, e o MCP não impede que ele *use* a auth de um conector dentro dos limites acima
([ler e usar um segredo](security-model.pt-BR.md#ler-um-segredo-e-usar-um-segredo)). Os testes adversariais estão em
`test/mcp.test.ts`, os da edição em `test/mcp-edit.test.ts` e `test/project-ops.test.ts`, e o teste
ponta a ponta do binário em `scripts/e2e-mcp.mjs`.
