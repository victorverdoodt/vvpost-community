<!-- vvpost:translation-of 62fe88e6f986 -->
[English](plugins.md) · **Português**

# Plugin SDK e a aba Extensões e Plugins

Plugins acrescentam ao Flow Studio dois tipos de contribuição, à documentação mais dois, e ao app telas próprias:

- **Tipos de nó**: um passo do fluxo que recebe a configuração e a saída dos nós anteriores
  (`$nodes`) e devolve um valor, que vira `$nodes.<nome>.data`.
- **Adapters de protocolo**: uma chamada num protocolo que não é HTTP puro (GraphQL, gRPC,
  Kafka). A saída tem `data`, `status` e `headers` como a de um nó de requisição, e o adapter
  herda baseUrl, headers, auth e mTLS do conector do nó. Um adapter também é um protocolo do
  [Quick Request e dos cenários de teste](#protocolos-no-quick-request-e-nos-cenários).
- **Exportadores da documentação**: um formato a mais no **Enviar para…** e no `vvpost docs
  export` ([abaixo](#exportadores-da-documentação)).
- **Publicadores da documentação**: um destino remoto a mais no **Enviar para…** (uma wiki, um
  portal), com a conta da pessoa ([abaixo](#publicadores-da-documentação)).
- **Páginas**: uma tela do plugin em **Páginas de plugins**, isolada num iframe sem rede, que fala
  com a API de um conector do workspace pelo VVPost ([abaixo](#páginas-de-plugin)).
- **Comandos**: `vvpost <namespace> <comando>` na CLI e as mesmas ações como ferramentas do MCP
  ([abaixo](#comandos-na-cli-e-ferramentas-no-mcp)).

Cada plugin roda num **processo** só dele, com as permissões que declara. O VVPost traz cinco
plugins oficiais, e outros são instalados pela aba **Extensões e Plugins**: de um registro, de um pacote
`.zip`/`.tgz` ou de uma pasta, com assinatura Ed25519 conferida antes de instalar.

| Plugin oficial | Contribui | Para quê |
| --- | --- | --- |
| [`vvpost-plugin-javascript`](../plugins/vvpost-plugin-javascript) | nós `javascript.script` e `javascript.request-script` | Transformar e combinar respostas com JavaScript (`return` ou `output`), com `await http.send(...)` |
| [`vvpost-plugin-graphql`](../plugins/vvpost-plugin-graphql) | adapter `graphql` | Query ou mutation com variáveis (GraphQL over HTTP), pela auth headless do conector |
| [`vvpost-plugin-grpc`](../plugins/vvpost-plugin-grpc) | adapter `grpc` | Chamadas unárias e de streaming sobre HTTP/2, com os tipos de um `.proto` colado ou do server reflection |
| [`vvpost-plugin-kafka`](../plugins/vvpost-plugin-kafka) | adapter `kafka` | Produzir, consumir e listar tópicos, com SASL (PLAIN, SCRAM, OAUTHBEARER), TLS e as compressões do Kafka |
| [`vvpost-plugin-mkdocs`](../plugins/vvpost-plugin-mkdocs) | exportador `mkdocs` | A documentação como projeto MkDocs, o formato do Backstage TechDocs |

## Modelo de confiança

Leia antes de instalar ou escrever um plugin.

**Um plugin roda numa sandbox do runtime, com o que o manifesto declara.** O processo do plugin
sobe com o [modelo de permissões do Node](https://nodejs.org/api/permissions.html) ligado e a
guarda de rede do VVPost instalada antes do código do plugin:

| O plugin pode | O plugin não pode |
| --- | --- |
| Ler os arquivos da própria pasta (o `main`, `node_modules`) | Ler outros arquivos (o workspace, o cofre local, a pasta de usuário) |
| Mandar requisições por `ctx.http.send`, pelo host, com a auth do conector | Gravar arquivos, abrir subprocessos, Worker Threads, addons nativos, WASI ou `process.binding` |
| Conectar aos hosts de `permissions.network` (TCP, TLS, HTTP/2, `fetch`, WebSocket) | Conectar ou resolver por DNS outros hosts, usar UDP, sockets locais ou abrir um servidor (só com `"*"`) |

A guarda de rede confere o host no `net.Socket` e de novo no handle nativo: um IP só passa se
estiver nas regras ou tiver vindo de uma consulta DNS de um host permitido. Os pontos trocados
ficam congelados. Um plugin sem rede declarada, no Linux com user namespaces sem privilégios
(o normal no Fedora, no Debian e no Arch; o Ubuntu 24.04 restringe pelo AppArmor), roda ainda
num **namespace de rede vazio**: ali nem um socket bruto sai, porque a barreira é do kernel. A
aba Extensões e Plugins diz quando essa camada está ativa; `VVPOST_NETNS=0` a desliga.

Nas outras situações a barreira é do runtime: ela fecha os caminhos documentados do Node, mas não
é uma fronteira do sistema operacional, e código escrito para burlá-la é um risco que só a
confiança no autor resolve. Por isso:

1. **Só você instala plugins.** Os oficiais vêm com o app. Os outros entram pela aba Extensões e Plugins
   (de um registro, de um arquivo ou de uma pasta), que mostra id, versão, autor, arquivos, o
   que o plugin contribui, a rede que ele pede e quem o assinou antes de copiar qualquer coisa.
   Instale só plugins de quem você confia, e desconfie de um plugin que pede `"*"` sem motivo.
   A [assinatura](#assinatura) diz que o plugin não mudou desde que a chave do autor o
   assinou; ela não diz que o autor é confiável.
2. **Nada roda a partir de um workspace.** O VVPost nunca carrega um plugin de dentro de um
   repositório aberto ou clonado. Um fluxo pode citar um nó de plugin, mas se o plugin não
   estiver instalado e ligado o nó falha com `PLUGIN_UNAVAILABLE`, sem rodar nada.
3. **O token do conector fica no main process.** Quando o plugin envia uma requisição por
   `ctx.http.send`, a auth do conector (bearer, OAuth2, login...) e o mTLS são aplicados no
   host. O plugin recebe só a resposta.
4. **`{{VAR}}` do ambiente é resolvido no host.** A configuração chega ao plugin com
   `{{API_TOKEN}}` literal; o valor só é posto no momento do envio, no main process. Um
   texto vindo de um nó anterior (pela config ou lido de `ctx.nodes`) que contenha `{{...}}`
   segue literal no envio: o texto de uma resposta não vira um segredo do ambiente (a mesma
   regra do nó de requisição). Um plugin que escreva `{{API_TOKEN}}` numa requisição a um
   servidor que devolve o que recebe ainda consegue o valor: veja o item 1.
5. **O processo começa com o ambiente vazio.** `process.env` no plugin não tem as variáveis do
   app nem do sistema (nem `NODE_OPTIONS`).
6. **Limites por processo.** Heap de até 256 MB, tempo por chamada (padrão 30 s, `timeoutMs` no
   nó). Um timeout ou cancelamento aborta `ctx.signal`; se o código não parar em 1 s (um laço
   infinito, por exemplo), o processo é encerrado. Estourar a memória ou lançar uma exceção fora
   da chamada derruba só aquele processo: o nó falha com `PLUGIN_CRASHED` e o próximo uso sobe
   outro. O app e os outros plugins seguem.
7. **Limites de rede pelo host.** Numa execução do nó, `ctx.http.send` aceita até 100
   requisições, 6 ao mesmo tempo, com timeout de até 120 s; passar disso rejeita com
   `POLICY_DENIED` ([limites de disparo](security-model.pt-BR.md#limites-de-disparo)). A rede própria do plugin, quando declarada, fica fora desses
   limites, mas presa aos hosts declarados.
8. **Os dados do fluxo vão para o plugin.** O plugin recebe a saída dos nós anteriores ao nó
   dele (`ctx.nodes`), como o nó Python.

### Rede declarada

Um plugin que fala um protocolo próprio (gRPC, Kafka, um SDK de nuvem) declara no manifesto os
hosts a que conecta:

```json
"permissions": { "network": ["connector", "config:brokers", "*.confluent.cloud:9092"] }
```

| Regra | Libera |
| --- | --- |
| `api.example.com`, `10.0.0.5`, `[::1]` | O host (qualquer porta) |
| `api.example.com:443` | O host só nessa porta |
| `*.example.com` | Os subdomínios (não o próprio `example.com`) |
| `connector` | O host da `baseUrl` do conector do nó, com as variáveis do ambiente resolvidas |
| `config:<campo>` | Os hosts escritos no campo da configuração do nó (ex.: `b1:9092, b2:9092`, ou URLs) |
| `*` | Qualquer host, UDP, sockets locais e servidores: a rede do usuário |

Sem `permissions`, o plugin não tem rede própria. Uma conexão fora das regras falha com
`POLICY_DENIED` e a mensagem diz o host. Mudar as permissões (reinstalando o plugin) reinicia o
processo dele.

Um protocolo que não passa por `ctx.http.send` (gRPC, Kafka) precisa das credenciais do
conector no próprio plugin. Para isso o manifesto declara `"connectorCredentials": true`, e o
adapter recebe `ctx.connection`: a baseUrl resolvida, os headers com a auth já aplicada (o
token de um OAuth2, por exemplo), as credenciais (`auth.username`/`password` de uma auth basic,
`auth.token` das outras) e o mTLS do conector. É uma exceção ao item 3 acima, e por isso tem
uma trava: um plugin com `connectorCredentials` só pode declarar `connector` e `config:<campo>`
em `network`, então as credenciais só seguem para o host do conector ou para os hosts que o
usuário escreveu no nó. A aba Extensões e Plugins mostra "recebe as credenciais do conector do nó" nas
permissões.

O nó `javascript.script` roda o script do usuário num contexto do `node:vm` sem `require`,
`process` nem `fetch`. Isso evita usos acidentais, mas o `node:vm` também não é uma fronteira
de segurança: o script tem, na prática, o mesmo acesso que o plugin. Rode scripts em que
você confia, como faria num terminal.

## Extensões e Plugins

A aba tem três partes: **Explorar** (o catálogo de plugins), **Instalados** e **Fontes**.

### Explorar: o catálogo de plugins

Explorar busca nas fontes ligadas por nome, resumo e o que o plugin contribui, com filtro por fonte e
por categoria. Cada cartão mostra a **tag da fonte** (Comunidade, ou o nome do índice que você
acrescentou), o autor, a licença, as permissões numa linha (sem rede, rede só para o conector, alguns
hosts ou rede livre) e se o autor assina. O mesmo id em duas fontes aparece duas vezes, cada um com a
sua tag.

Plugins com a marca **oficial** vêm primeiro. São mantidos pela equipe do VVPost na pasta `official/` do
[vvpost-plugins](https://github.com/victorverdoodt/vvpost-plugins) e cada versão é assinada pela mesma
chave da curadoria que assina o índice da Comunidade. A marca só aparece na Comunidade no endereço
padrão: um espelho ou uma fonte que você acrescentou nunca marca um plugin como oficial.

**Instalar** busca no repositório do autor o commit que o índice fixa, monta o plugin pela receita
(ver [Montar da fonte](#montar-da-fonte-catálogo-de-plugins)), confere se o pacote tem o hash do
índice e põe a assinatura do autor que o índice guarda; as etapas aparecem no lugar de um spinner.
Depois vem a mesma prévia de sempre (permissões, rede, assinatura), e nada é copiado antes de você
confirmar. Com a chave do autor fixada na entrada (`publicKey`), o pacote precisa estar assinado por
ela. A montagem precisa do `git` e, para plugins com dependências, do `npm`.

A aba abre com a cópia de cada índice guardada em disco (`plugins.indexes` na pasta de dados do usuário), sem rede, e
depois lê as fontes de novo: um `index.json` publicado é revalidado pelo `ETag`, então o índice que não mudou não é
baixado outra vez. Sem rede, Explorar mantém a lista guardada e diz de quando ela é. A cópia passa pela mesma
conferência da assinatura (a Comunidade continua exigindo a chave da curadoria), e **Instalar** sempre lê o índice de
agora, para nenhuma revogação nova passar. Na Command Palette, **Buscar plugins…** abre Explorar com o foco na busca e
**Instalar plugin…** pede o id (`id` ou `id@versão`) e abre a prévia; o VVPost não escolhe sozinho
um id que está em duas fontes.

Regras do catálogo:

- **Atualização só da mesma fonte.** Um plugin instalado de uma fonte (ou de um registro) não é
  atualizado por outra com o mesmo id: um índice público não troca um plugin privado. Para trocar
  de fonte, remova o plugin antes.
- **Versão compatível.** Instala a versão estável mais nova, não retirada (`yanked`), cujo
  `apiVersion` este VVPost carrega e cujo `engines.vvpost` aceita a versão do app. Sem nenhuma, o
  cartão diz por quê. Outra versão sai do seletor do cartão.
- **Revogação.** Uma versão no `revoked.json` da fonte não instala, e quem já tem vê o aviso em
  Instalados.

O nome do plugin (ou **README e detalhes**) abre o detalhe do plugin: o README do repositório **no commit
que o índice fixa** para a versão, com o mesmo renderizador da documentação (links relativos apontam para o
repositório naquele commit), as permissões, o que ele traz, o repositório e o commit. O README vem do que
o índice publica (`readmes/<id>/<versão>.md`) ou, sem isso, do arquivo no GitHub naquele commit; como o
commit não muda, fica guardado em disco e abre sem rede daí em diante. Fora do GitHub e sem a cópia do
índice, o detalhe mostra o link do repositório.

### Fontes

A **Comunidade** (o índice do repositório `vvpost-plugins`, publicado em
`https://victorverdoodt.github.io/vvpost-plugins/index.json` com a assinatura da curadoria, que o app
exige pela chave fixada no código) vem com o app e só desliga. Você acrescenta outras:

- um `index.json` publicado por HTTPS (o mesmo formato, schema
  [`plugin-index.json`](../packages/schemas/schemas/plugin-index.json)), com o `index.sig.json` ao
  lado se for assinado;
- o **repositório Git de um índice** (`https://…` ou `git@…`), com o layout do `vvpost-plugins`
  (`plugins/<id>.json`, `revoked.json`, `signatures/<id>/<versão>.sig.json`). O app clona com as
  credenciais do seu `git`, então um índice e plugins privados funcionam como qualquer repositório
  privado seu.

As fontes ficam em `<userData>/plugins.json`, as mesmas do CLI. `VVPOST_PLUGIN_INDEX_URL` troca a URL
da Comunidade (um espelho, por exemplo).

#### O índice privado de uma organização

`vvpost plugin index init <pasta> --name "Plugins da Acme"` cria o layout de um índice privado (`plugins/`,
`signatures/`, `readmes/`, `revoked.json`), um README e o CI (`.github/workflows/validar.yml`) que chama o workflow
reutilizável `indice-privado.yml` do `vvpost-plugins`. Suba para um repositório Git privado e acrescente como fonte.

- **Plugins da própria organização:** no repositório do plugin, `vvpost plugin submit --index-dir <checkout do índice>
  --key <arquivo.key>` escreve a entrada, os donos e a assinatura; abra o pull request no índice. Plugins em
  repositórios privados são buscados com o segredo `PLUGINS_TOKEN` do CI (leitura nesses repositórios).
- **Cada pull request:** `vvpost plugin index check . --base origin/main` confere as entradas e o `revoked.json`, recusa
  versão publicada que mudou de commit ou hash e monta do commit cada versão nova, com o hash e a assinatura do autor
  da entrada. `--all` monta todas as versões que não foram retiradas.
- **Espelho da Comunidade:** `vvpost plugin index mirror <id>[@versão]... --index-dir .` copia a versão escolhida da
  Comunidade (conferida pela chave da curadoria; `--from <fonte>` lê outra fonte) para o índice privado, com a
  assinatura do autor e o README. Versão revogada não entra, e versão já espelhada com outro commit ou hash é recusada.
  A organização aprova no pull request do próprio índice e, com o Enterprise, desliga a Comunidade na política: as
  pessoas só instalam o que o espelho lista.
- **Matriz noturna de compatibilidade:** `vvpost plugin index compat . --channel release|next --json -` monta do commit a
  versão estável mais nova de cada plugin, confere o hash e carrega num processo isolado, como o app, conferindo que
  ele exporta cada nó, adapter, exportador, publicador e extrator do manifesto. A Comunidade roda isso toda noite
  contra a release atual do VVPost e contra a próxima (a `main`) e publica o resultado no `compat.json`, ao lado do
  `index.json` (um índice Git guarda na raiz). A aba Extensões e Plugins e o `vvpost plugin info` mostram **testado
  com o VVPost X** e avisam quando a próxima versão quebra o plugin; o que a `main` quebra e a release carrega vira
  uma issue no `vvpost-plugins` citando o autor, antes da release.

Com o VVPost Enterprise, a política da organização (`plugins` no Control Plane) pode impor fontes de índice
(aparecem com cadeado e não saem nem desligam), desligar a Comunidade, deixar só as fontes da organização,
proibir a instalação de pasta, `.zip` ou registro e permitir ou proibir plugins por id, chave do autor
(`key:<chave>`) ou fonte (`source:<nome>`), com um teto de rede e de credenciais do conector. Um plugin proibido
mostra o motivo no cartão e não instala; um já instalado deixa de subir, com o motivo em Instalados. Cada
instalação, atualização e remoção vai para a trilha central do Control Plane (id, versão, fonte, commit e hash).

### Instalados

Instalados lista os plugins oficiais e os instalados, com o estado do processo de cada um (parado,
subindo, ativo), o que cada um contribui, a rede que declara, a assinatura, de onde veio e a
última falha do processo. Um plugin do catálogo mostra a fonte, o commit, a versão nova quando a
fonte tem uma (**Atualizar**) e a revogação. Nela você:

- **liga e desliga** um plugin (também os oficiais). Desligar encerra o processo, e os nós
  dele passam a falhar com `PLUGIN_UNAVAILABLE`;
- **instala de um arquivo** (`.zip`, `.tgz`, `.tar.gz` ou `.tar`): o pacote é extraído numa pasta
  temporária (`<userData>/plugins.staging`), e a prévia é a mesma da pasta. Um pacote com tudo
  dentro de uma pasta só (como o `package/` do `npm pack`) usa essa pasta como raiz. O pacote é
  recusado inteiro se tiver links, caminhos absolutos ou com `..`, nomes repetidos, `.zip` com
  senha ou zip64, ou passar de 5000 arquivos ou 100 MB;
- **instala de um registro** (seção **Registros**, na parte Fontes): você adiciona a URL do índice, o painel lista
  os plugins dele com a versão instalada, e **Instalar** ou **Atualizar para X** baixa o pacote,
  confere o SHA-256 e mostra a prévia;
- **instala de uma pasta**: o app lê o `vvpost-plugin.json`, mostra a prévia e, se você
  confirmar, copia a pasta (sem `.git`) para `<userData>/plugins/<id>`;
- **remove** um plugin instalado (os oficiais só podem ser desligados), e **deixa de confiar**
  numa chave (seção **Chaves confiáveis**).

Instalar de novo o mesmo id substitui a versão anterior. A prévia é a única coisa que pode ser
instalada: se a pasta ou o pacote mudar entre a prévia e o clique (outro id, outra versão, outra
assinatura), a instalação é recusada. Na pasta instalada, `.vvpost-install.json` guarda a origem e
a assinatura conferida.

### Assinatura

Um plugin assinado traz `vvpost-plugin.sig.json` na raiz: o SHA-256 de cada arquivo da pasta,
o id e a versão, e uma assinatura Ed25519 sobre tudo isso, com a chave pública junto. Na
prévia, o app recalcula os hashes e confere a assinatura:

A chave do `vvpost plugin keygen` traz também uma chave ML-DSA-65 (FIPS 204, pós-quântica), e aí o arquivo
leva uma segunda assinatura, `pq`, sobre os mesmos hashes e as duas chaves públicas. As duas precisam
conferir. O VVPost antigo ignora o `pq` e confere só a Ed25519, então o plugin assinado com as duas continua
instalando nele. Uma chave confiável guardada com a ML-DSA-65, uma chave fixada pelo índice com `publicKeyPq`
e uma versão instalada que trazia o `pq` exigem a assinatura: tirar o `pq` do arquivo não faz o plugin passar
pelo mesmo autor. O arquivo de chave antigo (só Ed25519) continua valendo; `vvpost plugin keygen ml-dsa-65
--out <arquivo>` cria a ML-DSA-65 para juntar a ele. O índice da Comunidade já traz a assinatura ML-DSA-65 da
curadoria, e o app a exige.

| Assinatura | Na prévia | Instala? |
| --- | --- | --- |
| Válida, chave confiável ou fixada pelo registro | "assinado por Acme (impressão digital)" | Sim |
| Válida, chave desconhecida | Mostra a impressão digital e oferece **Confiar nesta chave** | Sim |
| Sem assinatura | Avisa que nada garante quem escreveu nem que o plugin não mudou | Sim (de pasta, de arquivo e de registro sem chave fixada) |
| Inválida (arquivo mudado, acrescentado ou faltando, outro id/versão, assinatura que não confere) | O motivo | Não |

Duas regras protegem as atualizações:

- **A chave que assinou a versão instalada tem de assinar a nova.** Uma atualização sem
  assinatura, ou de outra chave, é recusada; se a troca de chave for esperada, remova o plugin
  e instale de novo.
- **Um registro pode fixar a chave** de um plugin ou de uma versão (`publicKey` no índice):
  então o pacote precisa estar assinado por ela, e a prévia mostra "assinado por registro
  <nome>".

Confira a impressão digital com o autor por outro canal antes de confiar numa chave. As chaves
confiáveis ficam em `<userData>/plugins.json`.

### Registro

Um registro é um JSON estático servido por HTTPS (HTTP só em `localhost`), por exemplo num
GitHub Pages ou num bucket. As URLs dos pacotes podem ser relativas ao índice.

```json
{
  "version": 1,
  "name": "Acme Plugins",
  "plugins": [
    {
      "id": "acme-greeter",
      "name": "Acme Greeter",
      "description": "Saudações",
      "author": "Acme",
      "publicKey": "<chave pública Ed25519 em base64, do vvpost plugin keygen>",
      "versions": [
        { "version": "1.2.0", "url": "acme-greeter-1.2.0.zip", "sha256": "<sha256 do pacote>" }
      ]
    }
  ]
}
```

O painel instala a versão mais nova que não é pré-lançamento. O pacote precisa ter o id e a
versão que o índice anuncia e o SHA-256 dele; com `publicKey` (no plugin ou na versão), a
assinatura daquela chave. Não há registro oficial configurado: os registros são os que você
adiciona.

Dois plugins ligados não podem contribuir o mesmo tipo de nó ou o mesmo protocolo: o
segundo fica com erro de conflito até você desligar um deles. Um id de plugin oficial não
pode ser instalado por cima.

O gerenciador de plugins é um chunk do main process carregado no primeiro uso da aba Extensões
e Plugins ou de um fluxo com nó de plugin. Nenhum processo sobe no boot: plugins instalados não pesam
na abertura do app nem na RAM em repouso.

## Nós de plugin no fluxo

No Flow Studio, o seletor **+ Plugin…** lista as contribuições dos plugins ligados. O inspetor
monta o formulário a partir dos campos do manifesto. No arquivo do fluxo o nó fica assim
(schema [`flow.json`](../packages/schemas/schemas/flow.json), `FlowPluginNode`):

```json
{
  "id": "user", "name": "User", "type": "plugin",
  "plugin": {
    "adapter": "graphql",
    "connector": "connector.api",
    "config": {
      "url": "/graphql",
      "query": "query ($id: Int!) { user(id: $id) { id name } }",
      "variables": { "id": "{{ $nodes.Session.data.userId }}" }
    }
  }
}
```

- `plugin.node` (um tipo de nó, ex.: `javascript.script`) **ou** `plugin.adapter` (um protocolo).
- `connector` e `ignoreHttpErrors` só valem com `adapter`.
- `timeoutMs`: padrão 30000.
- `config`: os campos do manifesto. Campos ausentes usam o `default`; `required` vazio é
  `CONFIG_ERROR`. Textos com `{{ $nodes... }}` recebem os valores dos nós anteriores (um texto
  que é só a referência vira o valor com o tipo dele), exceto nos campos com
  `"templates": false`. `{{VAR}}` do ambiente fica literal até o envio pelo host.

| Erro do nó | Quando |
| --- | --- |
| `PLUGIN_UNAVAILABLE` | Nenhum plugin ligado contribui o tipo ou protocolo; o plugin está com conflito ou o main dele não carregou |
| `PLUGIN_ERROR` | O código do plugin lançou um erro (a mensagem vem com o `code` do erro, se houver), ou devolveu algo que não é JSON |
| `PLUGIN_CRASHED` | O processo caiu (exceção fora da chamada, memória) ou foi encerrado por uma chamada travada |
| `TIMEOUT`, `ABORTED` | Passou de `timeoutMs`, ou o fluxo foi cancelado |
| `CONFIG_ERROR` | Campo obrigatório vazio, tipo errado, conector inexistente |
| `HTTP_STATUS` | O adapter devolveu `status` 4xx/5xx e o nó não marca `ignoreHttpErrors` |

`console.log` e `ctx.log` do plugin aparecem nos logs do nó, no inspetor.

### Plugins declarados no workspace

O `vvpost.plugins.json`, na raiz do workspace (ao lado do Compartilhado, valendo para todos os
projetos), diz quais plugins os fluxos e endpoints usam e que versão de cada um serve. Assim, quem
clona o repositório ou roda o CI sabe o que instalar, e uma versão diferente não roda sem aviso:

```json
{
  "$schema": "https://vvpost.dev/schemas/v1/workspace-plugins.json",
  "plugins": {
    "vvpost-plugin-javascript": "^1.1.0",
    "vvpost-plugin-kafka": "1.0.0"
  }
}
```

A versão pode ser exata (`1.0.0`), compatível (`^1.1.0`: a mesma maior, a partir dela; antes do 1.0,
a mesma menor), da mesma menor (`~1.1.0`), mínima (`>=1.1.0`) ou qualquer (`*`).

`vvpost validate` e `vvpost run` param com o código 2 antes de qualquer requisição, com uma linha por
problema, quando:

- um plugin declarado não está instalado, está desligado, tem erro ou tem uma versão fora da pedida
  (a linha diz a pedida, a instalada e a pasta dela);
- um nó ou protocolo usado vem de um plugin que não está no arquivo (a linha diz o que declarar);
- um nó ou protocolo usado não vem de nenhum plugin ligado. Isso vale também sem o arquivo.

Numa execução filtrada (`--flow`, `--connector`), o `run` confere só os plugins declarados: um
fluxo de outra parte do workspace não bloqueia a execução. Sem o arquivo, serve qualquer plugin
instalado e ligado, sem conferência de versão. Com `--no-plugins`, nada é conferido, e os nós de plugin falham com
`PLUGIN_UNAVAILABLE`.

Um plugin também pode dizer de qual fonte do catálogo ele tem de vir, na forma de objeto
`"acme-greeter": { "version": "^1.2.0", "source": "Acme" }`: um plugin com o mesmo id vindo de outra fonte (ou de uma
pasta) é problema. Assim um índice público não toma o lugar de um plugin privado com o mesmo nome.

#### O lock: `vvpost.plugins.lock.json`

`vvpost plugin lock` grava, ao lado do `vvpost.plugins.json`, a versão, a fonte, o commit e o SHA-256 do pacote
canônico de cada plugin declarado, como está instalado agora. Faça o commit dele: é o que a equipe testou.

```json
{
  "$schema": "https://vvpost.dev/schemas/v1/workspace-plugins-lock.json",
  "lockVersion": 1,
  "plugins": {
    "acme-greeter": { "version": "1.2.0", "origin": "catalog", "source": "Acme", "sourceUrl": "https://github.com/acme/vvpost-plugins", "repository": "https://github.com/acme/greeter", "commit": "3f1c9a0…", "artifactSha256": "9b2e…" },
    "vvpost-plugin-javascript": { "version": "1.1.0", "origin": "official" }
  }
}
```

`vvpost plugin install --from-lock --yes` (no CI, antes do `run`) instala exatamente isso: cada plugin do catálogo da
mesma fonte, na versão do lock, e recusa quando a fonte fixa agora outro commit ou a montagem dá outro hash. O que já
está igual fica. Plugin oficial vem com o VVPost, então o lock só registra a versão dele.

Com o lock, `validate` e `run` também param quando o plugin instalado tem outra versão, veio de outra fonte, foi
montado de outro commit ou tem outro hash (a linha manda rodar `install --from-lock`), e quando a fonte revogou a
versão instalada. A revogação vem da cópia do índice da fonte guardada em disco, então o `validate` não vai à rede por
isso.

### vvpost-plugin-javascript

```js
// nodes tem a saída dos nós anteriores
const items = nodes.Cart.data.items
console.log('itens', items.length)
const res = await http.send({ method: 'GET', url: '{{BASE_URL}}/rates' })
return { total: items.reduce((s, i) => s + i.price, 0) * res.json().brl }
```

No script: `nodes`, `output` (alternativa ao `return`), `console`, `http` (o `ctx.http` do SDK)
e `signal`. O Visual Data Picker escreve a referência como `nodes.Nome.data.campo`. Erros de
sintaxe e exceções apontam a linha do script.

O nó `javascript.request-script` é o script pre ou post de uma requisição
([quick-request.md](quick-request.pt-BR.md#scripts-pre-e-post)): recebe a requisição (`request`), a
resposta (`response`, no post), as variáveis do ambiente e as dos scripts anteriores, e expõe a API
`vv` (`vv.request`, `vv.response`, `vv.variables`, `vv.test`, `vv.expect`). Devolve
`{ request, variables, tests }`; o nó de requisição seguinte lê a requisição alterada com
`fromScript`. É o nó que o Quick Request monta por trás e que **Ver como fluxo** mostra.

### vvpost-plugin-graphql

Campos: `url` (padrão `/graphql`, relativa à baseUrl do conector), `query`, `variables`
(objeto JSON), `operationName`, `headers` (objeto) e `ignoreErrors`. A saída é
`{ data: <corpo { data, errors }>, status, headers }`, então o resultado fica em
`$nodes.User.data.data.user`. Uma resposta com `errors` falha o nó com as mensagens
(`[GRAPHQL_ERRORS] GraphQL: ...`), a menos que `ignoreErrors` esteja marcado.

### vvpost-plugin-grpc

O conector do nó dá o servidor: `grpc://host:porta` (HTTP/2 em texto puro) ou `grpcs://` (TLS,
com o mTLS do conector). Os headers do conector e a auth viram metadata da chamada.

Campos: `service` (`pacote.Serviço`, ou só `Serviço` se o nome for único), `method`, `message`
(a requisição em JSON, no mapeamento do proto3: int64 em texto, bytes em base64, enums pelo
nome; em client streaming, uma lista envia várias mensagens), `proto` (opcional), `metadata`
(objeto) e `emitDefaults`. Sem `.proto`, os tipos vêm do server reflection
(`grpc.reflection.v1`, com volta para `v1alpha`) e ficam guardados por 60 s. Com `.proto`, cole
o arquivo; imports que não são do `google/protobuf` vão colados em sequência, cada um começando
com `syntax`. Os tipos conhecidos (`Timestamp`, `Duration`, `Struct`, `Any`, wrappers,
`FieldMask`) seguem o JSON do proto3.

A saída é `{ data, status, headers }`: `data` é a resposta (uma lista em server streaming),
`headers` tem os headers e trailers, com `grpc-status` e `grpc-message`. Um status diferente
de OK vira o HTTP equivalente (`NOT_FOUND` → 404, `UNAUTHENTICATED` → 401, `UNAVAILABLE` →
503...) com `data: { code, message }`, e falha o nó com `HTTP_STATUS` a menos que ele marque
`ignoreHttpErrors`. O plugin conecta só ao host do conector.

### vvpost-plugin-mkdocs

Exportador `mkdocs` da documentação: o `mkdocs.yml` com a navegação do `vvpost.publish.json` e uma
página Markdown por página, no formato que o Backstage TechDocs gera. Não roda em fluxos; aparece
no **Enviar para…** e no `vvpost docs export`. Guia em [publish.md](publish.pt-BR.md#mkdocs-e-backstage-techdocs).

### vvpost-plugin-kafka

O conector do nó dá o broker de bootstrap: `kafka://host:9092` ou `kafkas://host:9093` (TLS,
com o mTLS do conector). Uma auth basic no conector vira SASL PLAIN ou SCRAM-SHA-256/512, e uma
bearer ou OAuth2 vira OAUTHBEARER (o campo **Mecanismo SASL** escolhe; no automático, basic usa
PLAIN se o broker aceitar). Fala com Kafka 1.0 ou mais novo, sem dependências.

| Operação | Campos | `data` |
| --- | --- | --- |
| Produzir | `topic`, `key`, `value` (texto vai como está, outro JSON serializado), `headers`, `partition`, `acks`, `compression` (`gzip`, `zstd`) | `{ topic, partition, offset, timestamp }` |
| Consumir | `topic`, `from` (as últimas, o início, agora, um horário, um offset), `count` (até 1000), `partition`, `timestamp`, `offset`, `maxWaitMs`, `format` | Lista de `{ topic, partition, offset, timestamp, key, value, headers }` |
| Tópicos | `topic` (vazio lista todos) | `{ clusterId, controller, brokers, topics: [{ name, partitions }] }` |

A chave escolhe a partição como o produtor Java (murmur2). Consumir não entra num consumer
group nem grava offsets: é uma leitura, como um `kafka-console-consumer` sem grupo. Os batches
comprimidos com gzip, snappy, lz4 ou zstd são lidos. O valor sai como JSON quando é JSON, senão
texto (`format` força JSON, texto ou base64). Offsets vão em texto, por serem int64.

O plugin conecta ao host do conector e aos do campo **Brokers**. Se o cluster anuncia brokers
com outros nomes (um cluster de vários nós, ou um serviço gerenciado), escreva-os ali
(`b1.kafka:9092, b2.kafka:9092` ou `*.kafka.example.com:9092`); um broker anunciado fora deles
falha com `POLICY_DENIED`. Conferido contra um Kafka 3.9 (KRaft) com SASL PLAIN e SCRAM e as
quatro compressões; os testes do repositório usam um broker de mentira
([`test/helpers/fake-kafka.ts`](../test/helpers/fake-kafka.ts)) e rodam contra um broker real
com `VVPOST_KAFKA_BROKER=host:porta`.

## Protocolos no Quick Request e nos cenários

Os adapters dos plugins ligados também rodam fora do Flow Studio, pelo mesmo caminho do nó de
plugin: o mesmo processo com sandbox, as mesmas regras de rede, a herança do conector e, com
`permissions.connectorCredentials`, a conexão resolvida em `ctx.connection`.

**Quick Request.** O seletor **Protocolo**, antes do método, oferece HTTP e os adapters dos
plugins ligados (GraphQL, gRPC, Kafka...). A lista é lida quando o seletor vai ser usado (ou
uma aba de plugin aparece), para a abertura do app não carregar o gerenciador de plugins. Num protocolo de plugin, método, URL,
params, headers e body dão lugar aos campos que o adapter declara no manifesto, e o envio usa o
conector e o ambiente do contexto. A saída `{ data, status, headers }` vira a resposta: `data`
em texto vai como está e o resto vira JSON (com `content-type: application/json` se o adapter
não mandou outro), sem `status` é 200, e a resposta diz "pelo adapter <protocolo>" (os logs do
plugin ficam no título). Cancelar é o mesmo botão. Escolher no contexto um endpoint com `plugin`
troca a aba para o protocolo dele, com a config do arquivo; "Gerar cenário de teste" grava o
que mudou nos campos como `overrides.config`. As chamadas de plugin do Quick Request não entram
no histórico.

**Endpoint com plugin.** Um endpoint do conector pode ser chamado por um adapter:

```json
{
  "id": "publicar",
  "name": "Publicar pedido",
  "method": "POST",
  "path": "/pedidos",
  "plugin": {
    "adapter": "kafka",
    "config": { "operation": "produce", "topic": "pedidos", "value": { "id": 1 } },
    "timeoutMs": 10000
  },
  "scenarios": [
    {
      "id": "grande",
      "name": "Pedido grande",
      "overrides": { "config": { "value": { "id": 2, "total": 9999 } } },
      "capture": { "offset": "body.offset" },
      "assertions": [{ "target": "status", "operator": "equals", "expected": 200 }]
    }
  ]
}
```

`method` e `path` ficam como rótulo (na matriz, no Quick Request); `headers`, `query` e `body`
não se aplicam. Nos cenários, `overrides.config` mescla com `plugin.config` campo a campo, e
`null` tira um campo (volta ao padrão do manifesto). As asserções e o `capture` leem a
resposta como no HTTP: `status`, `headers.<nome>` e `body.<caminho>` sobre o `data` do
adapter. Um texto da config com `{{$capture.<nome>}}` recebe o que um cenário de `dependsOn`
capturou; esse valor, como o de `$nodes`, não vira `{{VAR}}` do ambiente se o plugin o mandar
pelo host. `{{VAR}}` do ambiente fica literal na config, como no nó.

O app, o `vvpost run` e o servidor de webhooks rodam esses cenários com os plugins ligados
(o CLI sem eles com `--no-plugins`). Pelo MCP, como os nós de plugin nos fluxos da IA, não: o
cenário volta com `PLUGIN_UNAVAILABLE`, porque o guard da IA não alcança o processo do plugin.

## Escrevendo um plugin

Um plugin é uma pasta com o manifesto e um arquivo JavaScript:

```
acme-greeter/
  vvpost-plugin.json
  index.js
```

### Manifesto (`vvpost-plugin.json`)

Validado pelo schema [`plugin.json`](../packages/schemas/schemas/plugin.json) (`PluginManifest`).

```json
{
  "$schema": "https://vvpost.dev/schemas/v1/plugin.json",
  "id": "acme-greeter",
  "name": "Acme Greeter",
  "version": "1.0.0",
  "author": "Acme",
  "main": "index.js",
  "apiVersion": 1,
  "contributes": {
    "nodes": [
      {
        "type": "acme.greet",
        "title": "Greet",
        "fields": [{ "key": "name", "label": "Nome", "type": "text", "required": true }]
      }
    ],
    "adapters": [
      {
        "protocol": "acme",
        "title": "Acme RPC",
        "fields": [{ "key": "method", "label": "Método", "type": "text", "required": true }]
      }
    ]
  }
}
```

| Campo | Regra |
| --- | --- |
| `id` | minúsculas e hífens; é o nome da pasta instalada |
| `version` | semver (`1.2.0`, `1.2.0-beta.1`) |
| `main` | `.js`/`.cjs` (CommonJS) ou `.mjs` (ES module), dentro da pasta do plugin |
| `apiVersion` | `1` nesta versão do VVPost |
| `engines.vvpost` | Faixa de versão do VVPost (`>=0.6.0`, `^0.5.0`...): fora dela o app recusa instalar |
| `build` | Como o VVPost monta o plugin da fonte, no [catálogo de plugins](#montar-da-fonte-catálogo-de-plugins): `none`, `npm` ou `bundle` |
| `entry` | Arquivo-fonte da receita `bundle` (TypeScript ou JavaScript, como `src/index.ts`); o resultado vai para o `main` |
| `permissions.network` | Hosts a que o plugin conecta por conta própria ([Rede declarada](#rede-declarada)); sem o campo, nenhum |
| `permissions.connectorCredentials` | `true` entrega `ctx.connection` aos adapters; só com `network` restrito a `connector` e `config:<campo>` |
| `contributes.nodes[].type` | `<namespace>.<nome>` (ex.: `acme.greet`) |
| `contributes.adapters[].protocol` | ex.: `grpc`; `http` e `https` são reservados |
| `contributes.diagrams` | ícones e blocos do editor de diagramas ([abaixo](#ícones-e-blocos-do-editor-de-diagramas)) |
| `contributes.exporters[].id` | exportador da documentação, o `provider` de um destino do `vvpost.publish.json` ([abaixo](#exportadores-da-documentação)); `html` e `confluence-cloud` são reservados |
| `contributes.publishers[]` | publicador remoto da documentação, com `hosts` e `auth` ([abaixo](#publicadores-da-documentação)); o `id` não repete o de um exportador |
| `contributes.pages[]` | página do plugin, com `id`, `title`, o HTML em `file` (dentro da pasta, até 2 MB) e o `connector` com que fala ([abaixo](#páginas-de-plugin)); até 10 por plugin |
| `fields[].type` | `text`, `textarea`, `code`, `json`, `number`, `boolean`, `select` (com `options`) |
| `fields[].templates` | `false` entrega o texto sem resolver `{{ $nodes... }}` |
| `fields[].language` | só para `code`; `javascript` com `templates: false` faz o Data Picker escrever `nodes.X` |

### Ícones e blocos do editor de diagramas

`contributes.diagrams` estende a paleta do [editor de diagramas](documentation.pt-BR.md#diagramas) da
documentação com bibliotecas de ícones e blocos. São só dados: nada do plugin roda para isso
(o `main` continua obrigatório no manifesto, e pode exportar `{}`).

```json
{
  "id": "acme-nuvem",
  "name": "Acme Nuvem",
  "version": "1.0.0",
  "main": "index.js",
  "apiVersion": 1,
  "contributes": {
    "diagrams": {
      "iconPacks": [{ "prefix": "acme", "title": "Acme Nuvem", "file": "icons/acme.json" }],
      "blocks": [
        {
          "title": "Função",
          "category": "Acme",
          "code": "  fn@{ icon: \"acme:funcao\", label: \"Função\", pos: \"b\" }",
          "icon": "acme:funcao"
        }
      ]
    }
  }
}
```

| Campo | Regra |
| --- | --- |
| `iconPacks[].prefix` | minúsculas e hífens; único entre os plugins ligados (dois plugins com o mesmo prefixo ficam em conflito); `vv` é do VVPost |
| `iconPacks[].file` | JSON no formato do [Iconify](https://iconify.design/docs/types/iconify-json.html) (`icons`, `width`, `height`), dentro da pasta do plugin; até 4 MB e 10 000 ícones |
| `blocks[].category` | grupo da paleta (ex.: `AWS`, `Kafka`) |
| `blocks[].code` | trecho Mermaid inserido no cursor ou onde o bloco é arrastado |
| `blocks[].icon` | ícone mostrado na paleta, `prefixo:nome` |

Os ícones valem em `architecture-beta` (`service fn(acme:funcao)[Função]`) e em nós de fluxograma
(`fn@{ icon: "acme:funcao" }`). O SVG de cada ícone passa pelo DOMPurify antes de entrar no
diagrama: `<script>` e atributos `on*` são removidos.

### Código

O arquivo de `main` exporta as implementações, com as mesmas chaves do manifesto:

```js
// @ts-check
/** @type {import('@vvpost/plugin-sdk').PluginModule} */
module.exports = {
  nodes: {
    'acme.greet': {
      run(ctx) {
        ctx.log('saudando', ctx.config.name)
        return `Olá, ${ctx.config.name}!`
      }
    }
  },
  adapters: {
    acme: {
      async send(ctx) {
        const res = await ctx.http.send({ method: 'POST', url: '/rpc', body: { method: ctx.config.method } })
        return { data: res.json(), status: res.status, headers: res.headers }
      }
    }
  }
}
```

Num `.mjs`, use `export default { nodes, adapters }`. O plugin não precisa de nenhum pacote
do VVPost em runtime; o [`@vvpost/plugin-sdk`](../packages/plugin-sdk) tem os tipos
(`PluginModule`, `NodeContext`, `AdapterContext`, `HttpResponse`...), o `definePlugin` e o
`PluginError`, que você pode empacotar junto ou usar só para os tipos via JSDoc.
Dependências do npm vão na pasta do plugin: `node_modules` é copiado na instalação (até 5000
arquivos e 100 MB por plugin).

### O `ctx`

| Campo | O que é |
| --- | --- |
| `config` | Campos do manifesto com defaults aplicados e `{{ $nodes... }}` resolvido |
| `nodes` | Saída dos nós anteriores, como em `$nodes` (uma cópia) |
| `node` | `{ id, name }` do nó que está rodando |
| `timeoutMs` | Tempo desta chamada |
| `signal` | `AbortSignal` abortado no cancelamento ou no timeout: pare o trabalho quando ele disparar |
| `log(...)` | Logs do nó (também `console.*`) |
| `http.send(req)` | Requisição pelo dispatcher do VVPost: `{ method, url, headers, body, timeoutMs }`. `body` em objeto vira JSON. Resolve com `{ status, statusText, headers, body, truncated, durationMs, json() }`; erros de rede rejeitam com um `code` (`TIMEOUT`, `CONNECTION_REFUSED`, `AUTH_FAILED`, `POLICY_DENIED`...) |
| `connector` | Só em adapters: o id do conector do nó. Uma url relativa usa a baseUrl dele |
| `connection` | Só em adapters de plugins com `permissions.connectorCredentials`: `{ url, headers, query, auth?, tls? }` do conector do nó, com as variáveis do ambiente resolvidas (`tls` tem `ca`, `cert`, `key` em PEM e `pfx` em base64) |

`run` (nó) devolve qualquer valor serializável em JSON, que vira `$nodes.<nome>.data`.
`send` (adapter) devolve `{ data, status?, headers? }`. Lançar um erro falha o nó com
`PLUGIN_ERROR`; um `code` no erro aparece na mensagem.

### Páginas de plugin

Uma página é a tela que o plugin traz ao app, como a do VVBuilder: ela vira um módulo próprio na barra lateral (em
Integrações, com o `title` e o `icon` do manifesto), com o seletor de ambiente do app. **Páginas de plugins** reúne todas
numa aba só e continua na paleta de comandos.

```json
"contributes": {
  "pages": [{ "id": "inicio", "title": "VVBuilder", "file": "ui/inicio.html", "connector": "vvbuilder" }]
}
```

O HTML de `file` roda num iframe `sandbox="allow-scripts"`: origem opaca, sem acesso ao app, ao preload nem ao Node, e
com uma CSP que corta a rede (`fetch` direto falha). Scripts, estilos, imagens (em `data:`) e fontes vão no próprio
arquivo. A página fala com o VVPost só por `window.vvpost`:

| Chamada | O que faz |
| --- | --- |
| `vvpost.request({ method, url, headers, body, timeoutMs })` | Manda a requisição pelo conector da página (`connector`), no ambiente escolhido: o VVPost põe a baseUrl, os headers e a auth do conector, e a página recebe `{ status, statusText, headers, body, truncated, durationMs, json() }`, nunca a credencial. Só URL relativa (`/jobs`); absoluta é recusada com `POLICY_DENIED`. O que a página escreve vai como está: um `{{VAR}}` na URL, num header ou no corpo não vira o valor do ambiente |
| `vvpost.call(method, params)` | Roda `pages[id].call(ctx)` no processo do plugin, com `ctx.method`, `ctx.params` e `ctx.http` preso ao mesmo conector. O valor devolvido resolve a promessa; um erro a rejeita com `message` e `code` |
| `vvpost.context()` e `vvpost.onContext(fn)` | `{ pluginId, pageId, connector, repo, findings, containers, secrets, relay, environmentId, colorScheme, theme, route }`; `onContext` avisa quando a pessoa troca o ambiente, sem recarregar a página |
| `vvpost.onRoute(fn)` | O item do Explorador que a pessoa clicou com a página já aberta (`route`, abaixo); o que abriu a página vem em `context().route` |

As requisições de uma página aberta (as diretas e as do `ctx.http`) somam até 120 por minuto, 6 ao mesmo tempo e 120 s
cada; passar disso rejeita com `POLICY_DENIED`. Elas não vão para o Histórico. Fechar a página cancela o que estava em
andamento. Sem `connector` no manifesto, a página não faz requisição nenhuma; com um conector que o workspace não tem, a
tela avisa e as chamadas falham com `CONNECTOR_MISSING`. A aba Extensões e Plugins mostra nas permissões com que
conector cada página fala.

`icon` é um de `app-window` (o padrão), `activity`, `bot`, `boxes`, `gauge`, `git-branch`, `hammer`,
`layout-dashboard`, `rocket` e `workflow`.

#### A cara do app

A página deve parecer o resto do VVPost, não um app à parte. A ponte põe os tokens do design system do VVPost no
documento da página como variáveis CSS, antes do script da página rodar e de novo a cada `onContext`: `--vvpost-surface`,
`--vvpost-panel`, `--vvpost-elevated`, `--vvpost-fg`, `--vvpost-muted`, `--vvpost-faint`, `--vvpost-border`,
`--vvpost-border-subtle`, `--vvpost-accent`, `--vvpost-accent-hover`, `--vvpost-success`, `--vvpost-warning`,
`--vvpost-danger`, `--vvpost-info`, `--vvpost-font-sans`, `--vvpost-font-mono`, `--vvpost-radius-control` e
`--vvpost-radius-card`. Também põe `color-scheme` e a classe `dark` no `<html>` pelo esquema do app (não o do sistema).
Os mesmos valores vêm em `context().theme`, sem o prefixo. Use com um valor reserva, para um VVPost antigo:

```css
:root { --bg: var(--vvpost-surface, #fff); --fg: var(--vvpost-fg, #1d1f24); --accent: var(--vvpost-accent, #2f6fde); }
body { font: 13px/1.45 var(--vvpost-font-sans, system-ui, sans-serif); background: var(--bg); color: var(--fg); }
```

#### Uma seção no Explorador (`explorer`)

Uma página com `main` pode declarar `"explorer": { "title": "VVBuilder", "refreshSeconds": 20 }` para pôr uma seção
própria no Explorador, ao lado de Conectores e Fluxos, como o VVBuilder faz com a esteira. O VVPost chama
`pages[id].call(ctx)` no processo do plugin com `ctx.method === "explorer"` (e `ctx.http` preso ao conector da página, no
ambiente escolhido) ao abrir o Explorador, ao voltar à janela, quando um plugin ou o workspace muda e a cada
`refreshSeconds` (padrão 30, de 10 a 600) com a janela visível. A chamada devolve os itens:

```js
// index.js
if (ctx.method === 'explorer') {
  const esperando = (await ctx.http.send({ method: 'GET', url: '/api/jobs?status=esperando' })).json()
  return {
    items: [
      { id: 'esperam', label: 'Esperam você', badge: String(esperando.length), tone: 'warning', route: 'jobs',
        items: esperando.map((j) => ({ id: 'job-' + j.id, label: '#' + j.id + ' ' + j.title, route: 'jobs/' + j.id })) }
    ]
  }
}
```

Cada item tem `id` e `label` e, se quiser, `detail` (a dica), `badge`, `tone` (`success`, `warning`, `danger`,
`muted` ou `running`, a cor do ponto; `running` é o que está em andamento, com cor própria), `route` e `items` (mais um nível). O VVPost guarda dois níveis e no máximo 200 itens, corta
texto longo e tira item sem `id` ou `label`. Clicar num item abre a página como módulo e entrega `route` a ela
(`context().route` na primeira abertura, `vvpost.onRoute(fn)` depois). A seção também traz o conector da página, que abre
no Catálogo. Quando o workspace não tem o conector, ou a chamada falha, a seção mostra o erro. Essas chamadas contam nos
limites de uma página própria, como qualquer página aberta.

Um item também pode trazer `action: { label, method, params? }`: clicar num item sem `route` (ou no menu de contexto
dele) roda `pages[id].call(ctx)` com `ctx.method === method` e `ctx.params === params`, e o `message` da resposta
aparece num aviso. `method` segue `^[a-z][A-Za-z0-9_.-]{0,63}$`.

Com `repo` no manifesto, a resposta ao `explorer`, a uma ação, ao `menu` ou ao chat pode pedir que o VVPost faça o
trabalho do Git sozinho, sem a pessoa apertar "enviar": `sync: { url, ref?, since? }` roda `vvpost.repo.send(url, …)`
(a seção mostra então "Commits enviados até …", ou um aviso quando o envio falha, sem esconder os itens) e `receive: { url, branch }` roda `vvpost.repo.receive(url, …)`, com as
mesmas regras das chamadas da página. `ctx.params.repo` traz o `vvpost.repo.info()` nessas chamadas. `receive` e
`review` podem levar `path` (a pasta absoluta do repositório em que o job foi criado) e `remote` (a URL do remoto dele):
com `path`, o VVPost usa o Git dessa pasta e nunca o workspace aberto nem o `project`; a pasta tem de existir, ser um
repositório Git e, com `remote`, ter esse remoto entre os dela (`.git` no fim e https ou ssh do mesmo
host/dono/nome valem igual). Senão, a chamada falha com o motivo e nada é trazido.

#### Nas partes do próprio app (`chat`, `docs`, `menu`, `status`)

Uma página com `main` pode pôr o que faz nas partes que o VVPost já tem, em vez de desenhá-las dentro da própria tela.
O VVPost desenha tudo com os componentes dele, a partir do que o processo do plugin devolve, e confere cada resposta
(tamanhos, quantidades, só os campos conhecidos) antes de ela chegar à tela.

| Manifesto | Onde aparece | O que o VVPost chama |
| --- | --- | --- |
| `"chat": { "title"?, "refreshSeconds"? }` | Uma seção da lista de conversas do balão do canto (o log do agente pelo MCP fica à parte); o balão fechado conta as conversas que esperam a pessoa (`waiting`) e o sistema avisa as novas; clicar no balão, na conversa, no aviso do sistema ou no item da barra de status com `tone: "warning"` abre a primeira conversa que espera já rolada até a mensagem que pede a ação (a última `open`, senão a última que não é da pessoa), destacada junto com os botões | `chat.threads` → `{ threads: [{ id, title, detail?, badge?, tone?, waiting? }], setup?: [{ id, label, done, detail?, action?: { label, doc? \| route? \| import? \| workspace? \| relay? } }], create?: { placeholder?, detail?, actions?: [{ id, label, primary? }], attachments?, options? } }` (até 100 conversas, 8 passos de preparo e 3 botões de pedido); `chat.thread` (`params.id`) → `{ title, detail?, route?, messages: [{ id, from, me?, to?, kind?, text, at?, attachments?, open?, replyTo?, quote?, reactions?: [{ emoji, from }] }], actions?: [{ id, label, primary?, text?, confirm? }], compose?: { placeholder?, to?: [{ value, label }], attachments? }, steps?: [{ label, state, since? }], live?: { text, at?, files? }, options?: [{ id, label, value, choices: [{ value, label, when? }] }] }` (as 500 últimas mensagens, 20 KB cada, até 8 ações, até 12 etapas); `chat.send` (`params { id, text, to?, replyTo?, attachments?, options? }`); `chat.action` (`params { id, action, text?, options? }`); `chat.create` (`params { text, action?, target?, attachments?, options? }`). `chat.threads` e `chat.create` recebem também `params.relay: { pronto }`: `false` quando o MCP do VVPost não está no ar para um agente de fora (sem o servidor do app, sem o túnel e sem um `vvpost-mcp` em uso), para o plugin que só tem o relay como agente dizer o que falta em vez de abrir um trabalho que ninguém pega. `attachments` (`true` ou `{ accept?, max?, maxBytes? }`; 5 arquivos de 10 MB por padrão, no máximo 10 de 25 MB) dá o clipe à caixa, e colar uma imagem também anexa; os arquivos chegam ao plugin em `params.attachments` como `[{ name, type, size, data }]`, com `data` em base64 e só o nome do arquivo. Mensagem `open` ganha o botão Responder; ação com `text: "required"` pede a caixa de comentário preenchida; ação com `confirm` (a frase, ou `true` para o rótulo com "?") pede um segundo clique em até 4 s. Com `create`, o balão sem conversa mostra a caixa "Peça algo a…" e, com conversas, o botão "Novo pedido"; sem `create`, o balão não oferece pedir nada. Enquanto algum passo de `setup` não está `done`, o balão mostra a lista no lugar das conversas, cada passo com o estado e um botão (`doc` abre uma página do plugin em Documentos, `route` abre a página do plugin nessa rota, `import` abre a importação de contrato, `workspace` pede a pasta de trabalho como o Abrir pasta do VS Code, `relay` liga o túnel do MCP como o **Ativar túnel** da tela do MCP); com `connector` no manifesto, o VVPost põe o passo do conector ele mesmo e responde sem chamar o plugin quando o workspace não o tem. `steps` (`state`: `done`, `current`, `failed` ou `todo`; `since` em ISO 8601) mostra no topo da conversa em que ponto a execução está e há quanto tempo roda a etapa atual. `live` (o texto até 200 caracteres, `at` em ISO 8601, até 30 arquivos em `files`) é o agora da conversa: uma linha fixa acima das mensagens com o que o agente faz neste momento, há quanto tempo e os arquivos que ele já mexeu; some quando o plugin para de mandar. `options` (até 4 seletores, como o de modelo do Claude Code) fica acima da caixa da conversa e, em `create`, acima da caixa do pedido novo: cada escolha com `when` aparece só quando o outro seletor tem aquele valor (o modelo que depende da CLI); a escolha vai em `params.options` do `chat.send` e do `chat.create`, e mudar um seletor numa conversa manda na hora `chat.action` com `action: "options"`. O texto das mensagens aparece com o markdown que os agentes escrevem (parágrafos, títulos, listas, `código`, negrito, itálico e blocos de código), montado sem HTML. `reactions` (até 12, cada uma de um a três emojis e nada mais, com quem reagiu) aparecem como fichas embaixo da mensagem: quem só dá ciência reage em vez de escrever uma resposta, como no Claude Code. Quando uma resposta traz uma branch (`receive`), o aviso do balão oferece **Juntar na branch atual** (fast-forward quando dá, commit de merge quando a branch atual andou; num Git ainda sem commit, a branch atual passa a começar na recebida e os arquivos da pasta entram num commit por cima; com conflito, o merge fica em andamento e o aviso manda resolver no painel Git; com mudança na pasta que o merge sobrescreveria, nada muda e o aviso pede o commit antes) e **Trocar para** a branch, no Git da raiz, para a entrega aparecer no Explorador; os dois são sempre de quem usa o app. Cada plugin com `chat` ganha a própria seção na lista, e cada conversa abre sozinha |
| `"docs": { "title"? }` | Páginas só leitura em Documentos, agrupadas por `group`, abertas numa aba | `docs` → `{ pages: [{ id, title, group?, markdown }] }` (até 100 páginas de 200 KB, desenhadas como o Markdown do workspace, sem HTML) |
| `"menu": { "label", "targets"? }` | Um item no menu de contexto do Explorador em conectores, endpoints, cenários, fluxos e páginas Markdown (`targets` limita os tipos) | `menu` com `params.target` `{ kind, name, connectorId?, endpointId?, scenarioId?, flowId?, file? }` e `params.draft: true` → `{ draft }` (o pedido sugerido: o balão abre com ele na caixa de pedido novo, para a pessoa editar, e o envio vai a `chat.create` com o mesmo `target`) ou `{ message? }` (o plugin já fez o pedido) |
| `"status": { "refreshSeconds"? }` | Um item na barra de status; clicar abre o chat (com `chat`) ou a página | `status` → `{ text, tone?, title? }` (texto até 48 caracteres) |

```js
// index.js
if (ctx.method === 'status') return { text: 'VVBuilder: 2 esperam você', tone: 'warning' }
if (ctx.method === 'chat.send') {
  await ctx.http.send({ method: 'POST', url: `/api/jobs/${ctx.params.id}/canal`, body: { texto: ctx.params.text } })
  return {}
}
```

A resposta a uma ação de item, ao `chat.action`, ao `chat.send`, ao `chat.create` ou ao `menu` pode trazer, além de
`message` (até 300 caracteres):

- `tone` (`success`, o padrão, `warning`, `danger` ou `muted`): o aviso do chat sai com esse tom. Erro lançado pelo
  plugin sai sempre como erro, com o ícone e a cor de erro, separado do aviso de sucesso.
- `copy: { label?, text }` (ou só o texto, até 2.000 caracteres): o que a pessoa precisa usar depois, como a linha do
  terminal. Vai num bloco com o botão Copiar, que fica até ela dispensar; numa ação do Explorador, o balão abre com ele
  em vez de um aviso que some.
- `chat`: a conversa que o balão abre em seguida (o pedido virou `"job:12"`).

O chat mostra na hora a mensagem que a pessoa mandou (volta para a caixa se o plugin recusar) e avisa "Novas mensagens
abaixo" quando chega mensagem com a lista rolada para cima.

Nas permissões, a aba Extensões e Plugins lista cada um deles, e o plugin oficial do VVBuilder usa os quatro, além de `history`.

#### Editor de arquivos do projeto (`editor`)

Uma página pode virar o editor dos arquivos do código do projeto com certas extensões, como o editor do OpenSCAD para
os `.scad`:

```json
"pages": [{
  "id": "editor", "title": "OpenSCAD", "file": "ui/editor.html",
  "editor": { "extensions": [".scad"], "newFile": { "label": "Modelo OpenSCAD", "template": "// parâmetros\nlargura = 40;\n" } }
}]
```

- **Abrir.** Clicar no arquivo no Explorador abre a página como a aba dele, com o arquivo em `context().file`. Se mais
  de uma página declara a extensão, ganha a mais longa (`.tar.gz` antes de `.gz`). A barra da aba tem **Abrir como
  texto**, que volta ao editor de texto, e o botão para voltar ao plugin.
- **Ler e gravar.** A página lê e grava só aquele arquivo, pelo mesmo caminho do editor de texto: `vvpost.file.read()`
  devolve `{ file, text, version, ... }` e `vvpost.file.write(text, version?)` grava e devolve a versão nova. A versão
  evita sobrescrever uma gravação de fora. Numa página que não abriu como editor, as duas falham com `NO_FILE`.
- **Criar.** Com `newFile`, o **Novo arquivo** do Explorador cria o arquivo com essa extensão já com o `template`.
- **Prévia.** Para mostrar o resultado (uma malha, uma figura), a página chama o próprio plugin (`vvpost.call`), e ele
  roda o programa por `ctx.tools.run` ([Ferramentas externas](#ferramentas-externas-no-docker-contributestools)).
- **Permissão.** A instalação mostra que "a página abre e grava os arquivos .scad do projeto".

#### No Histórico e na história de cada endpoint (`history`)

Uma página com `main` pode trazer ao Histórico as execuções que rodaram fora do VVPost, como os cenários que o VVBuilder
roda nos gates de cada job, e contar a história de cada endpoint no Catálogo.

```json
"history": { "label": "VVBuilder", "refreshSeconds": 60 }
```

| Chamada | Quando | O que volta |
| --- | --- | --- |
| `history.runs` (`params.known`: os ids que o Histórico já tem, até 200) | Com o Histórico ou a história de um endpoint à vista, no máximo a cada `refreshSeconds` (padrão 60, de 15 a 3600); Recarregar o histórico lê na hora | `{ runs: [{ id, at?, title?, ref: { label, detail?, chat?, route? }, report }] }`, até 20 por chamada. `report` é o JSON do `vvpost run --json` (version 1), até 5 MB |
| `history.endpoint` (`params.target { connectorId, endpointId, name, method, path }`, `params.refs`: os ids das execuções deste plugin que passaram pelo endpoint) | Ao abrir a aba História de um endpoint no Catálogo | `{ items: [{ id, title, detail?, state?, tone?, at?, chat?, route? }] }`, até 50: as execuções do plugin que mexeram no endpoint, com o estado de cada uma |

Cada execução de `history.runs` entra como uma execução do CLI no nível metadados (status, tempos e asserções de cada
cenário, pelo Secret Sanitizer e pela máscara de dados pessoais), com o selo `label` e o filtro de mesmo nome ao lado de
Agente. O inspector diz "Rodado pelo VVBuilder, job #12" e leva à conversa no chat do balão (`ref.chat`, com `chat` no
manifesto) ou à página na rota (`ref.route`). O mesmo `id` não entra duas vezes, e as requisições de fora não reproduzem
daqui. A aba História de um endpoint junta as execuções do Histórico que passaram por ele (de qualquer origem, com o
resultado só dos testes dele) e, para cada plugin com `history`, o que `history.endpoint` devolveu.

```js
// index.js
if (ctx.method === 'history.runs') {
  const jobs = (await ctx.http.send({ method: 'GET', url: '/api/jobs?gates=1' })).json()
  return { runs: jobs.filter((j) => !ctx.params.known.includes(String(j.id))).map((j) => ({ id: j.id, ref: { label: 'job #' + j.id, chat: 'job:' + j.id }, report: j.contrato })) }
}
```

#### O Git do workspace (`repo`)

Uma página com `connector` pode declarar `"repo": { "branches": "vvbuilder/" }` para levar o repositório do workspace
aberto ao serviço do conector e trazer o trabalho de volta como branch, com o Git e as credenciais do VVPost (a página
não precisa de token do GitHub). O conteúdo vai e volta pelo VVPost: a página recebe só o resumo.

| Chamada | O que faz |
| --- | --- |
| `vvpost.repo.info()` | `{ name, branch, head, defaultBranch, remote, changes }`: o nome vem do `origin` (ou da pasta), o `remote` sai sem usuário, senha nem query, e `changes` conta o que não foi commitado |
| `vvpost.repo.send(url, { ref, since })` | Manda o histórico commitado da branch local `ref` (padrão: a principal) num bundle do Git, em partes de 4 MB: `POST url` com `{ ref, head, since, part, parts, data }` (`data` em base64). Com `since` (um commit que o serviço já tem) ancestral do head, só vai o que veio depois; igual ao head, nada sai. O que não foi commitado não vai. Devolve `{ ref, head, since, parts, bytes }` |
| `vvpost.repo.receive(url, { branch })` | Busca `GET url?part=n` até completar o bundle (cada resposta é `{ parts, data }`), que precisa ter uma branch só, e cria ou atualiza `branch` com ela. Só com o prefixo de `branches` e nunca a branch atual; a árvore de trabalho e o index não mudam (o aviso do app oferece trocar para ela, com um clique de quem usa o VVPost). Os commits de que o bundle depende precisam existir no repositório. Devolve `{ branch, head, bytes }` |
| `vvpost.repo.projects()` | O Git do Compartilhado e de cada projeto do workspace (`{ root, open, shared, projects }`, cada um com `id`, `name`, `mode` e `state`: `{ repo, branch, head, defaultBranch, remote, name, changes }`); `open` é o projeto aberto no app. `info`, `send` e `receive` aceitam `{ project }` nas opções para usar o Git do projeto, e a resposta de uma chamada nativa pode pedir `sync`, `receive` e `review` com `project` |
| `vvpost.repo.init({ project, pasta })` | Inicia o Git do projeto (ou da raiz, sem `project`), com o commit inicial do que já está na pasta |
| `vvpost.repo.newProject({ name, git, pasta })` | Cria um projeto no workspace, sem trocar o aberto: `git: "raiz"` usa o Git da raiz e `"novo"` inicia um Git próprio em `pasta` (padrão `.`). Devolve `{ project, folder, git }` |

O push da branch que voltou fica com quem usa o VVPost (painel Git). O bundle tem teto de 512 MB, e as partes contam
nos limites da página. Nas permissões, a aba Extensões e Plugins mostra que a página lê o Git e com que prefixo cria
branches; `repo` sem `connector` é recusado na instalação.

##### Revisar uma branch no painel Git (`review`)

Com `repo`, a resposta a uma ação de item, ao `chat.action`, ao `chat.send` ou ao `menu` pode pedir que o VVPost abra uma
revisão no painel Git nativo, para a pessoa ler o diff ali antes de decidir, em vez de um resumo em texto:

```js
return {
  review: {
    url: `/api/jobs/${id}/vvpost/previa`, // GET url?part=n → { parts, data }, o mesmo bundle do receive
    title: `#${id} Corrige o login`,
    detail: 'aguarda aprovação · score 92',
    base: 'main',                          // a branch local de comparação (padrão: a principal)
    key: String(id),                       // volta no review.action; uma revisão nova com a mesma key troca a anterior
    actions: [
      { id: 'aprovar', label: 'Aprovar', primary: true, text: 'optional' },
      { id: 'pedir-mudanca', label: 'Pedir mudança', text: 'required' }
    ]
  }
}
```

O VVPost baixa o bundle (uma ref) para uma ref escondida, `refs/vvpost/review/<id>`, nunca uma branch: a árvore de
trabalho, o index e as branches não mudam. O painel Git abre na revisão, com os commits da proposta e o diff lado a lado
de cada arquivo contra o merge-base com `base` (arquivo de ambiente mostra os segredos redigidos, como na lista de
mudanças). O painel lista as revisões abertas enquanto a pessoa faz outra coisa.

Uma ação chama `pages[id].call(ctx)` com `ctx.method === "review.action"` e
`ctx.params = { action, text?, notes?, key?, head, base }`, no ambiente em que a revisão abriu. Ação com `text: "required"` pede
o comentário. A resposta vale como as outras (`message`, `receive` para trazer a branch, até uma `review` nova), e a
revisão respondida fecha; "Fechar a revisão" fecha sem chamar o plugin. Nos dois casos a ref escondida some. Até 6 ações,
`title` com até 160 caracteres e `detail` com até 300.

Com `notes: true` na `review`, o diff aceita notas presas a uma linha: clicar no número da linha (de qualquer lado) abre a
nota, e as notas vão em toda ação, em `ctx.params.notes = [{ path, line, side, text, excerpt? }]` (`side` é `head`
para a linha da proposta e `base` para a de antes; `excerpt` é a linha como a pessoa a leu, para achar de novo se o
arquivo mudar). Até 50 notas, só de arquivos da revisão, com o texto até 2.000 caracteres. Numa revisão com notas, a ação
com `text: "required"` vale com o comentário ou com ao menos uma nota. O VVBuilder usa no "Pedir mudança": cada nota vai
ao Fixer presa ao arquivo e à linha.

#### Contêineres na máquina (`containers`)

Uma página pode subir o próprio serviço no Docker de quem usa o VVPost, como o VVBuilder faz com o orquestrador e o
worker. O manifesto declara o Compose (um arquivo da pasta do plugin), o nome do projeto, as imagens (com a tag), os
segredos do `.env`, a porta e, se precisar, a variável do grupo do socket do Docker:

```json
"containers": {
  "project": "vvbuilder-local",
  "compose": "setup/compose.yml",
  "images": ["pgvector/pgvector:pg16-trixie", "ghcr.io/victorverdoodt/vvbuilder-worker:v0.11.0"],
  "secrets": ["POSTGRES_PASSWORD", "WORKER_TOKEN"],
  "port": { "variable": "VVBUILDER_PORT", "default": 8090 },
  "socketGroup": { "variable": "DOCKER_GID", "image": "ghcr.io/victorverdoodt/vvbuilder-worker:v0.11.0" }
}
```

O VVPost acha o runtime pela API do Docker: `DOCKER_HOST`, o contexto ativo do `docker`, o Docker Desktop e o Docker
Engine, o Rancher Desktop no modo dockerd (moby), o Colima e o OrbStack. Sem runtime, diz o que falta: nada instalado,
instalado e parado, ou o Rancher Desktop no modo containerd (que não tem a API do Docker). Antes de subir, ele confere o
arquivo: só as imagens do manifesto, sem `build`, sem `privileged`, sem a rede, o PID ou o IPC do host, sem
`env_file`, `extends`, `include`, `configs` ou `secrets`, e o único caminho da máquina montado é
`/var/run/docker.sock`. Os arquivos ficam na pasta de dados do VVPost (`containers/<projeto>/`): o `compose.yml`
copiado do plugin a cada subida e o `.env`, só legível pelo usuário, com os segredos gerados uma vez (32 bytes em
hexadecimal) e nunca trocados. Com a porta ocupada por outro programa, ele tenta as 20 seguintes. Um VVPost com pasta de dados própria (`--user-data-dir`, como nos
testes ou numa segunda instalação) tem pilhas próprias: o nome do projeto Compose ganha um sufixo dessa pasta
(`vvbuilder-local-1a2b3c`), e o Subir de lá nunca mexe na pilha da instalação padrão. O compose que dá nome aos próprios
volumes ou contêineres usa `${COMPOSE_PROJECT_NAME}` para isso.

| Chamada | O que faz |
| --- | --- |
| `vvpost.containers.detect()` | `{ runtime, cli, installed, problem }`: o runtime que respondeu (nome, endpoint, versão, CPUs, memória), o `docker` e a versão do compose, os apps instalados (Docker Desktop, Rancher Desktop com o motor) e o problema (`no-runtime`, `stopped`, `containerd`, `no-cli`, `no-compose`) com a dica |
| `vvpost.containers.status()` | `{ runtime, status, spec, connector }`: `spec` traz o projeto, as imagens e a porta preferida, `connector` diz se o conector da página já existe, e `status` tem `configured`, `port`, `url`, os serviços (`name`, `state`, `health`, `image` e `outdated` quando a imagem não é mais uma das do manifesto, como depois de atualizar o plugin sem subir de novo) e a operação em andamento ou a última (`kind`, `running`, `step`, `error`, as últimas 200 linhas do docker, sem os valores do `.env`) |
| `vvpost.containers.up()` | Começa a subir em segundo plano (conferir, baixar as imagens, ler o grupo do socket, `up -d`); acompanhe por `status()`. Quando a pilha sobe e o workspace aberto ainda não tem o conector da página (`connector`), o app o cria com `http://127.0.0.1:<porta>`, como o `connect()`, e a pessoa não precisa de um segundo clique (0.5.47-beta) |
| `vvpost.containers.stop()` / `down()` | Para os contêineres, ou os remove com a rede. Os volumes ficam |
| `vvpost.containers.reset()` | Apaga tudo do projeto, volumes e `.env` incluídos, para começar do zero. `up()` sem os segredos no `.env` (sem o arquivo, ou só com o login das CLIs escolhido antes do primeiro `up()`) e com volumes de uma instalação anterior, como outro VVPost no mesmo Docker, falha com `code: "stale-volumes"` (as senhas novas não abririam o banco antigo) |
| `vvpost.containers.connect(url?)` | Cria o conector da página (`connector`) no workspace aberto, com a baseUrl `http://127.0.0.1:<porta>` ou a `url` de um servidor que já roda em outro lugar (http ou https). Conector que já existe não muda |

Nas permissões, a aba Extensões e Plugins mostra o projeto e as imagens antes de instalar.

##### Kits por cima de uma imagem (`containers.kits`)

Ferramental opcional que nem todo mundo quer na imagem (um emulador, um render de vídeo) entra por **kits**, como
plugins da imagem: `"kits": { "base": "<uma das images>" }` no `containers`. Um kit é uma pasta `kits/<id>/` com um
`kit.json` (`id` igual ao nome da pasta, `nome`, `versao`, `descricao`, `ferramentas`) e um `Dockerfile` que parte de
`FROM base` e lê `ARG KIT` (o VVPost passa `KIT=sim`); o contexto de build é a pasta que contém `kits/`. O kit que
precisa de um ferramental construído à parte o declara em `"build": { "contextos": { "<nome>": { "dockerfile":
"toolchain.Dockerfile", "target": "kit" } } }` (dentro da pasta do kit), que vira `--build-context <nome>=` da imagem
construída antes e só é refeito quando aquele Dockerfile muda.

Quem escolhe a pasta é a pessoa, num diálogo do VVPost; a página só escolhe ids, e a escolha pede uma confirmação que diz
a pasta e a imagem. Na subida seguinte, depois de baixar as imagens, o VVPost constrói na máquina uma camada por kit, em
ordem de id, cada uma sobre a anterior, com etiquetas `vvpost-kits/<projeto>:<hash>` (o hash da base e dos arquivos de
cada kit: a mesma escolha com os mesmos arquivos não constrói nada), e na cópia do Compose troca a base pela imagem
montada no `image` dos serviços que a usam e nas variáveis desses serviços com o mesmo valor. O status conta a imagem
montada como uma das do manifesto. Build que falha é o erro da subida, e tirar a escolha volta à imagem como veio.

| Chamada | O que faz |
| --- | --- |
| `vvpost.containers.kits.list()` | `{ base, source, available: [{ id, name, version, description, tools, chosen }], chosen, image, built, problems }`: a pasta escolhida, os kits dela, a escolha, a imagem da última montagem e os kits dela, e o que a pasta tem de errado (manifesto quebrado, id diferente da pasta, falta de Dockerfile) |
| `vvpost.containers.kits.source({ clear? })` | Abre o diálogo de pasta do VVPost (`clear: true` esquece a pasta e a escolha) |
| `vvpost.containers.kits.choose(ids)` | Pede a confirmação e grava os kits escolhidos, só os da pasta; lista vazia volta à imagem como veio. Vale no próximo `up()` |

Pelo terminal, `vvpost <namespace> containers kits` lista, `--source <pasta>` (ou `--clear`) grava a pasta e `--use a,b`
(ou `--none`) a escolha. Nas permissões, a aba Extensões e Plugins diz que a página pode montar kits por cima da base.

**Kits trazidos por outro plugin** (`contributes.kits`): um plugin pode trazer kits para a imagem de outro, sem a
pessoa escolher pasta. `"kits": { "plugin": "<id do plugin da página>", "folder": "kits" }` em `contributes` aponta a
pasta do próprio plugin que é `kits/` (ou que contém `kits/`), com os kits no mesmo formato. Com o plugin instalado e
ligado, os kits dele aparecem em `kits.list()` com `plugin: { id, name }` e já escolhidos (instalar o plugin foi a
confirmação), e o próximo `up()` monta cada um com a pasta do plugin como contexto de build; a pessoa pode tirar um, e
ele não volta sozinho. Um plugin só com `contributes.kits` é válido (o `main` pode exportar `{}`). É assim que as CLIs de
agente do VVBuilder chegam ao worker: uma por plugin.

**Arquivos de documentação** (`contributes.docFiles`): `"docFiles": { "folder": "manual/design" }` aponta uma pasta
do plugin com os arquivos de um design de documento (folha de estilo, fontes, capa, moldura, ícones). Com o plugin
instalado e ligado, o `design` do `vvpost.docs.json` de qualquer workspace cita esses arquivos por
`plugin:<id do plugin>/<caminho dentro da pasta>`, sem copiar ([documentation.pt-BR.md](documentation.pt-BR.md)). O
que sai da pasta (por `..` ou por link) fica de fora. Um plugin só com `contributes.docFiles` é válido.

A mesma pasta serve o resto do modelo de documento, sempre só leitura e por `plugin:<id>/<caminho>`: a página-base do
`extends:` (o relativo dentro dela, como `./trechos/garantia.md`, fica no plugin), o trecho do `{{> include}}`, o bloco
vivo do `{{> widget}}` (de uma pasta `widgets/`), o ruleset do `extends` do `.vvpost/ruleset.yaml` (que estende só os
do próprio plugin ou os embutidos) e os modelos de documento em `templates/*.doc-template.vvpost.json`, que aparecem em
"Dos plugins" no menu de modelos do editor. Assim um kit de domínio leva o manual, os blocos e as regras dele para
qualquer workspace sem cópia.

**Tipos de documento** (`contributes.docTypes`, com `docFiles`): cada tipo tem `id`, `title`, `base` (a página-base, um
`.md` da pasta de `docFiles`), `guide` (o guia de quem escreve, opcional) e `figures.min` (quantas figuras de cada vista
a página precisa, opcional), `rules` (as regras do lint do tipo, um `.yaml` ou `.json` da mesma pasta, opcional) e
`output` (o formato da saída, um `.json` da mesma pasta, opcional):

```json
"docTypes": [{ "id": "manual-usuario", "title": "Manual de usuário", "base": "tipos/manual.md",
  "guide": "tipos/manual.guia.md", "rules": "tipos/manual.rules.yaml", "output": "tipos/manual.saida.json",
  "figures": { "min": { "explodida": 1 } } }]
```

A saída do tipo é um `.json` no formato do `vvpost.docs.json` só com os campos de formato: `subtitle`, `cover`, `toc`,
`numberHeadings`, `page`, `header`, `footer`, `theme` e `design` (os caminhos do design relativos à pasta de `docFiles`,
como os do manifesto; o resto, como título, versão e logo, é do projeto e fica de fora com aviso). Quando o documento do
projeto é uma página do tipo, a visualização, a Página paginada, o PDF e o `export_docs` saem nesse formato sem copiar
nada para o `vvpost.docs.json`; o que o `vvpost.docs.json` escreve vale mais, campo a campo (o `page` também campo a
campo dentro dele).

As regras do tipo são um ruleset no formato do `.vvpost/ruleset.yaml` ([lint.pt-BR.md](lint.pt-BR.md)) em que `$` é a
página do tipo: `given: $.numbers[*].text` olha só os números escritos à mão nas páginas com `type:` deste tipo, e
`$.sections[*]`, `$.citations[*]` e `$.header` também valem. O nome de cada regra vira
`<id do plugin>/<id do tipo>/<regra>`, e é por ele que o ruleset do time troca a severidade ou desliga
(`kit/manual-usuario/numero-a-mao: off`). O arquivo traz só `rules` e `aliases`: `extends` e `overrides` ficam de fora,
com aviso. As regras só são lidas quando alguma página do workspace usa o tipo.

A página com `type: manual-usuario` no cabeçalho herda a base do tipo como se tivesse
`extends: plugin:<id do plugin>/tipos/manual.md`, sem escrever o caminho; as seções que a base exige (`requires:` no
cabeçalho dela) e as figuras do tipo entram no lint. O `extends:` escrito na página vale mais. Quando dois plugins ligados
trazem o mesmo id, a página escreve `type: <id do plugin>/manual-usuario`. O id não pode ser um tipo do VVPost
(`requirement`, `adr`, `proposal`, `guide`...). `vvpost docs types` lista os tipos ([documentation.pt-BR.md](documentation.pt-BR.md)).

**Renderers de figura** (`contributes.renderers`): `"renderers": [{ "id": "vista", "title": "Vista do modelo" }]` e
`renderers.vista.render(ctx)` no `main`. O documento com design que tem `figuras: <id do plugin>/vista` no cabeçalho
chama o renderer para cada `{{> figura ...}}` sem imagem pronta, com `ctx.params.attrs` (os atributos da diretiva) e
`ctx.params.fields` (os campos do cabeçalho), e o renderer devolve `{ svg }` ou `{ png }` (base64) e `inputs`, os
arquivos do workspace que leu. Sem rede (`ctx.http` é recusado); o programa externo roda por `ctx.tools.run`, com a pasta
do workspace só leitura. O VVPost guarda a figura pelo hash do pedido e da versão do plugin e só chama de novo quando um
dos `inputs` muda ([documentation.pt-BR.md](documentation.pt-BR.md)). Teto de 10 min por figura (`timeoutMs`). A
ferramenta OpenSCAD traz o `vista`: o contorno do modelo em traço numa vista (`lado`, `frente`, `topo`, `iso`...), com as
cotas do envelope.

**Login das CLIs de agente** (`clis` no `kit.json`): o kit que instala uma CLI de agente diz quais, pelo id do login da
máquina (`"clis": { "claude-code": {...} }`, o mesmo id de `containers.login.options`). Com isso, o setup inteiro sai do
terminal, sem a aba Instalação: `vvpost plugin install vvpost-vvbuilder vvpost-vvbuilder-claude-code
vvpost-vvbuilder-codex --login --yes` instala a lista e liga, para a próxima subida, o login que essas CLIs já têm nesta
máquina (a pasta delas na home), somando às que já estavam ligadas; a CLI sem login aqui fica de fora, com o aviso para
entrar uma vez nela ou criar a conta em Contas e regras. Depois, `vvpost vvbuilder containers up` monta os kits e sobe.
`vvpost <namespace> containers login` lista as CLIs que a página oferece (achada na home, ligada), `--use a,b` (ou
`--none`) grava a escolha e `--agents` liga a das CLIs de agente dos plugins instalados. Pelo MCP, o `install_plugins`
faz o mesmo com a confirmação da pessoa num diálogo do app.

#### Segredos do cofre local, cifrados (`secrets`)

Uma página pode declarar `"secrets": { "seal": true }` para entregar a um servidor um segredo do cofre local sem ver o
valor, como faz a aba Contas e regras do VVBuilder com a chave de IA de uma conta ou de um cliente. O servidor diz as
chaves públicas de quem vai abrir (os workers do VVBuilder), o VVPost cifra o valor para cada uma e a página só manda os
envelopes adiante.

| Chamada | O que faz |
| --- | --- |
| `vvpost.secrets.list()` | `{ environmentId, environment, secrets: [{ name, configured }] }`: os segredos do ambiente escolhido (as variáveis marcadas como segredo) e se o cofre local tem valor, nunca o valor |
| `vvpost.secrets.seal({ name, as, recipients })` | Pede a confirmação da pessoa no VVPost, com o segredo, o ambiente, o nome `as` e a impressão da chave de cada destinatário (os 8 primeiros bytes do SHA-256), e devolve `{ environmentId, environment, name, as, sealed: { [id]: envelope } }`. Cada envelope leva `{ [as]: valor }` (padrão de `as`: `name`; uma variável com escopo opcional, como `ANTHROPIC_API_KEY@cliente:acme`) cifrado para um destinatário `{ id, publicKey, publicKeyPq? }` (de 1 a 50, chaves cruas em base64): X25519 com chave efêmera + HKDF-SHA256 + AES-256-GCM (`v: 1`) e, com a ML-KEM-768 do destinatário, as duas juntas (`v: 2`, pós-quântico), o mesmo envelope das máquinas do VVBuilder. Cancelar rejeita com `CANCELLED`; um segundo pedido com o primeiro na tela, com `SECRETS_BUSY` |
| `vvpost.relay.status()` | Só na página do VVBuilder (`vvpost-vvbuilder`): `{ status, tunnel, pairing: { code, expiresInS } \| null, unlockedForS, bell: { on, eventsOkAt } }`, o modo relay do MCP, o pedido de acesso do chat esperando a pessoa e a campainha (ligada, e quando o agente respondeu ao último teste), nunca o endereço do túnel (ele leva o token) nem o webhook. `context().relay` diz se a página tem |
| `vvpost.relay.approve(code)` / `deny(code)` | Responde o pedido com esse código. Aprovar pede a confirmação da pessoa no VVPost, com o código; um código que não é o que está esperando rejeita com `RELAY_NO_REQUEST`, e cancelar, com `CANCELLED` |
| `vvpost.relay.open()` | Abre a tela do MCP do VVPost, onde ficam o túnel e o endereço |

Quem tem a chave privada de um destinatário abre o envelope: por isso a confirmação mostra cada um, e a pessoa só deve
confirmar destinatários que reconhece. Nas permissões, a aba Extensões e Plugins mostra que a página pede segredos
cifrados.

#### Os achados do workspace (`findings`)

Uma página pode declarar `"findings": ["history", "contract", "docs"]` (um ou mais) para ler o que está errado no
workspace aberto e transformar em trabalho, como faz a aba Achados do VVBuilder. Só leitura, e só o que é deste
workspace: o Histórico é do app inteiro, então um teste só entra quando o conector (ou o fluxo) dele existe aqui. Os
segredos saem mascarados.

| Chamada | O que faz |
| --- | --- |
| `vvpost.findings.list(kinds)` | `{ history, contract, docs }`, cada um uma lista de `{ id, kind, title, detail, severity, file?, state?, runId?, at?, flips? }` (no máximo 200). `history`: os testes cujo último resultado falhou (`state: "falhando"`) ou que alternaram entre passar e falhar 3 vezes ou mais nas últimas execuções (`"instavel"`), com a execução que serve de evidência em `runId`. `contract`: o que o lint acusa entre o código e o `.obk` (rota do código fora do catálogo, rota sem cenário, backend que mudou). `docs`: os achados do lint da documentação. Só `error` e `warn` |
| `vvpost.findings.evidence(id, runId)` | `{ id, runId, markdown }`: o relatório da execução em markdown com o teste no topo, com teto de 30.000 caracteres. Só com `history` |

`kinds` limita o que é lido, dentro do que o manifesto declara. Nas permissões, a aba Extensões e Plugins mostra o que
cada página lê.

```js
// ui/inicio.html: <script> no próprio arquivo
vvpost.onContext(async () => {
  const r = await vvpost.request({ url: '/api/jobs/page?page=0' })
  document.querySelector('#total').textContent = r.json().total
})
```

```js
// index.js: o vvpost.call('resumo') da página
module.exports = {
  pages: {
    inicio: {
      async call(ctx) {
        if (ctx.method === 'resumo') return (await ctx.http.send({ method: 'GET', url: '/api/state' })).json()
        throw new Error('método desconhecido: ' + ctx.method)
      }
    }
  }
}
```

### Comandos na CLI e ferramentas no MCP

Um plugin acrescenta comandos à CLI (`vvpost <namespace> <comando>`) e as mesmas ações como ferramentas do MCP do VVPost
(`<namespace>_<comando>`), para a pessoa no terminal e o agente conectado usarem sem abrir o app:

```json
"contributes": {
  "commands": {
    "namespace": "vvbuilder",
    "connector": "vvbuilder",
    "items": [
      { "name": "jobs", "description": "Lista as execuções.", "access": "read",
        "args": [{ "name": "status", "type": "string", "enum": ["rodando", "entregue"] }] },
      { "name": "aprovar", "description": "Aprova a execução.", "access": "destructive",
        "args": [{ "name": "id", "type": "integer", "required": true, "positional": true }] }
    ]
  }
}
```

- `namespace`: o primeiro nome depois de `vvpost` e o prefixo das ferramentas (o `-` vira `_`). Não pode ser um comando
  do VVPost (`run`, `docs`, `plugin`...), e dois plugins ligados com o mesmo namespace ficam com erro de conflito.
- `connector`: o conector do workspace por onde `ctx.http.send` vai, com as regras das [páginas](#páginas-de-plugin): só
  URL relativa, a baseUrl e a auth do conector no ambiente escolhido, a credencial no host e os mesmos limites. Sem ele,
  o comando não tem rede pelo VVPost.
- `access`, por comando: `read` (CLI e MCP, só leitura), `write` (CLI e MCP; some do MCP com `--read-only` ou
  `--no-write`), `destructive` (como `write`, com `destructiveHint`: o cliente do agente pede confirmação antes; na CLI,
  o VVPost pergunta, e `--yes` pula) e `person` (só na CLI, nunca vira ferramenta do MCP).
- `effect`, opcional, para as travas da central ([MCP](mcp.pt-BR.md#travas-da-central)): `start` (abre trabalho, como
  uma execução ou uma conversa: conta nos tetos da central e para com a regra "não abra frente" da pessoa), `approve`
  (deixa uma entrega seguir: para com "não junte até eu ver") e `reserved` (fica com a pessoa, como um teto de gasto ou
  liberar permissões: a central nunca chama). Quando a central chama um comando, `ctx.origin` é `"central"`, e o plugin
  pode repassar ao serviço dele, que aplica os tetos próprios.
  Num plugin com página `repo` e `explorer`, o MCP do app (o da barra de status e o do modo relay) lê o Git da página
  antes de um comando `start` e de novo a cada 3 s enquanto ele roda: a mesma chamada `explorer` do Explorador, no
  processo principal, que cadastra o repositório e manda os commits (`sync`) sem a página aberta nem a janela visível.
  A CLI e o `vvpost mcp` não fazem essa leitura.
- `args`: `string`, `integer`, `number` ou `boolean`, com `required`, `enum` e `positional` (na CLI, sem `--nome`, na
  ordem). `--env`, `--workspace`, `--project`, `--json` e `--yes` são do VVPost em todo comando de plugin.

O plugin exporta `commands[nome].run(ctx)`, com `ctx.args` já conferidos pelo VVPost, `ctx.http`, `ctx.signal` e
`ctx.log`, e devolve JSON. A CLI imprime o `text` da resposta (ou o JSON indentado; com `--json`, o JSON inteiro) e sai
com 0, 1 (o plugin lançou erro), 2 (uso ou configuração) ou 3 (recusado pela política). No MCP, a resposta passa pelo
Secret Sanitizer e pela máscara de dados pessoais, como as outras ferramentas.

```js
module.exports = {
  commands: {
    jobs: {
      async run(ctx) {
        const r = await ctx.http.send({ method: 'GET', url: '/api/jobs' + (ctx.args.status ? '?status=' + ctx.args.status : '') })
        const jobs = r.json().items
        return { text: jobs.map((j) => `#${j.id} ${j.status}`).join('\n'), jobs }
      }
    }
  }
}
```

`vvpost vvbuilder` lista os comandos do plugin e `vvpost vvbuilder jobs --help` mostra os argumentos. Pela CLI, a pessoa
roda em qualquer ambiente (`--env`, inclusive o protegido). Pelo MCP, valem as travas do agente: o `--allow-env` do
servidor e nenhum ambiente protegido. A prévia da instalação e `vvpost plugin info` mostram o namespace, os comandos,
o prefixo das ferramentas, quais pedem confirmação e quais são só da pessoa. O `tools/list` lê os manifestos dos
plugins ligados a cada listagem, sem subir processo; ligar ou desligar o plugin no app muda as ferramentas na próxima.
No `--tools`, o perfil `plugins` traz todas as de plugin.

Quando o mesmo plugin tem uma [página com containers](#contêineres-na-máquina-containers), o namespace ganha
`vvpost <namespace> containers`, a aba Instalação pelo terminal, com a mesma pasta de estado do app (subir pela CLI e
abrir o app mostram a mesma instalação):

| Operação | O que faz |
|---|---|
| `status` | O runtime achado, os serviços do Compose e o endereço (`--json` para o objeto). |
| `up` | Baixa as imagens e sobe o Compose de dentro da pasta do plugin, mostrando o progresso. |
| `stop` | Para os contêineres; os dados ficam. |
| `down` | Remove os contêineres e a rede; os volumes ficam. Pergunta antes (`--yes` pula). |
| `connect [--url <u>]` | Cria o conector da página no workspace, apontando para esta instalação ou para o endereço dado. Não mexe num conector que já existe. |

Por isso `containers` não pode ser nome de comando de plugin. No MCP, só o `status` entra, como a ferramenta de leitura
`<namespace>_containers_status` (o runtime, os serviços com estado, saúde e imagem antiga, o endereço e a última
operação, sem a saída do docker): o agente confere a instalação, mas não sobe, para nem remove contêineres.

### Ferramentas externas no Docker (`contributes.tools`)

Um plugin que precisa de um programa de fora, como o OpenSCAD que gera a malha de um `.scad` ou o Blender que renderiza
uma figura, declara a ferramenta e a roda de dentro do próprio código por `ctx.tools.run`. O processo do plugin continua
sem subprocessos. Quem roda é o VVPost, no Docker desta máquina:

```json
"contributes": {
  "tools": [{ "id": "openscad", "dockerfile": "tools/openscad/Dockerfile", "timeoutMs": 300000 }]
}
```

```js
// numa página ou num comando
const r = await ctx.tools.run('openscad', ['openscad', '-o', '/out/peca.stl', 'models/peca.scad'])
// { code, stdout, stderr, truncated, durationMs, files: [{ path, bytes, data (base64), text(), buffer() }] }
```

- **Imagem.** Ela é montada nesta máquina a partir do `dockerfile`, que precisa estar dentro da pasta do plugin. A pasta
  do Dockerfile é o contexto do build. A tag leva o hash desse contexto (`vvpost-tool-<plugin>-<id>:<hash>`), então
  mudar o Dockerfile ou um arquivo ao lado dele monta de novo. O build da primeira vez não conta no tempo da chamada.
- **Execução.**
  - Roda sem rede, com a raiz da imagem só leitura, sem capacidades, com 4 GB e 2 CPUs.
  - Fica só leitura em `/work`, que é a pasta atual, a pasta do código do projeto aberto: numa página, a mesma do
    grupo Código do Explorador, então o caminho de `vvpost.file` vale lá dentro; num comando, a do workspace do comando.
  - Uma pasta vazia é montada em `/out`, e o que o comando grava nela volta em `files`, com até 64 arquivos e 32 MB.
  - Os argumentos são uma lista de textos (até 64, com 4 KB cada) e vão direto ao `docker run`, sem shell.
  - Com `{ input: { 'peca.scad': texto } }`, os textos que o plugin manda (até 16 arquivos e 4 MB, nomes sem pasta)
    ficam só leitura em `/in`. Serve, por exemplo, para renderizar o texto que a pessoa ainda não salvou.
- **Tempo.** Vale o `timeoutMs` da ferramenta, com padrão de 2 minutos e teto de 10. Enquanto a ferramenta roda, o
  tempo da chamada do plugin fica parado.
- **Onde vale.** Em páginas (`vvpost.call`) e em comandos (CLI e MCP), com o workspace aberto. Sem workspace, a chamada
  falha com `NO_WORKSPACE`; uma ferramenta não declarada falha com `TOOL_UNAVAILABLE`; num plugin sem `tools`, com
  `POLICY_DENIED`. Também pode falhar com `TIMEOUT`, `TOOL_BUILD_FAILED` ou `TOOL_FAILED`.
- **Permissão.** A instalação mostra que o plugin "roda a ferramenta X no Docker desta máquina", e
  `VVPOST_DOCKER` troca o programa (podman, por exemplo).

### Extratores de fatos do backend

Um plugin ensina o VVPost a ler uma linguagem, um framework ou um padrão da casa com `contributes.extractors`. O que ele
acha vira fato do backend, que as páginas citam como `tipo:nome`, o lint confere, o `vvpost docs coverage` conta e o
contrato do backend (`contrato.obk`, [documentação](documentation.pt-BR.md#contrato-do-backend)) funde.

```json
"contributes": {
  "extractors": [
    {
      "id": "outbox",
      "title": "Outbox em tabela",
      "kinds": ["outbox"],
      "files": "**/*.cs",
      "detect": { "files": ["*.csproj"] },
      "kindSchemas": { "outbox": { "title": "Outbox", "attributes": { "type": "object", "properties": { "table": { "type": "string" } } } } },
      "patterns": [
        { "kind": "outbox", "regex": "new OutboxMessage\\(\"(\\w+)\"\\)", "attributes": { "table": "OutboxMessages", "event": "$1" }, "links": [{ "rel": "message", "to": "message:$1" }] }
      ]
    }
  ]
}
```

- **Padrões** rodam no VVPost, sem processo e sem permissão: um fato por casamento, no formato do `facts.patterns` do
  projeto, com `attributes` e `links` usando `$1` ou `$<nome>` para os grupos.
- **Código**: sem `patterns`, o plugin exporta `extractors[id].extract(ctx)`. `ctx.files` traz os arquivos que casam
  com `files` (`{ path, text }`, em lotes; quem lê é o VVPost, com cache por arquivo) e ele devolve
  `{ objects: [{ kind, name, file, line, detail?, attributes?, links? }] }`. Objeto de outro tipo ou de arquivo fora do
  lote fica de fora. Sem rede e sem disco.
- `kindSchemas` traz um tipo novo (título e JSON Schema dos atributos), citável e conferido como os do contrato.
- O extrator com código também recebe `ctx.config`: `kinds` quando a leitura pede os tipos sob demanda
  (`route-access`, `message-schema`), com os marcadores de acesso do projeto em `access` e os tipos de mensagem em
  `messages`.
- `detect` diz quando o extrator serve.

**O núcleo do VVPost não lê código.** Rotas e chamadas HTTP, tabelas e migrations, configuração e feature flags, filas
e mensagens, jobs e agendamento, permissões e acesso por rota, cache e limites, integrações, métricas, spans e eventos
de log, códigos de erro, estados do domínio e recursos da IaC (Terraform, CloudFormation, Kubernetes e Helm, alertas do
Prometheus, dashboards do Grafana, SLOs) vêm dos extratores oficiais, um por ecossistema: `vvpost-extractor-dotnet`,
`-node`, `-python`, `-java`, `-go`, `-ruby`, `-php`, `-iac` e `-contratos` (SQL, Prisma, gRPC `.proto`, schema GraphQL,
`.env.example` e o `.env` de cada ambiente). O núcleo guarda só as dependências dos manifestos, o schema guardado do banco
e os `facts.patterns` do próprio projeto. `vvpost plugin install --detect [pasta] --yes` acha a stack do repositório e
instala os que faltam; o `vvpost docs coverage` (e a cobertura no MCP) também sugere. Eles moram em `official/` do
`victorverdoodt/vvpost-plugins`, gerados de `packages/extractors` por `node scripts/build-official-extractors.mjs <pasta
official>` (`--check` falha quando ficaram para trás); cada arquivo é de um ecossistema só
(`packages/extractors/src/ecosystems.ts`), e juntos eles dão os mesmos fatos que todas as fontes.

### Exportadores da documentação

Um plugin acrescenta um formato ao **Enviar para…** e ao `vvpost docs export` com
`contributes.exporters`:

```json
"contributes": {
  "exporters": [{ "id": "docusaurus", "title": "Docusaurus", "description": "docs/*.md e sidebars.js" }]
}
```

O `id` é o `provider` do destino no `vvpost.publish.json` (minúsculas, dígitos e hífens; `html` e
`confluence-cloud` são do VVPost). O código exporta `exporters[id].export(ctx)`:

```js
/** @type {import('@vvpost/plugin-sdk').PluginModule} */
module.exports = {
  exporters: {
    docusaurus: {
      export(ctx) {
        const files = []
        const walk = (nodes) => nodes.forEach((n) => {
          if (n.page) files.push({ path: `docs/${n.key.replace(/[^a-z0-9]+/gi, '-')}.md`, page: n.key, text: `# ${n.title}\n\n${n.page.markdown}` })
          walk(n.children)
        })
        walk(ctx.bundle.nodes)
        return { files }
      }
    }
  }
}
```

| Campo do `ctx` | O que é |
| --- | --- |
| `bundle` | A documentação montada e sem segredos: `nodes` (a árvore da estrutura, cada página com `blocks`, a árvore neutra com títulos, tabelas, código, alertas, diagramas e links entre páginas, e `markdown`), `assets` (imagens e diagramas, com os bytes em `base64`), `meta` (título, versão, cor e logo do modelo), `api.endpoints` e `site` |
| `changelog` | O histórico das exportações nesta pasta, com a entrada desta no topo |
| `previous` | O `vvpost-site.json` da exportação anterior, ou `null` |
| `timeoutMs`, `signal`, `log(...)` | Como nos nós (o tempo de uma exportação é de 3 minutos) |

`export` devolve `{ files: [{ path, text | base64, page? }] }`. O VVPost confere cada caminho
(relativo, dentro da pasta de saída, sem `..` e sem o `vvpost-site.json`) e grava; o processo do
plugin continua sem escrita em disco. `page` liga o arquivo a uma página: no app, a página que
mudou só é regravada com a confirmação da pessoa, e o diff do plano mostra o texto do arquivo. O
exportador não tem `ctx.http`. O oficial [vvpost-plugin-mkdocs](../plugins/vvpost-plugin-mkdocs/index.js)
é um exemplo completo.

### Publicadores da documentação

Um publicador leva a documentação a um destino remoto, com a conta da pessoa. O manifesto diz com
quem ele fala e como a credencial entra:

```json
"contributes": {
  "publishers": [
    {
      "id": "wiki",
      "title": "Wiki da empresa",
      "hosts": ["wiki.empresa.com"],
      "auth": { "type": "bearer", "label": "Token de integração", "help": "https://wiki.empresa.com/tokens" }
    }
  ]
}
```

| Campo | O que é |
| --- | --- |
| `hosts` | Os únicos hosts a que o `ctx.http` do publicador chega (`api.x.com`, `*.x.com`, com porta se não for a padrão), só por HTTPS; HTTP só para `127.0.0.1`, `localhost` e `[::1]`. A aba Extensões e Plugins mostra a lista antes de instalar |
| `auth.type` | `bearer` (`Authorization: Bearer`), `basic` (a pessoa cola `usuário:token`) ou `header` (o token no header de `auth.header`) |
| `auth.label`, `auth.help` | O que a pessoa cola no **Enviar para…** e onde aprender a gerar (HTTPS) |

O código exporta `publishers[id]` com `plan(ctx)` e `publish(ctx)`, e `session(ctx)` opcional:

```js
/** @type {import('@vvpost/plugin-sdk').PluginModule} */
module.exports = {
  publishers: {
    wiki: {
      async session(ctx) {
        const r = await ctx.http.send({ method: 'GET', url: 'https://wiki.empresa.com/api/me' })
        if (r.status !== 200) throw new Error(`HTTP ${r.status}`)
        return { account: r.json().name, destination: ctx.target.destination }
      },
      async plan(ctx) {
        // Só lê: compara ctx.bundle (as páginas) com o destino e ctx.bundle.published (o que já foi).
        return { destination: { label: ctx.target.destination }, items: [/* { key, kind, title, path, action } */] }
      },
      async publish(ctx) {
        // Cria o que é create; update, conflict e orphan só com a chave em ctx.approval.
        return { items: [/* { key, outcome, id, version, url } */] }
      }
    }
  }
}
```

| Campo do `ctx` | O que é |
| --- | --- |
| `target` | O destino do `vvpost.publish.json`: `id`, `name`, `provider`, `destination` e `diagrams` |
| `http` | Como nos nós, mas só para os `hosts`, já com a credencial da pessoa (o plugin não a vê, e o `Authorization` ou `Cookie` que ele puser é trocado). Redirecionamentos não são seguidos |
| `bundle` | Em `plan` e `publish`: o pacote dos exportadores, mais `published` (o que o destino já tem, pela chave) |
| `plan`, `approval` | Em `publish`: o plano que a pessoa viu e o que ela confirmou (`update`, `conflicts`, `archive`) |
| `timeoutMs`, `signal`, `log(...)` | Como nos nós (30 s na sessão, 3 min no plano, 10 min na publicação; até 5.000 requisições por chamada) |

`session` lançar diz que a credencial não serve: no **Entrar**, ela nem é guardada. O VVPost confere
o plano e o resultado campo a campo; uma página que o plugin diz ter mudado sem a confirmação vira
falha e não vai para o `vvpost.publish.json` ([Publicadores de plugins](publish.pt-BR.md#publicadores-de-plugins)).

### Ciclo de vida do processo

O processo sobe na primeira chamada a qualquer contribuição do plugin, carrega o `main` uma vez
e atende as chamadas em paralelo (nós independentes do fluxo rodam juntos). Depois de 60 s
sem chamadas ele para. Estado global do módulo vive enquanto o processo vive, então não conte
com ele entre execuções. O processo só lê a pasta do plugin: o que ele precisar em runtime
(dependências, dados) vai dentro dela, e um `node_modules` com links para fora da pasta não
carrega. Um `main` que lança ao carregar deixa o plugin com o erro na
aba Extensões e Plugins e os nós com `PLUGIN_UNAVAILABLE`.

### Publicar um plugin

**Comece pelo template:** `vvpost plugin new meu-plugin --github <login>` cria um plugin com um nó de exemplo, sem
dependências (receita `none`), testes do `node --test`, um README e o CI (`.github/workflows/ci.yml`) que monta como o
índice monta e carrega como o app carrega (`vvpost plugin build` e `vvpost plugin index compat`). O id vem da pasta (o
prefixo `vvpost-` é reservado); depois do commit, `vvpost plugin submit . --key <arquivo.key>` abre o pull request no
índice, e o CI do índice aceita do jeito que saiu.

O CLI tem as ferramentas de quem publica (`vvpost plugin`, sem precisar de workspace):

```sh
vvpost plugin keygen --out acme.key          # uma vez; guarde a chave fora do repositório
vvpost plugin pack ./acme-greeter --key acme.key
# Pacote: acme-greeter-1.2.0.zip (3 arquivos, 2 KB)
# SHA-256: 5f0c...
# Assinatura: 1a2b:3c4d:...
# Entrada em plugins[].versions do vvpost-registry.json: { "version": "1.2.0", "url": ..., "sha256": ..., "publicKey": ... }
vvpost plugin verify acme-greeter-1.2.0.zip  # 0 se a assinatura for válida
```

`pack` assina (com `--key`), grava `vvpost-plugin.sig.json` na pasta e gera o `.zip` com todos os
arquivos menos `.git`. Distribua o `.zip` direto ou publique a entrada num registro. `sign`
só assina a pasta. Assine depois da última mudança: qualquer arquivo mudado invalida a
assinatura.

### Montar da fonte (catálogo de plugins)

O catálogo de plugins prende cada versão a um commit do repositório do autor: o VVPost busca esse
commit e monta o plugin ele mesmo, e só instala se o pacote gerado tiver o hash que o índice
anuncia. A montagem segue uma receita que o VVPost conhece, nunca um comando do autor:

| `build` | O que o VVPost faz |
| --- | --- |
| `none` | Copia os arquivos do repositório (ou da pasta do plugin num monorepo), sem `.git`, `.github` e `node_modules` |
| `npm` | O mesmo, mais `npm ci --omit=dev --ignore-scripts` com o `package-lock.json`. Toda dependência de produção precisa vir do registro do npm, com integridade sha512; dependência do Git ou por link é recusada, e scripts de instalação não rodam |
| `bundle` | O `entry` (TypeScript ou JavaScript) e as dependências de produção (como no `npm`) num `main` só (CommonJS `.js` ou `.cjs`). O pacote leva os arquivos do repositório e o `main` gerado, sem `node_modules` |

Sem `build`, vale `npm` quando o repositório tem `package-lock.json` com dependências, e `none` se não. A busca
do commit não roda hooks e recusa links simbólicos e submódulos. O resultado vira um `.zip` canônico
(arquivos em ordem, datas zeradas) com os bytes do commit, sem a conversão de fim de linha do `core.autocrlf` nem do `.gitattributes`: em qualquer máquina, o mesmo commit dá o mesmo SHA-256. Num repositório sem mudanças por commitar, o `build` também monta a partir do commit, e não da pasta.

O bundler do `bundle` é o esbuild em WebAssembly (`esbuild-wasm`), que não vem no instalador: a primeira montagem
que precisa dele baixa o pacote oficial do registro do npm (uns 4 MB; `VVPOST_BUILDKIT_REGISTRY` aponta um espelho)
e só o usa se conferir com a integridade fixada no código do VVPost. A cópia fica em `~/.vvpost/buildkit`
(`VVPOST_BUILDKIT_DIR` troca), dividida pelo app e pelo CLI. O bundle roda num processo à parte com as permissões do
Node ligadas: lê só o plugin e o kit, grava só a saída, sem subprocesso nem worker e, no Linux com user namespaces,
sem rede. Os imports são resolvidos pelo VVPost (arquivos relativos, `./x.js` apontando para `x.ts`, `exports` e
`main` dos pacotes, módulos do Node de fora), com caminhos relativos ao plugin: o mesmo commit dá o mesmo `main` em
qualquer máquina e pasta. O bundler nunca executa o código do plugin.

```sh
vvpost plugin build . --key acme.key   # monta como o VVPost monta e assina o resultado
# Montado: acme-greeter@1.2.0 em vvpost-build (receita npm, 42 arquivos)
# artifactSha256: 9e1f...
# Versão para plugins/acme-greeter.json no índice: { "version": "1.2.0", "commit": "3f1c...", ... }
vvpost plugin check-entry plugins/acme-greeter.json --signatures signatures
# acme-greeter@1.2.0: confere (9e1f...)
```

`build` mostra a versão pronta para a entrada do índice (com o commit, se o repositório não tiver
mudanças por commitar). A assinatura do autor fica em `vvpost-build/vvpost-plugin.sig.json`: como a
montagem é reproduzível, ela vale também para o que o índice e quem instala montarem. `check-entry` é o
que o CI do índice roda em cada PR: busca o commit de cada versão, monta e confere o hash, o id, a
versão, as permissões, o que o plugin contribui e a assinatura (`signatures/<id>/<versão>.sig.json`)
contra a entrada. O formato da entrada é o schema
[`plugin-index-entry.json`](../packages/schemas/schemas/plugin-index-entry.json).

No terminal, o catálogo usa as mesmas fontes e a mesma montagem da aba:

```sh
vvpost plugin sources add https://github.com/acme/vvpost-plugins-acme --name Acme
vvpost plugin search greeter              # acme-greeter@1.2.0   [Acme] Saudações pela API Acme
vvpost plugin info acme-greeter           # versões, permissões, repositório, assinatura
vvpost plugin install acme-greeter        # monta, confere e mostra a prévia (não instala)
vvpost plugin install acme-greeter --yes  # instala
vvpost plugin install acme-greeter acme-kafka --yes   # uma lista: a prévia de todos antes; com um falho, nada entra
vvpost plugin install --file plugins.txt --yes        # a lista num arquivo: um id (ou id@versão) por linha, ou JSON
vvpost plugin sources disable Comunidade
```

Com o mesmo id em duas fontes, `install` pede `--source <nome>`. Numa lista, o que já está instalado na versão pedida
fica, então o mesmo comando serve de script de setup.

Para mandar uma versão ao índice num comando só, `submit` monta do commit, assina e abre o pull request no
[vvpost-plugins](https://github.com/victorverdoodt/vvpost-plugins) pelo seu `gh`, num fork:

```sh
git push                                   # o CI do índice busca o commit no seu repositório
vvpost plugin submit . --key acme.key      # Pull request aberto: https://github.com/victorverdoodt/vvpost-plugins/pull/12
vvpost plugin submit . --key acme.key --index-dir ../vvpost-plugins   # só escreve no seu checkout do índice
vvpost plugin submit . --key acme.key --dry-run                       # só mostra os arquivos
```

Na primeira vez ele escreve a entrada (`plugins/<id>.json`, com o nome, a `description` como resumo, a
`license` do `package.json` ou `--license`, as categorias pelo que o plugin traz, a chave pública e o
repositório do remoto `origin`), o `owners/<id>.json` com o seu login do GitHub e a assinatura. Nas
versões seguintes, põe a versão no fim da entrada. Versão já publicada, outra chave ou outro repositório
são recusados: esses são pull requests à mão, revisados pela curadoria. `--index <dono/repo>` aponta para
um índice privado com o mesmo layout.

### Testar o plugin

Instale a pasta pela aba Extensões e Plugins, crie um fluxo com o nó e rode. Para mudar o código,
instale de novo (substitui a versão).

#### O ciclo de desenvolvimento: `vvpost plugin dev`

Enquanto escreve o plugin (você ou um agente), deixe `vvpost plugin dev <pasta>` rodando. A cada gravação na pasta (fora
`node_modules`, `.git` e a assinatura), ele faz uma rodada:

1. relê e valida o manifesto; na receita `bundle`, monta o `main` antes;
2. sobe o `main` num processo novo, como o app sobe (isolado, só a pasta do plugin, só a rede declarada), e confere que
   ele exporta cada nó, adapter, exportador, publicador e extrator do manifesto, com o `console.*` do carregamento;
3. chama `pages[id].call` com os métodos que o app chama sozinho para desenhar (`explorer`, `status`, `chat.threads` e
   `docs`, os que a página declara) e guarda o que voltou;
4. abre cada página num Chromium sem janela, num iframe `sandbox="allow-scripts"` com a mesma ponte do app
   (`window.vvpost`) e o tema escuro, espera ela parar de mudar e guarda o texto visível, o número de elementos, o
   console, as exceções sem tratamento, cada chamada a `window.vvpost` e a captura da tela (PNG).

```bash
vvpost plugin dev acme-painel                               # olha a pasta e mostra um resumo por rodada
vvpost plugin dev acme-painel --json - --capture capturas   # uma linha de JSON por rodada, para o agente
vvpost plugin dev acme-painel --once --json -               # uma rodada só: sai com 0 (tudo certo) ou 1
```

`vvpost.call` roda no processo do plugin. `vvpost.request` e o `ctx.http` do `call` não vão a servidor nenhum: as
respostas vêm de `--responses <arquivo.json>`, por método e caminho (`{ "GET /jobs": { "status": 200, "body": [...] } }`),
e o que não está lá falha com `DEV_NO_RESPONSE`. `vvpost.repo`, `vvpost.findings`, `vvpost.containers` e `vvpost.secrets` precisam do
workspace aberto e falham com `DEV_UNAVAILABLE`: confira essas partes no app. A rodada falha (`ok: false`) com o manifesto
inválido, o `main` que não carrega ou não exporta o que declara, um método de desenho que lança, e a página com exceção
sem tratamento, erro no console ou chamada sem resposta depois de 10 s.

As páginas abrem pelo `playwright-core`, procurado na pasta do plugin e na instalação do VVPost
(`npm i -D playwright-core` na pasta do plugin, se faltar), com o Chromium do Playwright ou o Chrome ou o Edge da
máquina; `--browser <executável>` (ou `VVPOST_PLUGIN_DEV_BROWSER`) escolhe outro. Sem navegador, a rodada segue sem
as páginas e diz o motivo em `renderSkipped`. As capturas vão para `--capture` (padrão: uma pasta temporária), uma por
página e rodada (`painel-3.png`). Os testes do VVPost mostram como exercitar um plugin sem
a interface: [`test/plugins.test.ts`](../test/plugins.test.ts) usa o `PluginManager` com uma
pasta temporária de plugins.
