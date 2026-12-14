<!-- vvpost:translation-of d15425e77d34 -->
[English](tests.md) · **Português**

# Cenários de teste: a matriz cenário × ambiente

![Matriz de cenários por ambiente](assets/screenshots/cenarios.png)

Os cenários são testes *table-driven* de um endpoint: o endpoint define a requisição
uma vez e cada cenário só diz o que muda (corpo, headers, query, parâmetros de rota) e o que
espera da resposta. O módulo **Cenários de teste** (`Ctrl+5`) roda o lote em um ou mais
ambientes e mostra a matriz, com uma linha por cenário e uma coluna por ambiente. O mesmo motor
roda os cenários no CLI (`vvpost run`, [cli.md](cli.pt-BR.md)) e pelo MCP (`execute_dry_run`,
[mcp.md](mcp.pt-BR.md)).

## Onde ficam

Os cenários moram no arquivo do conector, em `endpoints[].scenarios` (schema
[`connector.json`](../packages/schemas/schemas/connector.json)), e vão para o Git junto com ele:

```json
{
  "id": "charge_customer",
  "method": "POST",
  "path": "/charges",
  "body": { "amount": 1000, "method": "PIX" },
  "scenarios": [
    {
      "id": "pix_ok",
      "name": "Sucesso com PIX",
      "assertions": [
        { "target": "status", "operator": "equals", "expected": 201 },
        { "target": "body.status", "operator": "equals", "expected": "PENDING" }
      ]
    },
    {
      "id": "valor_invalido",
      "name": "Erro: valor inválido",
      "overrides": { "body": { "amount": -10, "method": "PIX" } },
      "assertions": [
        { "target": "status", "operator": "equals", "expected": 400 },
        { "target": "body.error", "operator": "equals", "expected": "INVALID_AMOUNT" }
      ]
    },
    {
      "id": "sem_auth",
      "name": "Erro: sem auth",
      "overrides": { "headers": null },
      "assertions": [{ "target": "status", "operator": "equals", "expected": 401 }]
    }
  ]
}
```

## Overrides

| Campo | Efeito |
| --- | --- |
| `body` | Substitui o corpo padrão do endpoint. |
| `headers` | Mescla com os headers herdados. `null` tira todos os herdados e a auth (o caso "sem auth"); um header com valor `null` tira só aquele. |
| `query` | Mescla com a query do endpoint; um parâmetro `null` é removido. |
| `pathParams` | Valores dos `{nome}` do caminho, codificados para URL (`a b` vai como `a%20b`). |
| `rawPathParams` | Nomes de `pathParams` que vão como estão, sem codificar: `"pathParams": { "codigo": "%E0" }, "rawPathParams": ["codigo"]` manda `/pedidos/%E0` cru, para testar o 400 de um caminho malformado (sem ele, o `%` vira `%25` e o servidor recebe um texto qualquer). |
| `config` | Só em endpoint com `plugin` (gRPC, Kafka...): mescla com `plugin.config`, campo a campo; `null` tira o campo. |

Tudo aceita `{{VAR}}` do ambiente. O resto da requisição (baseUrl, headers, auth, mTLS) vem da
herança do conector, como no Quick Request. Um endpoint com `plugin` é chamado pelo adapter do
plugin, e as asserções leem o `data` dele como corpo ([plugins.md](plugins.pt-BR.md#protocolos-no-quick-request-e-nos-cenários)).

## Asserções

Cada asserção tem `target`, `operator` e, menos em `exists`, `notExists` e `matchesExample`, `expected`.

- **`target`**: `status`, `responseTimeMs`, `body`, `body.<caminho>` (com `[0]` para listas e `.length` para o tamanho) ou
  `headers.<nome>`.
- **`operator`**: `equals`, `notEquals`, `lessThan`, `lessThanOrEqual`, `greaterThan`,
  `greaterThanOrEqual`, `contains`, `matches` (expressão regular), `exists`, `notExists` e
  `matchesSchema` (o `expected` é um JSON Schema, com o mesmo validador do Catálogo, ou um
  [schema compartilhado](catalog.pt-BR.md#schemas-compartilhados) citado com `{"$ref": "schema:Pedido"}`) e
  `matchesExample`. `matchesExample` só vale com `target` `body` e não leva `expected`: o corpo
  segue o `schema` do [exemplo de resposta](mock.pt-BR.md#exemplo-conferido-pelo-schema) do mesmo status
  da resposta. Se o exemplo declara `Content-Type`, a resposta precisa trazer um só, do mesmo tipo (os
  parâmetros, como `charset`, não contam): header duplicado ou outro tipo falha. Um exemplo sem schema
  mas com `Content-Type` confere só o header. Sem exemplo para aquele status, a asserção falha e diz por quê.
- **`actual`** no resultado vem com o tipo da resposta (`500`, não `"500"`).

### Expectativa por ambiente

Uma asserção com `environments` só vale nesses ambientes; fora deles ela nem aparece no
resultado. Assim o mesmo cenário espera 401 num ambiente e 200 em outro:

```json
"assertions": [
  { "target": "status", "operator": "equals", "expected": 200, "environments": ["env.hml"] },
  { "target": "status", "operator": "equals", "expected": 401, "environments": ["env.prod"] }
]
```

## Cenários encadeados

Um cenário pode depender de outros do mesmo conector e usar o que eles devolveram:

```json
{
  "id": "consultar",
  "name": "Consulta a cobrança criada",
  "dependsOn": ["charge_customer/pix_ok"],
  "overrides": { "pathParams": { "chargeId": "{{$capture.chargeId}}" } },
  "assertions": [{ "target": "status", "operator": "equals", "expected": 200 }]
}
```

e, no cenário `pix_ok`, `"capture": { "chargeId": "body.id" }`.

- `dependsOn` lista `<endpoint>/<cenário>`. As dependências rodam antes, no mesmo ambiente, e
  entram no lote mesmo se o filtro não as escolheu.
- `capture` guarda valores da resposta (`status`, `body`, `body.<caminho>` ou `headers.<nome>`)
  com um nome. Os dependentes, diretos ou indiretos, leem com `{{$capture.<nome>}}` em qualquer
  campo que aceite `{{VAR}}`; o valor entra como texto.
- Se uma dependência não passa, o dependente não é enviado e sai com `DEPENDENCY_FAILED`. Um
  ciclo, ou um cenário inexistente em `dependsOn`, é erro do lote.

O editor de cenários do app edita os três (abaixo), e o arquivo e a IA pelo MCP continuam
valendo.

## Gate de acesso (`requiresAuth`)

O endpoint diz se exige credencial: `"requiresAuth": true` (sem ela, a API responde 401 ou 403) ou
`false` (é público). A importação e o `vvpost sync` preenchem pelo `security` da operação na spec
OpenAPI ([import-export.md](import-export.pt-BR.md#importar-openapi-e-swagger)); num fluxo de requisição o
campo fica na raiz do fluxo, ao lado de `scenarios`. Sem o campo, nada muda.

O `vvpost run` (e a matriz do app e o `run_scenarios` do MCP) confere sozinho:

- **Exige auth:** acrescenta ao endpoint o cenário `$sem-credencial`, que chama o endpoint sem a
  auth do conector, sem os headers de credencial (`Authorization`, `Cookie`, `X-Api-Key`...) e sem
  corpo, e passa com 401 ou 403. Os `{nome}` do caminho usam o valor de um cenário do endpoint
  (fora os que vêm de `{{$capture...}}`) ou `00000000-0000-0000-0000-000000000000`, que passa
  numa restrição de rota de texto ou de GUID. Rota com outra restrição (`{id:int}`): ponha o
  valor num cenário.
- **Público:** os cenários do endpoint rodam sem credencial, então um endpoint que passou a exigir
  auth falha neles. Um header de credencial escrito no próprio cenário vai. Sem cenários, entra o
  `$sem-credencial`, que passa com qualquer status menos 401 e 403; num login, em que 401 é a
  resposta certa para dados inválidos, escreva o cenário.

Com um filtro de cenários (`--scenario`, `scenarioIds`), o `$sem-credencial` só roda se for pedido
pelo nome. Ele não fica no arquivo, e a regra de lint `endpoint-requires-auth` (info) aponta os
endpoints que ainda não dizem se exigem auth.

No Quick Request, o endpoint público também vai sem credencial, a não ser que a aba peça a auth
([quick-request.md](quick-request.pt-BR.md#conectores-no-quick-request-headless-auth-binding)).

## Grupos e filtros

Cenários, fluxos e casos de fluxo levam `tags` (os grupos, como as categorias do NUnit e os traits
do xUnit). No CI, o `vvpost run` escolhe ou tira testes por elas, e o MCP faz o mesmo pelo argumento
`filter` do `execute_dry_run` e do `execute_flow`.

```json
{ "id": "pix_ok", "name": "PIX aprovado", "tags": ["smoke", "pagamentos"], "assertions": [ ... ] }
```

Um caso de fluxo herda as tags do fluxo e soma as dele. Tag usa letras, números e `. _ : -`, e a
comparação ignora maiúsculas. No app, as tags ficam no editor de cenários e no painel do fluxo no
Flow Studio (com nenhum nó selecionado), e a tela de Testes filtra a matriz por tag. Pelo MCP, a
operação `setTestTags` do `edit_project` grava as tags sem reenviar o teste.

```bash
vvpost run --tag smoke                         # só os testes com a tag smoke
vvpost run --tag smoke,contrato                # smoke ou contrato
vvpost run --exclude-tag lento                 # tudo, menos os lentos
vvpost run --skip pedidos/cancelar --skip flow.checkout#cartao-recusado
vvpost run --filter "tag=smoke & !(tag=lento | id~pagamento)"
```

O `--filter` segue o `dotnet test --filter`: condições `campo op valor` juntas com `&` (e), `|`
(ou), `!` (não) e parênteses. Os campos são `tag`, `id`, `name`, `kind` (`scenario` ou `flow`),
`connector`, `endpoint` e `flow`; os operadores, `=` (com `*` para qualquer trecho), `!=`, `~`
(contém) e `!~`. Um valor sozinho é uma tag (`--filter smoke` é `tag=smoke`), e um valor com espaço
vai entre aspas.

**O que acontece com o `dependsOn`.** Escolher e tirar são diferentes:

- Escolher (`--tag`, `--filter`) não quebra as cadeias: a dependência de um teste escolhido roda
  mesmo sem a tag, antes dele, como já acontece com o `--scenario` e o `--flow`.
- Tirar (`--exclude-tag`, `--skip`) vale mais: o teste tirado nunca roda, e quem depende dele,
  direta ou indiretamente, também não, porque rodaria sem o que precisa. Esses testes aparecem no
  fim da saída como **excluídos pelo filtro**, com o motivo (`depende de pedidos/criar: tag lento
  excluída`), entram no JUnit como `skipped` e não mudam o código de saída.

Para nunca rodar um teste, mesmo como dependência, use `--exclude-tag` ou `--skip`; um `!tag=lento`
no `--filter` só deixa de escolher. Um filtro que não escolhe nenhum teste é erro de uso (código 2),
para uma tag com erro de digitação no CI não passar em branco.

## Perfis de execução

Um perfil dá nome a um jeito de rodar os testes: os ambientes, a seleção (conectores, cenários,
fluxos, tags e a expressão do `--filter`), a concorrência e a massa. Os perfis ficam em
`.vvpost/profiles.json`, versionado com o projeto, para o time, o CI e os agentes rodarem o "smoke em
homologação" do mesmo jeito:

```json
{
  "$schema": "https://vvpost.dev/schemas/v1/profiles.json",
  "profiles": [
    {
      "id": "smoke-hml",
      "name": "Smoke em homologação",
      "environments": ["hml"],
      "select": { "tags": ["smoke"], "excludeTags": ["lento"] },
      "concurrency": 4
    },
    {
      "id": "regressao",
      "name": "Regressão completa",
      "environments": ["all"],
      "data": "massa/clientes.csv",
      "vars": { "API_VERSION": "v2" }
    }
  ]
}
```

| Campo | O que faz |
| --- | --- |
| `environments` | Como o `--env`; `all` roda em todos os ambientes. |
| `select` | `connectors`, `scenarios`, `flows`, `tags`, `excludeTags`, `skip` e `filter`, os mesmos das opções do `vvpost run`. Sem ele: todos os testes. |
| `concurrency`, `data`, `history` | Como `--concurrency`, `--data` (caminho dentro do projeto) e `--history`. |
| `vars` | Como o `--var`, só para variável que não é secreta: o arquivo vai para o Git, então variável marcada `isSecret` em algum ambiente é recusada. Segredo continua vindo do cofre ou do `--secrets`. |
| `reports` | `junit`, `json`, `html` e `markdown`, como `--junit`, `--json`, `--html` e `--markdown`, para o `vvpost run`. |

- **CLI:** `vvpost run --profile smoke-hml`. Opções na linha de comando somam com o perfil: os
  filtros (`--tag`, `--skip`...) se juntam, uma expressão do `--filter` vale junto com a do perfil
  (`&`), e `--env`, `--concurrency`, `--data` e os relatórios (`--junit`, `--json`, `--html`, `--markdown`) trocam os do perfil. `vvpost list
  --profiles` lista os perfis com quantos testes cada um escolhe, e o `vvpost validate` confere todos.
- **App:** na tela de Testes, o seletor **Perfil** ao lado dos ambientes aplica o perfil; mexer
  depois marca **alterado**, com **Salvar** (grava por cima do perfil) e **Salvar como perfil…** (um
  novo a partir da tela). O último perfil escolhido fica lembrado nesta máquina.
- **MCP:** `execute_dry_run` e `execute_flow` aceitam `profile` (os cenários ou o fluxo rodam com os
  ambientes, o filtro, a massa e as vars do perfil; o `filter` da chamada vale junto com o dele), o
  `get_api_catalog` lista os perfis em `profiles`, e o `edit_project` grava com as operações
  `upsertProfile` e `deleteProfile`.

Perfil que cita ambiente, conector ou fluxo que não existe mais não roda (erro de uso, código 2); tag
que não marca nenhum teste ou `skip` de teste removido é aviso. As regras de lint
`profile-stale-reference` e `profile-selects-nothing` mostram o mesmo no editor e no CI.

## Relatórios de execução

O resultado de uma execução vira relatório em quatro formatos, todos do mesmo objeto e depois do
Secret Sanitizer e da máscara de PII: **HTML** (um arquivo só, para ler e mandar para alguém),
**Markdown** (o resumo do job do CI e do comentário do PR), **JUnit** e **JSON**. Todos trazem os
totais por ambiente, as asserções passadas e falhadas, a duração com p50 e p95 e as falhas
agrupadas pelo motivo, com esperado e recebido de cada asserção; o HTML também traz a matriz teste ×
ambiente e os testes mais lentos.

- **CLI:** `vvpost run --html relatorio.html --markdown resumo.md`, ao lado de `--junit` e `--json`
  (o perfil também define os quatro em `reports`). `vvpost report relatorio.json --html …` gera os
  formatos de um JSON já salvo. Detalhes em [cli.md](cli.pt-BR.md#relatórios-e-o-secret-sanitizer).
- **App:** **Exportar relatório**, na barra de resultado da tela de Testes (o que a matriz mostra,
  cenários e fluxos, com o perfil escolhido) e no detalhe de uma execução do Histórico, salva em
  HTML, PDF (o HTML impresso), Markdown, JUnit ou JSON.
- **MCP:** a resposta do `execute_dry_run` em lote continua resumida e ganha `assertions` (passadas
  e falhadas) e, com mais de um ambiente, `byEnvironment` (os totais de cada um). Gerar arquivo de
  relatório fica com o CLI.

## Histórico comparado e regressões

Cada teste tem uma chave estável entre execuções, a mesma do `--skip` e do relatório:
`scenario:<conector>/<endpoint>/<cenário>@<ambiente>` e `flow:<fluxo>#<caso>@<ambiente>`, com `#<iteração>`
na execução orientada a dados. O Histórico guarda o resultado de cada teste por execução (resultado,
duração, motivo e a mensagem da falha, pelo Secret Sanitizer e pela máscara de PII), com o perfil, o
commit e o branch da execução, e a mesma retenção das execuções.

Comparar duas execuções separa, teste a teste:

| Seção | Quando |
| --- | --- |
| **Regressões** | passou na referência e falhou agora (falha, erro ou fluxo pulado pela dependência) |
| **Corrigidos** | falhou na referência e passou agora |
| **Continuam falhando** | falhou nas duas |
| **Novos** e **Removidos** | só agora ou só na referência (tirado pelo filtro não é removido) |
| **Mais lentos** | passou nas duas e levou mais de 1,5× e 200 ms a mais que na referência |
| **Instáveis** | alternou entre passar e falhar 3 ou mais vezes nas últimas 10 execuções iguais (só com o Histórico) |

A referência padrão é a última execução terminada **igual**: a do mesmo perfil ou, sem perfil, da mesma
seleção (o mesmo lote de cenários do conector nos mesmos ambientes, o mesmo fluxo e caso no mesmo ambiente
ou o mesmo comando do `vvpost run`). Os limites de "mais lento" mudam no perfil, em
`compare: { "slowerRatio": 2, "slowerMinMs": 500 }`. A comparação não depende do banco: o motor compara
dois relatórios, e o CI compara com o JSON do job anterior sem SQLite.

- **CLI:** `vvpost run --baseline anterior.json` (o artefato do job anterior) ou `--baseline last` (a
  última execução igual no Histórico, gravada com `--history`) põe a comparação no terminal, no JSON
  (`comparison`), no HTML (a seção e a marca "regrediu" na matriz) e no Markdown.
  `--fail-on-regression` sai com 1 só se algo piorou (regressão ou teste novo falhando): a suíte legada
  com falhas conhecidas fica verde até quebrar algo que passava. `vvpost report compare antes.json
  depois.json` compara dois relatórios sem rodar nada ([cli.md](cli.pt-BR.md#comparar-com-a-execução-anterior)).
- **App:** no Histórico, a aba **Comparar com…** de uma execução de cenários, de fluxo ou do CLI
  mostra as seções acima contra a anterior igual (ou outra que você escolher) e, numa regressão de
  cenário, o corpo das duas respostas lado a lado; **Exportar relatório** do Histórico já sai com a
  comparação. O filtro **Perfil** mostra só as execuções de um perfil. Na tela de Testes, o detalhe
  de um cenário ou fluxo traz a **linha do tempo** das últimas 20 execuções em cada ambiente, e a
  célula da matriz ganha "regrediu" ou "instável". Rodar a tela inteira com um perfil escolhido (sem
  mexer nele) grava o perfil na execução; um cenário avulso não conta como o perfil.
- **MCP:** `baseline: "last"` no `execute_dry_run` (os cenários do conector) e no `execute_flow`
  devolve `comparison` com `regressions` (a chave e o motivo) e `fixed`, para o agente saber se a
  mudança dele quebrou algo.

## Execução orientada a dados

Um arquivo de dados faz o lote inteiro rodar uma vez por linha, em cada ambiente marcado. Serve CSV com cabeçalho (vírgula, ponto e vírgula ou tab, aspas
no padrão RFC 4180) ou JSON com uma lista de objetos, até 5.000 linhas.

```csv
valor,status
150,200
-5,400
```

- Cada coluna vira variável da iteração: `{{valor}}` e `{{$data.valor}}`, por cima das variáveis
  do ambiente (uma coluna `BASE_URL` troca a URL só naquela linha). `{{$iteration}}` é o número
  da linha, a partir de 1.
- O `expected` de uma asserção também lê a linha: `"expected": "{{status}}"` sozinho vira o valor
  com o tipo do JSON (`400` é número, `true` é booleano); no meio de um texto, entra como texto.
- `dependsOn` e `capture` ficam dentro da iteração: a dependência roda na mesma linha, e o que ela
  capturou não passa para a linha seguinte.
- No app, **Arquivo de dados…**, ao lado dos ambientes, escolhe o arquivo. A célula da matriz
  mostra quantas iterações passaram (`2/3`) e o detalhe tem os botões das iterações (`#1`, `#2`…)
  para ver cada uma. O **x** volta a rodar sem o arquivo. **Rodar no runner** fica desligado
  com um arquivo de dados.
- No CLI, `vvpost run --data casos.csv` (ou `.json`). O texto e o JUnit marcam a iteração
  (`#2`), e o JSON traz `iteration` em cada resultado e `data` no lote
  ([cli.md](cli.pt-BR.md#opções-de-run)).

### Cenário com a própria massa

Um cenário com `data` roda uma vez por linha da massa dele, com a expectativa por linha, em vez de
um cenário por caso. `data` é uma lista de objetos ou o caminho de um CSV ou JSON do projeto:

```json
{
  "id": "cep",
  "name": "CEP por linha",
  "data": "massa/ceps.csv",
  "overrides": { "body": { "entrega": { "cep": "{{cep}}" } } },
  "assertions": [{ "target": "status", "operator": "equals", "expected": "{{esperado}}" }]
}
```

As colunas entram em `{{coluna}}` e `{{$data.coluna}}`, e `{{$row}}` é o número da linha. Cada
linha é um resultado com `row` (o texto e o JUnit mostram `cep[3]`). Cenário com massa não é
`dependsOn` de outro, e um arquivo que não existe deixa o cenário em `CONFIG_ERROR` sem enviar nada.
Pelo MCP, o `execute_dry_run` devolve uma linha por cenário em `tables` (`rows`, `passed`) e só as
linhas que divergem, e o `generate_data` monta a massa de um campo pelo schema do catálogo.

## Fluxos na matriz

Um fluxo de vários nós ([flows.md](flows.pt-BR.md)) também é um teste: ele roda inteiro, e o que confere
são os nós `condition` com `failWhenFalse` (asserções) e o `poll` das requisições, que falha com
`POLL_TIMEOUT` quando a condição não vale a tempo. Um fluxo como "solicitar o desconto e acompanhar o
status até sair de Em andamento" é um fluxo, não um cenário.

Na lista de endpoints do módulo, os fluxos comuns que usam o conector (um nó de requisição dele ou o
`extends`) vêm junto, com a marca **FLUXO** no lugar do método. Um fluxo que usa três conectores
aparece nos três; fluxos-base e fluxos de requisição não entram, porque já são o conector e os
endpoints. Na matriz, os fluxos ficam no grupo **Fluxos**, uma linha por fluxo e uma coluna por
ambiente, com o que cada um confere na coluna de asserções:

- **Rodar** executa os cenários e os fluxos marcados (`Rodar 2 cenários e 2 fluxos`). Cada fluxo
  roda uma vez por ambiente pelo mesmo motor do Flow Studio e do `vvpost run --flow`, até
  **Fluxos em paralelo** ao mesmo tempo (padrão 4, de 1 a 16, lembrado na máquina; no CLI,
  `--concurrency`). Fluxo com nó webhook roda sozinho no fim. **Cancelar** para todos.
  O arquivo de dados não muda os fluxos, como no CLI. **Rodar no runner** leva os cenários e os
  fluxos da tela (`--connector` e `--flow` no runner), e o relatório preenche as células dos dois.
- Um fluxo com casos ([flows.md](flows.pt-BR.md#casos-do-fluxo)) tem uma linha por caso (`Desconto ·
  Sem saldo`), com as asserções e o erro esperado do caso na coluna de asserções; o inspector mostra
  as variáveis do caso e, na execução, o nó do erro esperado como **esperado** e o que o caso
  conferiu e não valeu.
- A célula diz **passou** (com a duração), **falhou** (o nome do nó: asserção, polling esgotado ou
  status HTTP de erro) ou o tipo do erro (`rede`, `config`), com as mesmas cores dos cenários.
- Clicar no fluxo ou numa célula mostra no inspector o arquivo, o que ele confere, o resultado em
  cada ambiente e, na execução escolhida, o nó que falhou em destaque e cada nó com status,
  requisição, status HTTP e as tentativas do polling. **Abrir no Flow Studio** abre o fluxo no canvas.
- **Só falhas** mantém os fluxos que não passaram em algum ambiente.

## Dicas vivas

A causa de um erro conhecido (saldo, cadastro, limite em outro sistema) mora numa seção da
documentação, e o endpoint ou o fluxo aponta para ela com `hints`. Quando um resultado casa, a dica
aparece ao vivo no detalhe da célula, no nó do fluxo (Testes e Flow Studio), no `vvpost run` e no MCP,
com a prévia da seção e **Abrir na doc**, que abre a página já na âncora.

```json
"hints": [
  { "doc": "docs/descontos.md#erros-da-concessao" },
  { "doc": "docs/descontos.md#saldo", "title": "Saldo da campanha", "when": { "status": 422, "code": "HTTP_STATUS" } }
]
```

- `doc`: a página (relativa ao workspace) e, depois do `#`, a âncora da seção (`{#id}` no título ou o
  slug dele). Sem âncora, vale a página inteira.
- **Sem `when`, numa seção com tabela**, a dica aparece num erro (status 4xx/5xx ou código de erro)
  quando uma linha da tabela tem uma célula igual ao status, ao código do erro ou a um valor do corpo
  da resposta (até 4 níveis, sem diferenciar maiúsculas; crase e negrito na célula não atrapalham).
  A tabela não tem formato fixo: as colunas são as que a página já usa. Vale a linha com mais
  células iguais; o título é a linha e a prévia é o cabeçalho com ela.

  ```markdown
  ## Erros da concessão {#erros-da-concessao}

  | Status | Código | Causa | O que fazer |
  | --- | --- | --- | --- |
  | 422 | `SALDO_INSUFICIENTE` | Campanha sem saldo | Ponha saldo no cotawebs |
  | 409 | ORCAMENTO_DUPLICADO | Orçamento já usado | Gere outro código |
  ```

- **Num sucesso** (HTTP 200), só aparece a dica ligada a um campo com `field`: a doc fala do resultado
  que você escolheu, não de cada valor que a resposta traz.
- `field` fixa o campo do corpo cujo valor a tabela procura (`body.statusCode`, `body.retorno.messageCode`),
  com sucesso ou erro. Uma dica por campo mostra cada um com a sua linha, e o título começa pelo campo
  (`statusCode: 8 · Sem saldo`). É o caso de uma API que devolve 200 com um status interno no corpo.
- `row` fixa a linha pelo texto de uma célula, para quando o erro não cita nada da tabela.
- Uma célula cita o valor quando é igual a ele ou começa por ele e um separador (`8 - Sem saldo`,
  `422 Unprocessable`).
- Num fluxo, o detalhe da execução mostra uma dica só, a do resultado: a do último nó que terminou com
  dica (o status final do polling, por exemplo), em **Resultado de <nó> na doc**. O hover da célula cita
  essa mesma dica.
- **Com `when`**, ele decide: `status` (um ou uma lista), `code` (o código do erro, como `TIMEOUT`
  ou `HTTP_STATUS`) e `assertions` (as mesmas dos cenários, sobre a resposta), todos juntos. A
  prévia é a linha da tabela que casar ou, sem ela, a seção (cortada).
- Num fluxo, `flow.hints` vale para os nós de requisição e `when.node` escolhe o nó pelo nome. As
  dicas do endpoint também valem no nó que chama o endpoint.
- `title` troca o título (padrão: a linha da tabela, ou o título da seção).
- O lint `hint-doc-missing` ([lint.md](lint.md)) acusa a dica cuja página ou âncora não existe.

 ## No app
## No app

- **Rodar N cenários** executa os cenários marcados em todos os ambientes marcados, 4 requisições por vez,
  pelo mesmo dispatcher e pela mesma auth do Quick Request (o token em cache é dividido).
  `Ctrl+Enter` roda e `Esc` cancela. Cada linha tem uma caixa para entrar ou sair do lote, cada
  endpoint marca os dele e a do cabeçalho marca ou desmarca todos. **Rodar no runner** manda o
  lote inteiro, então fica desligado com algum cenário ou fluxo desmarcado.
- Clicar num cenário mostra no inspector o que ele manda e confere, mesmo antes de rodar: o
  endpoint, os overrides, as asserções e o resultado em cada ambiente, que abre o detalhe da
  célula. Dali dá para **Rodar este cenário**, **Editar cenário** e **Abrir endpoint**.
- Cada célula abre o detalhe. A primeira asserção que falhou vem em destaque, com esperado e
  recebido lado a lado; as outras ficam em **Ver todas as N asserções**. O detalhe tem **Abrir
  endpoint** (no Catálogo), **Abrir no Quick Request**, **Inspecionar resposta** e **Editar
  cenário**.
- O tipo de falha muda a aparência da célula e vem no detalhe: **falha de asserção** (vermelho
  cheio, com quantas falharam), **falha de transporte** (rede, timeout, TLS: vermelho tracejado,
  `rede`), **erro de configuração** (segredo sem valor, conector, auth, dependência: amarelo,
  `config`) e **bloqueio de política** (azul, `política`). O Histórico usa as mesmas cores.
- Pelo botão direito numa célula dá para executar de novo só ela, copiar as asserções que falharam ou
  abrir o cenário no Quick Request
  (`Ctrl+Shift+Enter`) com a URL montada, os headers e o corpo do cenário, no mesmo conector e
  ambiente.
- **Editar cenários**, o lápis de cada linha e o **+** de cada endpoint abrem o editor de
  overrides (corpo, headers com "remover herdado", sem headers herdados, query e parâmetros de
  rota), de encadeamento e de asserções, que grava o arquivo do conector. Em **Encadeamento**,
  **Depende de** lista os outros cenários do conector e **Captura** guarda valores da resposta
  com um nome (a origem é conferida antes de salvar); trocar o id de um cenário atualiza o
  `dependsOn` de quem dependia dele. Abaixo de cada asserção, os ambientes do workspace: nenhum
  marcado vale em todos, e marcar alguns grava `environments`. No Quick Request, o menu da requisição
  tem **Gerar cenário de teste a partir da request**: o que difere do endpoint vira override.
- O botão direito num endpoint ou cenário também gera a documentação daquele nível
  ([catalog.md](catalog.pt-BR.md#documentação-rica)).
- Cada lote vai para o **Histórico** (`Ctrl+9`) com as requisições de cada cenário, no nível
  configurado ([quick-request.md](quick-request.pt-BR.md#histórico)).
- Com o módulo Enterprise e um Control Plane configurado, **Rodar no runner** manda o workspace
  sem segredos para um runner da organização, com os cenários e os fluxos que estão na tela,
  mostra a saída ao vivo e preenche a mesma matriz
  ([cli.md](cli.pt-BR.md#execução-remota)). Antes de enviar, uma confirmação mostra o destino (o
  Control Plane e o projeto), a pasta com o número de arquivos e o tamanho, os ambientes com os
  nomes dos segredos que o runner vai resolver, os conectores e o escopo. Os valores do vault
  local não aparecem nem saem da máquina, e cancelar não envia nada.
