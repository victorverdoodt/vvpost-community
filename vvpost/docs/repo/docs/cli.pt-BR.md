<!-- vvpost:translation-of ff48a05049f4 -->
[English](cli.md) · **Português**

# CLI para CI/CD (`vvpost`)

O `vvpost` roda os cenários de teste e os fluxos do workspace sem abrir o
app, para pipelines de CI/CD. Ele não é uma reimplementação: usa o mesmo motor do app (dispatcher
Undici, auth headless com herança, Context Engine, plugins e Secret Sanitizer), que fica em
`packages/core` (pacote `@vvpost/core`) e roda em Node puro. O que passa no app passa no CI, e vice-versa.

## Instalação e execução

Três jeitos de ter o `vvpost`, todos com o mesmo motor:

| Jeito | Comando | Requisito |
| --- | --- | --- |
| Pacote npm | `npx vvpost run ...` (ou `npm i -g vvpost`) | Node {{> value packages/cli/package.json#engines.node version}} ou mais novo |
| Com o app instalado | `vvpost run ...` (no `.deb` fica em `/usr/bin/vvpost`; nos outros sistemas, veja [packaging.md](packaging.pt-BR.md#o-comando-vvpost-no-instalador)) | Nada além do app: roda no Electron dele com `ELECTRON_RUN_AS_NODE=1` |
| Do código-fonte | `npm ci && npm run build && node out/main/cli.js run ...` | Node {{> value package.json#engines.node version}} ou mais novo |

O pacote npm traz também o servidor MCP como `vvpost-mcp` (as mesmas opções de `node out/main/mcp.js`).
Como ele é gerado e publicado está em [packaging.md](packaging.pt-BR.md#pacote-npm-do-cli-npx-vvpost).

## Comandos

| Comando | O que faz |
| --- | --- |
| `vvpost run` | Roda cenários e fluxos e escreve o relatório. Sem filtros, roda os cenários de todo conector que tem cenários e todo fluxo do workspace (os fluxos-base e de requisição contam como os conectores e endpoints que são, sem rodar duas vezes). |
| `vvpost report` | Gera os formatos de um relatório JSON já salvo, sem rodar nada: `vvpost report relatorio.json --html relatorio.html --markdown resumo.md --junit junit.xml`. Serve para montar o HTML de um artefato de um job antigo. `vvpost report compare antes.json depois.json` compara dois relatórios ([regressões](#comparar-com-a-execução-anterior)). Sai com 2 se o arquivo não for um JSON do `vvpost run`. |
| `vvpost projects` | Lista os [projetos do workspace](git-workspace.pt-BR.md#projetos) e marca o atual. `--json -` devolve em JSON. |
| `vvpost list` | Lista conectores (com os cenários de cada um, já com a herança, e o arquivo, que num fluxo-base é o da base), ambientes e fluxos. `--json -` devolve em JSON. `--profiles` lista os [perfis de execução](tests.pt-BR.md#perfis-de-execução) com quantos testes cada um escolhe. |
| `vvpost migrate` | Converte conectores `.connector.vvpost.json` (com os endpoints dentro) para [fluxos](flows.pt-BR.md#converter-conectores-em-fluxos): uma base por conector e um fluxo de requisição por endpoint, um por arquivo, com a doc movida para o lado da base. O schema copiado em vários endpoints (import antigo do OpenAPI) vira [schema compartilhado](catalog.pt-BR.md#schemas-compartilhados) em `schemas/`. `--dry-run` só mostra o que mudaria, `--connector <id>` (repetível) limita a conversão e `--json -` devolve o plano em JSON. Conectores compartilhados e os que não cabem no formato de fluxo ficam como estão, com o motivo. Sai com 2 se a conversão for recusada (nada é gravado). Com `--obk`, troca os arquivos do projeto em JSON (conectores, fluxos, ambientes e schemas) pelo par em Open Backend no mesmo lugar (`x.connector.obk`, `x.flow.obk`, `x.env.obk`, `X.schema.obk`): só apaga o JSON depois de conferir que o `.obk` volta ao mesmo valor, e o que não volta fica em JSON, com o motivo. O VVPost não abre mais esses arquivos em JSON, então este é o caminho de volta para o catálogo; os arquivos novos do projeto nascem em `.obk`. `--to-json` faz o caminho de volta (cada `.obk` para o par em JSON, com o `$schema`), para uma ferramenta que só lê o formato antigo. |
| `vvpost doctor` | A [prontidão](readiness.pt-BR.md) do workspace: por ambiente e de uma vez, o segredo sem valor, a variável que o ambiente não define, a URL inválida e a API que não abre conexão (só TCP, nada é enviado), com os segredos do CI aplicados. `--env` limita, `--no-probe` não abre conexão e `--json -` devolve em JSON. Sai com 2 se houver bloqueio. |
| `vvpost validate` | Confere JSON, schemas e a herança de todos os arquivos do workspace, e se a documentação acompanha as definições: diretiva do documento do projeto ou seção `{#id}` do `.md` de um conector apontando para o que não existe, corpo padrão fora do `bodySchema`, [exemplo de resposta](mock.pt-BR.md#exemplo-conferido-pelo-schema) fora do `schema` dele os [plugins declarados](plugins.pt-BR.md#plugins-declarados-no-workspace) em `vvpost.plugins.json` e os [perfis de execução](tests.pt-BR.md#perfis-de-execução) em `.vvpost/profiles.json`. Sai com 2 se algum tiver problema. O cenário que confere um status 4xx (teste negativo, que manda corpo inválido de propósito) não é conferido com o schema. O corpo de outro cenário fora do schema é aviso; com `--strict`, conta como problema. Com `--lint`, os erros do lint também reprovam e os avisos dele aparecem; com `--lint --strict`, os avisos do lint também reprovam, e `--fail-on <nível>` (`error`, `warn`, `info` ou `hint`) escolhe o nível. |
| `vvpost lint` | Confere as [regras de estilo e os erros comuns](lint.pt-BR.md) do projeto: as do ruleset do time em `.vvpost/ruleset.yaml` (formato do Spectral, regras por JSONPath) ou as do `vvpost:recommended`, e as de OpenAPI na spec exportada quando o ruleset pede. Saída em texto, JSON, JUnit e SARIF ([abaixo](#vvpost-lint)). Sai com 2 em achado de nível `error` ou com ruleset inválido. Complementa o `validate`: `vvpost validate --lint` roda os dois, e os erros do lint também reprovam. |
| `vvpost export` | Grava o pacote do VVPost (`.vvpost.bundle.json`) do workspace ou de uma seleção, ou, com `--format`, uma coleção do Postman (com os ambientes do Postman ao lado) ou uma spec OpenAPI 3.1 ([formatos](import-export.pt-BR.md#exportar-para-o-postman-e-openapi)), ou, com `--format zip`, a pasta do projeto ou do workspace inteiro num `.vvpost.zip` ([abaixo](#zip-do-workspace-ou-do-projeto)), sem nenhum valor de segredo. Sai com 1 se a exportação for recusada por segredo. |
| `vvpost import <arquivo \| pasta \| URL>...` | Importa pacotes do VVPost, coleções/ambientes do Postman, specs OpenAPI 3.x/Swagger 2.0 (JSON ou YAML, arquivo ou URL), exportações do Insomnia, coleções do Bruno (pasta, `.bru` ou JSON), HAR, WSDL, `.proto` e schema GraphQL (o servidor também: `grpc://host:porta` pelo reflection, a URL `/graphql` pela introspecção) ([formatos](import-export.pt-BR.md#importar-do-insomnia-do-bruno-de-har-e-de-wsdl)) no workspace, e abre um `.zip` do VVPost como workspace ou projeto ([abaixo](#zip-do-workspace-ou-do-projeto)), pela mesma camada de escrita do app. Com `--reimport <conector>`, relê a spec de onde o conector veio e mescla o que mudou ([Reimportar a spec](import-export.pt-BR.md#reimportar-a-spec)). Sai com 2 se algum arquivo tiver problema (nada é gravado). |
| `vvpost sync` | Sincroniza o projeto com a spec OpenAPI gerada pelo código, com `--check` para o CI, e a documentação com o diff do código ([abaixo](#vvpost-sync)). |
| `vvpost webhooks` | Liga o [servidor local de webhooks](webhooks.pt-BR.md) até o `Ctrl+C`: escreve uma linha por evento e por disparo e roda os disparos dos hooks. Opções: `--port`, `--env` (ambiente das assinaturas e dos disparos), `--secrets` e `--var` como no `run`, `--json -` (NDJSON, sem headers nem corpo) e `--tunnel` / `--tunnel-id <id\|auto>` (URL pública por um [Dev Tunnel](dev-tunnels.pt-BR.md)). |
| `vvpost search <pergunta>` | Busca por relevância nas seções das páginas, no catálogo e nos fatos do código, tudo local, com a linha que casa; `--focus <id>` mostra o que está ligado a um objeto ([abaixo](#vvpost-search)). Sai com 1 quando nada casa. |
| `vvpost call [<endpoint>]` | Chama um endpoint do catálogo pelo terminal, com a credencial do cofre e as travas do servidor MCP ([abaixo](#vvpost-call)). Sem argumentos, lista os ambientes, os endpoints e os schemas. |
| `vvpost mock` | Liga o [mock server](mock.pt-BR.md) até o `Ctrl+C`: cada endpoint responde com os exemplos de resposta salvos nele, em `basePath` + `path`. Opções: `--port` (padrão `$VVPOST_MOCK_PORT` ou `4490`), `--connector` (repetível) e `--json -` (NDJSON). Escreve as rotas no stderr e uma linha por requisição no stdout. |
| `vvpost guard` | O leak guard do commit pelo app para commits feitos fora dele: confere o que está no index do Git (o próximo commit) contra os vaults de todos os projetos do workspace, em qualquer codificação, e recusa credencial literal num conector ou fluxo, chave privada PEM e o `.vvpost/secrets.local.json` do formato antigo. Sai com 1 se achar, citando arquivo e variável, nunca o valor. `--all` confere todos os arquivos versionados (para o CI ou a primeira vez), `--json -` devolve em JSON e `--install` instala o hook de pre-commit no repositório (o mesmo do menu do Git no app), que usa o `vvpost` do PATH ou, sem ele, o CLI de quem instalou. Um pre-commit que não é do VVPost não é sobrescrito: a mensagem mostra a linha a acrescentar. |
| `vvpost plugin <subcomando>` | Para quem publica plugins: `keygen --out <arquivo.key>` cria a chave de assinatura (Ed25519 e ML-DSA-65, pós-quântica), `sign <pasta> --key <arquivo.key>` grava `vvpost-plugin.sig.json`, `pack <pasta> [--key] [--out]` gera o `.zip` (assinando antes) e mostra o SHA-256 e a entrada do registro, e `verify <pasta\|pacote>` confere a assinatura (0 válida, 1 sem assinatura ou inválida). Para quem escreve: `dev <pasta>` recarrega a cada gravação e mostra (em JSON com `--json -`) o que cada página desenhou ou o erro, com a captura ([o ciclo de desenvolvimento](plugins.pt-BR.md#o-ciclo-de-desenvolvimento-vvpost-plugin-dev)). Para o catálogo: `build`, `check-entry`, `submit` (monta do commit, assina e abre o pull request no índice), `search`, `info`, `install` e `sources`. Não precisa de workspace. Veja [Publicar um plugin](plugins.pt-BR.md#publicar-um-plugin). |
| `vvpost <namespace> <comando>` | Os comandos de um plugin ligado (`contributes.commands`), como `vvpost vvbuilder jobs`: `vvpost <namespace>` lista os comandos e `--help` mostra os argumentos. Credencial do conector pelo cofre, `--env`, `--workspace`, `--project`, `--json` e `--yes` (comando destrutivo pergunta antes). Sai com 0, 1 (o plugin falhou), 2 (uso) ou 3 (política). Com uma página com containers no mesmo plugin, `vvpost <namespace> containers status|up|stop|down|connect`. Veja [Comandos na CLI e ferramentas no MCP](plugins.pt-BR.md#comandos-na-cli-e-ferramentas-no-mcp). |
| `vvpost schema <conector>/<endpoint>` | Mostra e edita os campos do corpo do endpoint (o `bodySchema` do formulário tipado) sem escrever JSON Schema ([abaixo](#vvpost-schema)). |
| `vvpost docs` | Gera a documentação rica em Markdown, com diagramas Mermaid, do projeto, de um conector, de um endpoint ou de uma request (a mesma do "Gerar documentação" do app). Com `vvpost.docs.json`, o projeto sai como o [documento do projeto](documentation.pt-BR.md), no padrão do modelo. Nenhum valor de segredo entra. |
| `vvpost docs init` | Cria o modelo (`vvpost.docs.json`) e o documento-fonte (`docs/projeto.md`); `--template` (`api-guide`, `c4`, `arc42`, `diataxis`, `adr` ou um do projeto) e `--title`. |
| `vvpost docs templates` | Lista os modelos de documentação. |
| `vvpost docs export` | Grava a documentação como site HTML estático (ou no formato de um exportador de plugin, como o MkDocs) na pasta do destino do `vvpost.publish.json`, com a página Mudanças; `--target`, `--out`, `--label`, `--force`. Guia em [publish.md](publish.pt-BR.md#no-ci-vvpost-docs-export). |
| `vvpost docs files` | Grava os `.md` do repositório (README, guias) a partir das páginas-fonte do projeto (`repository` no `vvpost.docs.json`), com as diretivas no lugar e os diagramas Mermaid como imagem; `--check` só confere e sai com 1 quando um arquivo está fora de dia (para o CI). Guia em [documentation.md](documentation.pt-BR.md#arquivos-do-repositório). |
| `vvpost docs translated` | Marca traduções (`pagina.<idioma>.md`) como em dia com a página nativa de agora, depois de conferir o texto: o mesmo do **Marcar como em dia** do app. |
| `vvpost connect [repositório]` | Liga um repositório de código ao VVPost num passo ([abaixo](#vvpost-connect)): registra o servidor MCP nos clientes de IA e grava a regra do VVPost no `CLAUDE.md`/`AGENTS.md` dele. |
| `vvpost secrets list \| set \| rm \| approve` | Os valores das variáveis secretas no [cofre local](security-model.pt-BR.md#cofre-local), sem o app ([abaixo](#vvpost-secrets)). |
| `vvpost login <url>` | VVPost Enterprise: registra a organização pelo endereço do Control Plane, confirma o host e confere o login ([abaixo](#vvpost-login)). |
| `vvpost docs agents` | Mostra o trecho de `CLAUDE.md`/`AGENTS.md` que manda a IA documentar no VVPost; com `--out <arquivo>`, acrescenta ao arquivo uma vez só. |
| `vvpost docs skills --out <repositório>` | Grava as receitas do VVPost (montar o projeto, renomear uma integração, deprecar um endpoint, testar com massa) em `.claude/skills` do repositório; o Claude Code lista nome e descrição e carrega a receita quando a tarefa bate. O `vvpost connect` e o `install_agent_rules` também gravam. |

Todos os comandos aceitam `--workspace <pasta>` (padrão: `$VVPOST_WORKSPACE` ou a pasta atual) e
`--project <id>` (padrão: `$VVPOST_PROJECT`). Num workspace com [projetos](git-workspace.pt-BR.md#projetos),
uma pasta de dentro de um projeto vale o projeto, e `--project` escolhe outro.

### Opções de `run`

| Opção | Efeito |
| --- | --- |
| `--workspace <pasta>` | Workspace VVPost (padrão: `$VVPOST_WORKSPACE` ou a pasta atual). |
| `--env <ids>` | Ambientes, separados por vírgula ou repetindo a opção; `all` usa todos. Os cenários formam a matriz cenário × ambiente, como no app; cada fluxo roda uma vez por ambiente (e, com `cases`, uma vez por caso). Sem `--env`, roda sem ambiente. |
| `--connector <id>` | Só os cenários deste conector (repetível). |
| `--scenario <filtro>` | Só `<endpoint>` ou `<endpoint>/<cenário>` (repetível), em todo conector escolhido. |
| `--flow <id ou arquivo>` | Só este fluxo (repetível). Com `--connector` e sem `--flow`, nenhum fluxo roda, e vice-versa. |
| `--tag <tags>` | Só os testes (cenários, fluxos e casos) com alguma destas tags, separadas por vírgula ou repetindo a opção. Junto com `--connector`, `--scenario` e `--flow`, vale dentro do que eles escolheram. Veja [Grupos e filtros](tests.pt-BR.md#grupos-e-filtros). |
| `--exclude-tag <tags>` | Testes com estas tags não rodam, nem quem depende deles (`dependsOn`); saem no relatório como excluídos, sem falhar. |
| `--skip <teste>` | Não roda este teste nem quem depende dele (repetível): `<endpoint>/<cenário>`, `<conector>/<endpoint>/<cenário>`, `<fluxo>` ou `<fluxo>#<caso>`; `*` casa qualquer trecho (`pedidos/*`). |
| `--filter <expressão>` | Expressão como a do `dotnet test --filter`: `"tag=smoke & !(tag=lento \| id~pagamento)"`. Erro na expressão é erro de uso (código 2). |
| `--profile <id>` | Roda com um [perfil de execução](tests.pt-BR.md#perfis-de-execução) de `.vvpost/profiles.json`: os ambientes, a seleção, a concorrência, a massa e as vars dele. Filtros na linha de comando somam com os do perfil; `--env`, `--concurrency`, `--data`, `--junit`, `--json`, `--html` e `--markdown` trocam os dele. Perfil que não existe, ou que cita ambiente, conector ou fluxo que não existe, é erro de uso (código 2). |
| `--secrets <arquivo>` | Segredos num JSON `{ "<ambiente>": { "VAR": "valor" } }`, somados aos do [cofre local](security-model.pt-BR.md#cofre-local) da máquina. |
| `--catalog <arquivo>` | Conectores compartilhados, somente leitura (repetível). Aceita a resposta de `GET /api/v1/catalog?project=<id>` do Control Plane, uma lista de conectores ou um conector só. Veja [Catálogo centralizado no CI](#catálogo-centralizado-no-ci). |
| `--var NOME=valor` | Troca o valor de uma variável em todo ambiente que a declara, por exemplo a URL de um deploy de preview (repetível). Uma variável cujo valor cita outra (`API_URL` = `{{BASE_URL}}/api`) também recebe o valor dado aqui. |
| `--data <arquivo>` | CSV com cabeçalho ou JSON (lista de objetos): os cenários rodam uma vez por linha, com as colunas em `{{coluna}}` e `{{$data.coluna}}` e o número da linha em `{{$iteration}}`. Os fluxos rodam uma vez, como sem a opção. Veja [execução orientada a dados](tests.pt-BR.md#execução-orientada-a-dados). |
| `--junit <arquivo>` | Grava o relatório JUnit XML. |
| `--json <arquivo>` | Grava o relatório JSON; `-` escreve no stdout no lugar da saída de texto. |
| `--html <arquivo>` | Grava o [relatório HTML](#relatórios-e-o-secret-sanitizer): um arquivo só, sem script nem recurso de fora, para ler e mandar para alguém. |
| `--markdown <arquivo>` | Grava o resumo em Markdown (até 64 KB) para o `$GITHUB_STEP_SUMMARY` e o comentário do PR. |
| `--report-url <url>` | Onde o HTML vai estar publicado (o artefato do job): o Markdown aponta para ele. Sem a opção, o link é o nome do arquivo de `--html`. |
| `--baseline <arquivo\|last>` | Compara com um relatório JSON salvo (o do job anterior) ou, com `last`, com a última execução do mesmo perfil (ou do mesmo comando) no histórico do `--history`. Regressões, corrigidos, mais lentos e instáveis vão para o terminal e para os relatórios ([regressões](#comparar-com-a-execução-anterior)). |
| `--fail-on-regression` | Com `--baseline`: sai com 1 só se algo piorou (passava e falhou, ou teste novo que falha); falha que já existia na referência não muda o código de saída. Erro de configuração (2) e interrupção (130) continuam. |
| `--quiet` | Mostra só as falhas e o resumo. Cada cenário que falhou, e cada nó de fluxo com erro, mostra embaixo o método e a URL como foram montados (com os `pathParams` já codificados e os `{{VAR}}` ainda por resolver). |
| `--no-color` | Sem cores (também com `NO_COLOR`, ou quando a saída não é um terminal). |
| `--strict` | Arquivo inválido no workspace também conta como erro de configuração. Sem ele, o arquivo é ignorado com um aviso. |
| `--no-plugins` | Não carrega plugins: nós de plugin falham com `PLUGIN_UNAVAILABLE`. |
| `--history <nível>` | Grava a execução no histórico do app, com as requisições de cada cenário e fluxo: `metadata`, `headers` ou `full`. Sem a opção, nada é gravado. Uma falha ao gravar só avisa no stderr. |
| `--history-db <arquivo>` | Banco do histórico (padrão: `$VVPOST_HISTORY_DB` ou o `vvpost.db` da pasta `userData` do app). Sozinho, grava no nível `headers`. |
| `--concurrency <n>` | Fluxos (cada um em cada ambiente) rodando ao mesmo tempo, de 1 a 64. Padrão `4`. Fluxos com nó webhook rodam um por vez no fim, porque o receptor é um só. Um fluxo com `dependsOn` espera os dele no mesmo ambiente e é pulado se um não passar ([ordem entre fluxos](flows.pt-BR.md#ordem-entre-fluxos)); o relatório sai na ordem de dependência, com as dependências antes. Os cenários já rodam 4 requisições ao mesmo tempo. |
| `--port <n>` | Porta do servidor de webhooks, que o `run` liga só quando um fluxo tem nó webhook (padrão: a de `.vvpost/webhooks.json`, `$VVPOST_WEBHOOK_PORT` ou `4480`). A URL sai no stderr. |
| `--proxy <url ou off>` | Proxy de todas as requisições (HTTP, HTTPS ou SOCKS5, com usuário e senha na URL se precisar). Sem a opção, vale o que `HTTPS_PROXY`, `HTTP_PROXY`, `ALL_PROXY` e `NO_PROXY` dizem, como no curl; `off` desliga. Loopback nunca passa pelo proxy. |
| `--insecure` | Não verifica o certificado TLS dos servidores (autoassinado, expirado, de outro host). |
| `--require-pq-tls` | https só com troca de chaves pós-quântica (X25519MLKEM768, TLS 1.3) e http só ao próprio computador; também com `VVPOST_REQUIRE_PQ_TLS=1`. |
| `--ca <arquivo>` | CA extra em PEM, somada às do sistema (repetível). |
| `--cookie-jar <arquivo>` | Lê os cookies do arquivo e grava os da execução nele no fim (JSON, permissão 600). Sem a opção, o cookie jar vale só durante a execução: um login que devolve `Set-Cookie` serve aos cenários e fluxos seguintes. |

### Opções de `export`

| Opção | Efeito |
| --- | --- |
| `--format <formato>` | `vvpost` (padrão), `postman` (coleção v2.1 e um `<nome>.<ambiente>.postman_environment.json` por ambiente, ao lado), `openapi` (OpenAPI 3.1 em JSON, ou YAML se `--out` terminar em `.yaml`/`.yml`) ou `zip` (a pasta do projeto ou do workspace, [abaixo](#zip-do-workspace-ou-do-projeto)). Postman e OpenAPI levam conectores e endpoints; cenários e fluxos só vão no pacote. |
| `--connector <id>` | Só este conector, com todos os endpoints (repetível). |
| `--endpoint <conector/endpoint>` | Só este endpoint do conector (repetível). |
| `--env <ids>` | Só estes ambientes. Variáveis secretas vão como `__REQUIRED_SECRET__`. |
| `--flow <id>` | Só este fluxo; os conectores que ele usa entram junto (repetível). |
| `--no-scenarios`, `--no-docs` | Sem os cenários de teste, sem a documentação Markdown. |
| `--name <nome>` | Nome do pacote. |
| `--out <arquivo>` | Onde gravar (padrão `<pasta>.vvpost.bundle.json`, `.postman_collection.json` ou `.openapi.json` na pasta atual); `-` escreve no stdout só o arquivo principal. |

Sem filtros, exporta tudo. Os pais (`extends`) dos conectores escolhidos sempre entram junto.

### Opções de `import`

| Opção | Efeito |
| --- | --- |
| `--conflict <modo>` | Para ids que já existem: `merge` (padrão; acrescenta só endpoints, cenários e variáveis novos, e o fluxo do projeto fica), `rename` (importa ao lado com outro id) ou `replace`. |
| `--dry-run` | Só lista os arquivos que mudariam. |
| `--reimport <conector>` | Relê a spec OpenAPI de `source.location` do conector (ou do raiz dele) em vez de receber arquivos. |
| `--spec-wins` | Na reimportação, endpoint editado no projeto e alterado na spec fica com a versão da spec (o padrão mantém o do projeto). |
| `--prune` | Na reimportação, apaga os endpoints que saíram da spec (o padrão mantém). |
| `--json -` | Resultado em JSON no stdout (com `sync`: cada endpoint atualizado, em conflito ou fora da spec). |

Valores de segredo que vierem nos arquivos vão para o [cofre local](security-model.pt-BR.md#cofre-local), cifrado e fora da pasta.

```bash
vvpost export --workspace ./api --flow checkout --env dev --out checkout.vvpost.bundle.json
vvpost export --workspace ./api --format postman --env dev,prod --out loja.postman_collection.json
vvpost export --workspace ./api --format openapi --connector loja --out loja.openapi.yaml
vvpost import checkout.vvpost.bundle.json --workspace ./outro-projeto --dry-run
vvpost import https://api.exemplo.com/openapi.json --workspace ./api
vvpost import ./colecao-bruno captura.har servico.wsdl --workspace ./api
vvpost import --reimport loja-de-pets --prune --workspace ./api
```

### `vvpost lint`

| Opção | O que faz |
| --- | --- |
| `--ruleset <arquivo>` | Outro ruleset (YAML ou JSON) no lugar de `.vvpost/ruleset.yaml`. |
| `--fail-on <nível>` | Sai com 2 a partir deste nível: `error` (padrão), `warn`, `info` ou `hint`. |
| `--json <arquivo>` | Relatório JSON (`version`, `ruleset`, `summary`, `issues` e `findings` com `code`, `severity`, `file`, `line`, `label`, `message`, `hint`, `path` e `target`); `-` escreve no stdout no lugar do texto. |
| `--junit <arquivo>` | JUnit XML: uma suíte por arquivo e um caso com falha por achado do nível de `--fail-on` para cima. |
| `--sarif <arquivo>` | SARIF 2.1.0, com os caminhos relativos à pasta de onde o CLI roda, para o code scanning do GitHub; `-` escreve no stdout. |
| `--quiet` | O texto mostra só erros e avisos (os relatórios levam tudo). |
| `--fix` | Antes do lint, corrige os diagramas de arquitetura que divergem do catálogo ([correção automática](documentation.pt-BR.md#correção-automática)) e lista os arquivos em `corrigido: ...` no stderr. |

```bash
vvpost lint --workspace ./api
vvpost lint --fail-on warn --sarif lint.sarif --junit lint.xml
vvpost validate --lint --strict
```

### `vvpost sync`

A spec OpenAPI gerada pelo código como fonte do contrato ([guia](openapi-sync.pt-BR.md)): relê a spec de
cada conector vinculado e aplica o que mudou, com a spec ganhando nos campos de contrato e o
VVPost guardando cenários, exemplos, docs, fluxos, ambientes e a config do conector.

```bash
vvpost sync --link ./openapi.yaml --connector pagamentos   # vincula um conector que já existe
vvpost sync                                                  # aplica o que mudou na spec
vvpost sync --check                                          # CI: sai com 1 se o VVPost difere da spec
vvpost sync --check --fail-on breaking                       # CI: só quando algo quebra
```

| Opção | O que faz |
| --- | --- |
| `--check` | Não grava; sai com 1 no drift e com 2 se a spec não der para ler. |
| `--fail-on <drift\|breaking>` | Com `--check`: qualquer diferença (padrão) ou só quebra. |
| `--connector <id>` | Só a spec deste conector (repetível). |
| `--link <arquivo\|URL>` | Vincula `--connector` à spec e sincroniza. |
| `--prune` | Apaga os endpoints que saíram da spec. |
| `--keep-edits` | O que foi editado no VVPost fica (padrão: a spec ganha). |
| `--dry-run` | Mostra o que mudaria, sem gravar e sem falhar. |
| `--json -` | O relatório em JSON. |
| `--code` | Só o [sync pelo diff](documentation.pt-BR.md#sync-pelo-diff-do-código); com `--check`, sai com 1 se sobrou algo. |
| `--since <ref>` | Com `--code`: compara com este commit, tag ou branch (padrão: o último `--done`, ou o `HEAD`). |
| `--done` | Marca a documentação em dia: a próxima comparação parte do commit de agora. |
| `--create <conector>` | API nova, código primeiro: as rotas do código que o catálogo não tem viram endpoints do conector (criado com a URL do ambiente), a API sobe (`npm start`) e a resposta de cada rota vira exemplo e cenário; a página-fonte ganha a seção que cita os endpoints, os erros e a configuração. O mesmo que o `sync_code { create }` do MCP. |

Sem opção, o `vvpost sync` também lê o diff do Git ([sync pelo diff](documentation.pt-BR.md#sync-pelo-diff-do-código)):
troca nas páginas e diagramas o nome que mudou no código e lista o que sobrou, com o arquivo e a linha. Sem
conector vinculado a uma spec, é só isso. O `--check` continua só da spec, para o CI de quem já usa.

### Zip do workspace ou do projeto

`vvpost export --format zip` grava a pasta como está num `.vvpost.zip`
([o que vai e o que fica de fora](import-export.pt-BR.md#workspace-ou-projeto-em-zip-vvpostzip)): dentro de um
projeto, ou com `--project`, o projeto; na raiz, o workspace inteiro com todos os projetos. Os filtros
(`--connector`, `--env`...) não valem aqui. `--out` escolhe o arquivo (padrão `<pasta>.vvpost.zip`) e
`--name` o nome no manifesto. Sai com 1 se o zip teria um valor de segredo.

`vvpost import <arquivo.zip>` decide pela pasta de `--workspace`:

| Pasta | O que acontece |
| --- | --- |
| Vazia, ou que ainda não existe | O zip abre ali como workspace (o de um projeto vira um workspace de um projeto só). |
| Um workspace | O zip de um projeto, ou de um workspace sem projetos, entra como projeto novo: `--as <id>` troca o id (o nome da pasta) e `--name` o nome. Um id que já existe é recusado. |

`--dry-run` só diz o que faria. Nada que já existe é sobrescrito, e os segredos chegam sem valor.

```bash
vvpost export --workspace ./api --format zip --out loja.vvpost.zip               # o workspace inteiro
vvpost export --workspace ./api --project estoque --format zip                   # só o projeto estoque
vvpost import loja.vvpost.zip --workspace ./loja-copia                           # workspace novo
vvpost import estoque.vvpost.zip --workspace ./outro --as estoque-legado          # projeto novo
```

### Opções de `docs`

| Opção | Efeito |
| --- | --- |
| `--connector <id>` | Documenta só este conector, com todos os endpoints. Sem filtro, o projeto inteiro. |
| `--endpoint <id>` | Só este endpoint do conector; `<conector>/<endpoint>` dispensa o `--connector`. |
| `--scenario <id>` | Só esta request (cenário) do endpoint; `<endpoint>/<cenário>` dispensa o `--endpoint`. |
| `--out <arquivo>` | Onde gravar (padrão `<pasta>.docs.md` na pasta atual); `-` escreve no stdout. |
| `--generated` | No projeto, a referência gerada mesmo havendo documento do projeto. |
| `--strict` | Sai com 1 se alguma diretiva do documento do projeto tiver erro (os diagnósticos vão para o stderr). |

O documento traz a herança efetiva com a origem de cada valor, a auth (campos de credencial só
como `{{VAR}}`), os schemas e exemplos, os cenários com overrides e asserções, a documentação
escrita (`*.connector.vvpost.md`), os fluxos que usam cada endpoint, as variáveis usadas com o
valor por ambiente (segredos só pelo nome) e os diagramas de herança, auth, sequência, fluxos e o
mapa do projeto. O texto passa pelo Secret Sanitizer e é recusado se ainda tiver o valor de uma
credencial do workspace.

```bash
vvpost docs --workspace ./api --out docs/api.md
vvpost docs --endpoint connector.billing.v2/charge_customer --out -
```

### `vvpost connect`

Rode na pasta do workspace (ou com `--workspace` e `--project`) e passe o repositório do código que
ele documenta. Em cada cliente, o servidor MCP fica registrado e a regra do VVPost entra no arquivo
de instruções que aquele cliente lê, já com o workspace e o projeto. Com a regra, um pedido só sobre
o código ("remova a rota X") também atualiza o catálogo, as páginas e o PDF.

| Cliente (`--client`) | Servidor MCP | Regra |
| --- | --- | --- |
| `claude` | `claude mcp add --scope local` (fica na sua máquina, fora do git) | `CLAUDE.md` |
| `cursor` | `.cursor/mcp.json` do repositório | `AGENTS.md` |
| `vscode` (Copilot) | `.vscode/mcp.json` do repositório | `AGENTS.md` |
| `codex` | `codex mcp add` | `AGENTS.md` |
| `opencode` | `opencode.json` do repositório (chave `mcp`) | `AGENTS.md` |

Fora do Claude Code, que já carrega as ferramentas do MCP só quando precisa, o servidor sobe com `--nucleo`:
esses clientes mandam todas as definições em todo pedido, e o núcleo corta a lista de 44 mil para 13 mil
caracteres (veja `docs/mcp.pt-BR.md`).

Sem `--client`, vale o que o repositório e a máquina já usam (pastas `.cursor`, `.vscode`, o `opencode.json`, os CLIs
`claude` e `codex`); sem nenhum, o Claude Code. O servidor sobe por stdio, ao lado do CLI, com
`--workspace`, `--project` e `--repo`; com `--http <url>` (ex.: `http://127.0.0.1:4470`), o cliente
usa o servidor do app, e com `$VVPOST_MCP_TOKEN` definido o arquivo do cliente lê o token do
ambiente, nunca o valor. Sem o CLI do cliente instalado, a linha diz o comando para rodar à mão e
o `connect` sai com 1. `--dry-run` só diz o que faria, e rodar de novo não duplica nada. O módulo
**MCP & IA** do app faz o mesmo pelo botão **Escolher repositório e ligar**.

```bash
vvpost connect ../estoque-api --project estoque
vvpost connect ../estoque-api --client claude,cursor --dry-run
```

### `vvpost schema`

Sem opções, lista os campos do corpo do endpoint (caminho, tipo ou valores aceitos, descrição;
`*` marca os obrigatórios). As mudanças passam pela mesma camada de escrita do app e do MCP
(`setBodyField` e `setBodySchema`): o conector é validado antes de gravar e, com erro, nada muda.

| Opção | Efeito |
| --- | --- |
| `--set <caminho>:<tipo>` | Cria ou troca um campo. Tipos: `string`, `integer`, `number`, `boolean`, `object`, `array`. Caminho: `valor`, `cliente.nome` ou `itens[].sku` (campo dos objetos da lista); os objetos do caminho são criados. |
| `--required`, `--description <texto>`, `--enum <a,b>`, `--format <formato>`, `--items <tipo>` | Junto com `--set`: obrigatório, descrição, valores aceitos, formato de string (`date`, `date-time`, `email`, `uuid`...) e o tipo dos itens de uma lista. |
| `--remove <caminho>` | Remove um campo (repetível). |
| `--from-body` | Gera o schema do corpo padrão do endpoint (tipos e formatos pelos valores, nenhum obrigatório). |
| `--file <schema.json>` | Troca o schema inteiro por um JSON Schema. |
| `--clear` | Tira o schema do endpoint. |
| `--dry-run` | Só mostra o que mudaria. |
| `--json -` | Escreve o JSON Schema resultante no stdout. |

```bash
vvpost schema loja/criar_pedido --from-body
vvpost schema loja/criar_pedido --set entrega:string --required --enum normal,expressa
vvpost schema loja/criar_pedido --set 'itens[].sku:string' --required --description "Código do produto"
vvpost schema loja/criar_pedido --remove observacao --json -
```

### `vvpost call`

O `execute_dry_run` do [MCP](mcp.pt-BR.md) pelo terminal: para a pessoa consultar uma API sem montar a
requisição, e para o agente de IA chamar a API sem carregar ferramenta do MCP (um turno a menos por consulta).
Dentro de um repositório, acha o workspace em `api/` ou `vvpost/` sozinho.

```bash
vvpost call                                             # ambientes, endpoints (query e resposta) e schemas
vvpost call loja-api.listarPedidos -q status=cancelado --select 'pedidos[].id'
vvpost call listarPedidos -q status=cancelado --where motivoCancelamento="endereço errado" --count --sum totalCentavos
vvpost call GET /pedidos/ped-1001 --env homolog
```

| Opção | Efeito |
| --- | --- |
| `<endpoint>` | `<conector>.<endpoint>`, só `<endpoint>` quando é único, ou `GET /caminho` (os parâmetros de rota saem do caminho). |
| `--env <id>` | O ambiente. Sem ele, o único que não é protegido. |
| `-q k=v`, `-p k=v`, `-H k=v` | Query, parâmetro de rota e header (repetíveis). `-q k=` tira a query padrão do endpoint. |
| `--body <json\|@arquivo>` | O corpo da requisição. |
| `--select a,b` | Só estes campos do corpo (`pedidos[].id`). |
| `--count`, `--sum`, `--avg`, `--min`, `--max`, `--distinct`, `--group-by`, `--where k=v`, `--from` | A conta feita pelo VVPost (o `aggregate`), sobre a única lista da resposta ou a de `--from`. `--aggregate <json>` passa a conta inteira. |
| `--plan` | Só monta a requisição. |
| `--json` | A resposta inteira em JSON. |

As travas são as do servidor MCP: a credencial vem do cofre e é mascarada na saída, os dados pessoais saem
mascarados (`x-sensitive` e `.vvpost/privacy.json`), a política do Control Plane vale, e um ambiente protegido
(produção) só aceita `--plan`: o disparo fica com a pessoa, no app. Sai com 0 na resposta 2xx ou 3xx, 1 em
4xx, 5xx ou asserção reprovada, 2 em erro de uso e 3 quando a política recusa.

### `vvpost search`

A mesma busca do [`search_docs` do MCP](mcp.pt-BR.md#buscar-na-documentação-e-no-catálogo), para quem está no
terminal (e para o agente sem o MCP): BM25 nas seções das páginas `.md`, nos endpoints, schemas, conectores e
fluxos, nos fatos do código (tabelas, migrations, jobs, filas, configuração) e nas variáveis do ambiente (nunca o
valor), sem modelo nem rede.

```bash
vvpost search "cancelar pedido"                    # as seções e os objetos mais pertinentes, com a linha que casa
vvpost search "POST /pedidos" --kind endpoint      # só endpoints (--kind repetível)
vvpost search --focus endpoint:loja/criar-pedido   # o que está ligado a ele: a página que o cita, o schema do corpo
vvpost search "itens do pedido" --kind fact        # só os fatos do código: table:itens_pedido, com o arquivo da migration
vvpost search --focus table:pedidos                # a seção da página que descreve a tabela
```

Cada resultado vem com o id (`docs/pedidos.md#cancelamento`, `endpoint:loja/criar-pedido`, `table:pedidos`), a linha da seção, o título com os de
cima e a linha do texto que mais casa; um item substituído diz por qual. `--limit` muda quantos (padrão 8),
`--budget` o tamanho do mapa do `--focus` (padrão 3000 caracteres) e `--json -` devolve em JSON. Sai com 0 quando
acha, 1 quando nada casa e 2 em erro de uso.

A [busca por sentido](mcp.pt-BR.md#buscar-na-documentação-e-no-catálogo) é opcional e fica desligada até
`vvpost search --install-semantic` (cerca de 700 MB, com checksum, na pasta do usuário ou em `VVPOST_SEMANTIC_DIR`).
Instalada, entra sozinha no `search` e no MCP; `--no-semantic` busca sem ela e `--uninstall-semantic` apaga.
`vvpost search --index` só monta o índice (com `--json -`, uma linha JSON por passo), como o app faz ao abrir.

### `vvpost db`

Consultas no banco de um conector, com a senha do cofre e o driver baixado no primeiro uso; só leitura por
padrão, escrita só onde o ambiente libera e nunca num protegido. Opções, códigos de saída e as travas:
[Bancos de dados](databases.pt-BR.md#pelo-terminal).

### `vvpost secrets`

Os valores das variáveis `isSecret` no cofre local da pasta (do projeto, com `--project` ou dentro
dele), o mesmo que o app e o `vvpost run` leem. Nenhum comando mostra um valor.

| Comando | Efeito |
| --- | --- |
| `vvpost secrets list` | Cada variável secreta por ambiente, `configurado` ou `pendente`. `--json -` em JSON. |
| `vvpost secrets set <ambiente> <VAR>` | Grava o valor. No terminal, pede o valor sem mostrar o que é digitado; num pipe, lê o stdin inteiro (sem a quebra de linha final). Só aceita variável declarada com `"isSecret": true` no ambiente. |
| `vvpost secrets gen <ambiente> <VAR>` | Gera um valor aleatório e grava sem mostrar (`--format`: `hex` (padrão), `base64url`, `base64`, `password`, `uuid`, `hmac-sha256`, `hmac-sha384`, `hmac-sha512`, `aes`, `rsa`, `ec` ou `ed25519`; `--size` na unidade da receita, ex. 3072 no `rsa` e 384 no `ec`; de um par, a chave pública sai na tela e no JSON; `--rotate` troca um valor que o VVPost gerou antes; no app, o botão Gerar do módulo Secrets). Para a chave que o próprio projeto define (assinatura de JWT, token interno, senha do banco de dev), para o agente que desenvolve uma feature não travar esperando alguém preencher; o agente roda pelo `vvpost_cli` do MCP. Recusa ambiente protegido (produção), segredo que já tem valor gravado pela pessoa e segredo que um conector manda para fora desta máquina (credencial de terceiro: `secrets set`). O segredo gerado nasce aprovado só para os destinos locais de agora. O `secrets list` mostra como "gerado (dev)". |
| `vvpost secrets rm <ambiente> <VAR>` | Apaga o valor do cofre. |
| `vvpost secrets approve <ambiente> <conector>` | Aprova os destinos de agora do conector para os segredos do cofre que ele usa: mostra cada segredo e o host novo e pede confirmação no terminal (sem terminal, sai com 3). `call`, `run` e o MCP recusam mandar um segredo para destino não aprovado ([modelo de segurança](security-model.pt-BR.md#garantias-contra-vazamento-de-segredos)). |

O valor nunca vai na linha de comando, que fica no histórico do shell e na lista de processos.

```bash
vvpost secrets set dev API_TOKEN                      # pede o valor
pass show api/dev | vvpost secrets set dev API_TOKEN  # de um gerenciador de senhas
vvpost secrets list
```

### `vvpost login`

VVPost Enterprise. Registra a organização na máquina pelo endereço do Control Plane, sem
`enterprise.json`: o módulo busca no Control Plane o IdP e o cliente de login (`GET
/api/v1/discovery`, público), confirma o host e abre o login no navegador para conferir. A
política, os cofres e o catálogo central vêm do Control Plane depois do login, a cada sessão.

```bash
vvpost login https://vvpost.contoso.com --project payments
```

`--project` é o projeto do Control Plane e `--env`, o ambiente do broker. O host confirmado aqui
também libera o login automático do MCP em workspaces que declaram essa organização
([organization.json](mcp.pt-BR.md#o-workspace-declara-a-organização)). Os tokens ficam só em memória:
cada processo (o app, o MCP) abre o próprio login.

### Códigos de saída

| Código | Quando |
| --- | --- |
| `0` | Todos os cenários passaram e todos os fluxos terminaram sem nó com erro. |
| `1` | Algum cenário falhou ou deu erro (inclusive segredo ausente, conexão recusada), ou algum fluxo terminou com nó com erro. |
| `2` | Uso ou configuração: opção inválida, workspace, ambiente, conector ou fluxo inexistente, nada para rodar, conector com herança quebrada, fluxo inválido ou, com `--strict`, arquivo inválido. |
| `130` | Interrompido (Ctrl+C ou SIGTERM). As requisições em voo são canceladas e o relatório parcial é escrito; o segundo Ctrl+C sai na hora. |

### Recursos desligados

`VVPOST_DISABLE_FEATURES` desliga recursos inteiros (ids separados por vírgula: `pythonNode`,
`scripts`, `plugins`, `protocols`, `databases`, `mockServer`, `webhooks`, `secretEmulator`, `mcp`,
`piiVisible`), como no
[modelo de segurança](security-model.pt-BR.md#recursos-desligados). Com o módulo Enterprise, `run`,
`validate`, `list`, `mock` e `webhooks` aplicam também a lista da organização: a da conta aberta
ou, no CI, a última gravada pelo `vvpost login` nesta máquina. O que estiver desligado falha com
`POLICY_DENIED`.

## Segredos no CI

As variáveis `isSecret` ficam fora do Git. No CI, os valores entram só em memória,
sem nada gravado no workspace, por três caminhos, do mais fraco para o mais forte:

1. `VVPOST_SECRET_<VAR>`: vale para todo ambiente que declara `VAR`. É o jeito mais simples com
   os secrets do GitHub Actions ou do GitLab.
2. `--secrets <arquivo>`: um valor por ambiente, no formato do vault local.
3. `--var NOME=valor`: se a variável é `isSecret`, o valor também vai para os segredos, nunca para
   o ambiente em texto.

Segredo que nenhum caminho preencheu só falha quando alguém usa: o cenário termina com
`CONFIG_ERROR` e o CLI sai com 1.

## Catálogo centralizado no CI

Com o VVPost Enterprise, conectores corporativos ficam no catálogo do Control Plane e o
workspace só tem os conectores que herdam deles (`"extends": "corp.base"`). No app, o módulo
Enterprise sincroniza o catálogo sozinho; no CI, baixe o snapshot e passe com `--catalog`:

```bash
curl -fsS -H "Authorization: Bearer $VVPOST_CP_TOKEN" \
  "https://cp.contoso.com/api/v1/catalog?project=payments" > catalog.json
vvpost run --catalog catalog.json --env hml
```

As regras são as do app: o conector compartilhado é somente leitura, um arquivo do workspace
com o mesmo id é ignorado com um aviso (e conta como erro com `--strict`), e um conector do
catálogo com credencial escrita por extenso fica de fora. `list` mostra a origem
(`shared:cp.contoso.com/payments@org:3`), e `validate` confere a herança contra o catálogo.

O catálogo também publica fluxos ([flows.md](flows.pt-BR.md), Herança entre fluxos): uma base com o
login como nó (por exemplo, a auth corporativa que várias APIs usam) e fluxos de requisição que
herdam dela. A base entra como conector compartilhado, as requisições entram como endpoints dela,
e as bases e requisições do workspace herdam com `"extends": "<id>"`, como de um conector. O
login da base roda uma vez e o token vale para todas as APIs que herdam. As regras são as mesmas
dos conectores: só leitura, um id local igual é ignorado, e um fluxo com credencial escrita por
extenso fica de fora.

## Relatórios e o Secret Sanitizer

Toda saída do CLI (terminal, JUnit, JSON, HTML e Markdown) passa pelo mesmo Secret Sanitizer do MCP ([modelo de segurança](security-model.pt-BR.md)), já
que logs e artefatos de CI costumam ser visíveis para mais gente que o workspace. Os segredos do
workspace e os do CI, os tokens obtidos pela auth headless, cookies de sessão e valores de headers
e campos de nome sensível saem como `[REDACTED_SECRET]`, também codificados em URL, form, JSON e
base64. O teste de superfície fica em `test/secret-leaks.test.ts` ([garantias](security-model.pt-BR.md#garantias-contra-vazamento-de-segredos)).

- **JUnit**: uma `testsuite` por conector (`scenarios.<conector>`) e uma por fluxo e ambiente
  (`flow.<id> [<ambiente>]`). Cada cenário é um `testcase` com `classname` `<conector>.<endpoint>`
  e nome `<cenário> [<ambiente>]`; asserção falha vira `<failure>` com esperado e recebido, e erro
  de requisição vira `<error>`. Nos fluxos, cada nó é um `testcase`: erro vira `<failure>`, nó
  pulado vira `<skipped>`, e os logs do nó vão em `<system-out>`. Cada suíte traz `<properties>`
  com `vvpost.environment`, `vvpost.profile`, `vvpost.commit`, `vvpost.branch` e `vvpost.version`,
  quando houver.
- **Texto**: o cenário ou o nó com erro que casa uma [dica viva](tests.pt-BR.md#dicas-vivas) ganha a linha
  `dica: <título> (<página>#<âncora>)`; no JSON, a dica vai em `hints`, com a prévia.
- **JSON** (`version: 1`): `outcome` (`passed`, `failed`, `error` ou `canceled`), os totais, os
  ambientes, os relatórios de cenários e de fluxos no mesmo formato que o app mostra
  (`ScenarioRunReport` e `FlowRunReport` de `src/shared/ipc.ts`) e os arquivos ignorados. Com os
  relatórios de execução, ganhou `meta` (perfil, filtro efetivo, commit e branch do Git, versão do
  VVPost) e `report`: totais por ambiente, asserções passadas e falhadas, duração total com p50 e p95
  (também por ambiente), os 10 testes mais lentos e as falhas agrupadas pelo motivo. Só campos novos:
  continua `version: 1`, e o `vvpost report` gera os outros formatos dele.
- **HTML** (`--html`): um arquivo só, sem script, fonte ou imagem de fora, no tema claro ou escuro
  do sistema. No topo, o veredito, os totais, as asserções, a duração e a tabela por ambiente; depois
  as falhas, agrupadas pelo motivo, cada uma abrindo a requisição, a mensagem, a tabela de asserções
  (alvo, operador, esperado, recebido) e o começo do corpo; depois a matriz teste × ambiente (falhas
  primeiro) e os mais lentos. Tudo que veio da resposta é escapado.
- **Markdown** (`--markdown`): curto, até 64 KB, para o resumo do job e o comentário do PR: o
  veredito, os totais por ambiente, as 20 primeiras falhas com esperado e recebido e o link para o HTML.
- **Commit e branch** vêm do CI (`GITHUB_SHA`, `CI_COMMIT_SHA`, `BUILD_SOURCEVERSION`, `GIT_COMMIT` e
  as variáveis de branch de cada um) ou, fora dele, do `git` da pasta do projeto. Sem Git, ficam de fora.
- **Histórico** (`--history`): a execução aparece no módulo Histórico do app como origem CLI, com
  o mesmo mascaramento (modelo com `__REQUIRED_SECRET__`, o resto pelo sanitizer). Num runner de
  CI o banco vai em `--history-db`, por exemplo para guardar como artefato.

## Comparar com a execução anterior

A comparação usa a chave estável de cada teste e as regras de [Histórico comparado](tests.pt-BR.md#histórico-comparado-e-regressões).
Num CI sem banco, guarde o JSON como artefato e compare com o do último job da branch principal:

```yaml
- run: vvpost run --profile smoke-hml --json out/atual.json --html out/relatorio.html --markdown out/resumo.md --baseline out/anterior.json --fail-on-regression
- run: cat out/resumo.md >> "$GITHUB_STEP_SUMMARY"
```

- `--fail-on-regression` serve à suíte legada com falhas conhecidas: só o que piorou falha o job.
  Sem a opção, o código de saída é o de sempre (qualquer falha é 1).
- `--baseline last` lê o banco do `--history` (ou `--history-db`): a referência é a última execução
  terminada do mesmo perfil, ou do mesmo comando sem perfil, e os instáveis saem da linha do tempo dela.
  Sem execução anterior, avisa no stderr e segue sem comparar.
- `vvpost report compare antes.json depois.json` mostra a comparação de dois JSON salvos; com `--html`
  e `--markdown`, gera o relatório de depois com a seção de regressões, e `--fail-on-regression`
  sai com 1 se algo piorou.
- No JSON, `comparison` traz a referência, `counts` e as listas (`regressions`, `fixed`,
  `stillFailing`, `added`, `removed`, `slower`, `flaky`), cada item com a chave, o ambiente, o
  resultado antes e agora, as durações e o motivo.

## Plugins

Nós de plugin usam os plugins oficiais que vêm com o build (`plugins/` na raiz do repositório e do
pacote npm, `resources/plugins` no app instalado) e os que o usuário instalou
pela aba Extensões e Plugins, na mesma pasta `userData` do app (`~/.config/vvpost` no Linux,
`%APPDATA%\vvpost` no Windows, `~/Library/Application Support/vvpost` no macOS), respeitando os
que foram desligados. `VVPOST_USER_DATA` troca a pasta, útil no CI. Nada é carregado do workspace.
O `vvpost.plugins.json` da raiz do workspace declara quais plugins e versões o projeto pede. O
`run` e o `validate` param com o código 2 e o motivo quando falta um, quando a versão instalada é
outra ou quando um nó usa um plugin fora da lista
([Plugins declarados no workspace](plugins.pt-BR.md#plugins-declarados-no-workspace)). Com um `vvpost.plugins.lock.json`
(`vvpost plugin lock`), `vvpost plugin install --from-lock --yes` instala no CI os mesmos commits e hashes que a equipe
testou. `vvpost plugin install a b c --yes` (ou `--file <lista>`) instala uma lista de uma vez, com a prévia de todos
antes; com `--login`, as CLIs de agente que eles trazem usam o login desta máquina
([Login das CLIs de agente](plugins.pt-BR.md#kits-por-cima-de-uma-imagem-containerskits)). `vvpost plugin index init|check|mirror` mantém o índice privado de uma organização e o espelho da Comunidade
([O índice privado de uma organização](plugins.pt-BR.md#o-índice-privado-de-uma-organização)).

## Exemplos

GitHub Actions, com o resultado na aba de testes por qualquer ação que leia JUnit:

```yaml
- uses: actions/checkout@v4
  with: { repository: victorverdoodt/vvpost-community, path: vvpost }
- run: cd vvpost && npm ci && npm run build
- name: Testes de API
  run: node vvpost/out/main/cli.js run --env staging --junit reports/vvpost.xml
  env:
    VVPOST_SECRET_API_TOKEN: ${{ secrets.STAGING_API_TOKEN }}
- uses: actions/upload-artifact@v4
  if: always()
  with: { name: vvpost-junit, path: reports/vvpost.xml }
```

O resumo no job e o HTML como artefato:

```yaml
- name: Testes de API
  run: node vvpost/out/main/cli.js run --env staging --junit reports/vvpost.xml --html reports/vvpost.html --markdown reports/resumo.md
- if: always()
  run: cat reports/resumo.md >> "$GITHUB_STEP_SUMMARY"
- uses: actions/upload-artifact@v4
  if: always()
  with: { name: vvpost-relatorio, path: reports/ }
```

GitLab CI:

```yaml
api-tests:
  script:
    - node vvpost/out/main/cli.js run --env staging --var BASE_URL=$CI_ENVIRONMENT_URL --junit vvpost.xml
  artifacts:
    when: always
    reports: { junit: vvpost.xml }
```

## Execução remota

O CLI também é o motor da execução remota do VVPost Enterprise (módulo comercial,
[pontos de extensão](architecture.pt-BR.md#pontos-de-extensão-para-o-módulo-enterprise)): um agente na rede da
organização recebe o workspace sem segredos e roda `out/main/cli.js run --workspace <pasta
temporária> --json <relatório> --env ... --connector ... --scenario ... --flow ...`. Os códigos de
saída acima viram o resultado da execução (0 passou, 1 falhou, 2 erro, 130 cancelada), e os
segredos entram pelos mesmos caminhos desta página (`VVPOST_SECRET_<VAR>` ou `--secrets`). No app,
o botão **Rodar no runner** do módulo de testes, que só aparece com o módulo, envia o workspace
aberto, mostra a saída ao vivo e preenche a matriz com o relatório. Com um [projeto](git-workspace.pt-BR.md#projetos)
aberto, vai o projeto com o Compartilhado da raiz: os conectores e fluxos da raiz em
`compartilhado/` e os ambientes já mesclados (as variáveis do projeto vencem), então o runner vê o
mesmo workspace que o app, sem `--project`. Os outros projetos não vão, só as bases deles que o
projeto usa (`"extends": "estoque:cnpj"` ou o conector de um nó): cada uma vai em
`projetos/<projeto>/` como o app a lê, com a cadeia resolvida, sem os cenários do outro projeto e
com um id sem `:` (`estoque.cnpj`); as referências do pacote passam a esse id, e a prévia de envio
conta esses arquivos.
