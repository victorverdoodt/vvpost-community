<p align="right"><a href="README.md">English</a> · <b>Português</b></p>

<br />
<p align="center">
  <img src="resources/icon.svg" width="88" alt="VVPost" />
</p>

<h1 align="center">VVPost</h1>

<p align="center">
  Workspace de documentação viva para backend, local-first e preparado para agentes de IA.<br />
  <strong>A documentação do seu backend, ligada ao que executa.</strong><br />
  Pare de manter a documentação da API à mão: deixe ela executável, versionada e em sincronia com o código.<br />
  Endpoints, contratos, arquitetura, fluxos entre serviços e decisões ficam em arquivos do seu Git.
  O VVPost gera a documentação a partir delas, sem IA, e as especificações vêm de você: escritas à
  mão, importadas da OpenAPI ou do Postman, ou mantidas por qualquer IA compatível com MCP. Pessoas, o CI e agentes leem, conferem e atualizam a mesma fonte, e ela quebra o build
  quando deixa de dizer a verdade.
</p>

<p align="center">
  <a href="https://github.com/victorverdoodt/vvpost-community/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/victorverdoodt/vvpost-community/actions/workflows/ci.yml/badge.svg" /></a>
  <a href="LICENSE"><img alt="Licença Apache 2.0" src="https://img.shields.io/badge/licen%C3%A7a-Apache%202.0-7565f0" /></a>
  <img alt="Plataformas" src="https://img.shields.io/badge/plataformas-Windows%20%7C%20macOS%20%7C%20Linux-3c4257" />
  <img alt="Node 22.19+" src="https://img.shields.io/badge/node-%E2%89%A522.19-3c4257" />
  <a href="CONTRIBUTING.pt-BR.md"><img alt="PRs são bem-vindos" src="https://img.shields.io/badge/PRs-bem--vindos-2ea043" /></a>
</p>

<p align="center">
  <a href="https://victorverdoodt.github.io/vvpost-community/pt-BR/">Site</a> ·
  <a href="#você-escreve-as-especificações-o-vvpost-gera-o-resto">De onde vêm as especificações</a> ·
  <a href="#demonstração-em-5-minutos">Ver funcionando</a> ·
  <a href="#por-que-o-workspace-tem-tudo-isso">Por que tem tudo isso</a> ·
  <a href="#experimentar-sem-migrar">Experimentar nas suas APIs</a> ·
  <a href="docs/mcp.pt-BR.md">MCP</a> ·
  <a href="docs/README.pt-BR.md">Documentação</a>
</p>

<br />

A documentação de um backend não é só a lista de endpoints. É o contrato de cada API, a auth que
elas exigem, os eventos que mandam por WebSocket ou webhook, o caminho que um pedido percorre entre
serviços, o diagrama de contexto, as decisões de arquitetura e o guia de quem vai integrar. Hoje
cada pedaço mora num lugar: a spec num arquivo, as requisições numa coleção, a arquitetura numa
wiki, o diagrama numa imagem. Nenhum deles sabe dos outros, e todos envelhecem calados. Com boa
parte do código escrita por agentes de IA, as mudanças chegam mais rápido do que alguém consegue
revisar a documentação, e o próprio agente precisa de uma fonte confiável sobre o backend que
está alterando.

O VVPost trata essa documentação como código vivo. Conectores, endpoints, cenários de teste,
fluxos, diagramas e páginas em Markdown são arquivos do projeto, no seu Git, e se citam em vez de
se copiar. O guia de integração mostra o endpoint como ele está agora; o exemplo do guia é um
cenário que roda no CI; o fluxo entre serviços é o mesmo arquivo que executa e vira diagrama de
sequência no PDF. Qualquer agente de IA ligado pelo servidor MCP atualiza tudo isso no mesmo passo em
que muda o código, sem nunca ver uma credencial.

[![O tour de 46 segundos, filmado do app: abrir o workspace, ler um endpoint documentado, testar, rodar cenários e fluxos, e um agente atualizar o guia pelo MCP](site/img/tour.webp)](https://victorverdoodt.github.io/vvpost-community/pt-BR/#tour)

<p align="center"><sub><a href="https://victorverdoodt.github.io/vvpost-community/pt-BR/#tour">Veja o tour de 46 segundos</a>: abrir o workspace, ler um endpoint documentado, enviar, rodar cenários e fluxos, e um agente atualizar o guia pelo MCP. Filmado do app, no projeto de demonstração.</sub></p>

> A interface vem em português do Brasil e em inglês. Ela segue o idioma do sistema, e as
> **Configurações** trocam. A documentação que você escreve no projeto também pode ter traduções
> (`guia.md` e `guia.en.md` ao lado).

## Você escreve as especificações, o VVPost gera o resto

O VVPost é um gerador no sentido clássico, sem IA: das especificações do projeto (endpoints,
schemas, conectores, fluxos e páginas) ele monta a referência, os diagramas, o contexto C4 e a
sequência de cada fluxo, exportados para PDF, site estático, Markdown ou o formato de um plugin, num padrão só para o backend inteiro, do contrato de cada endpoint
à arquitetura de ponta a ponta. O que ele não faz é escrever essas especificações. Elas vêm de três
lugares, misturados à vontade no mesmo projeto:

- **À mão**, nos editores do app, com modelos C4, arc42, ADR e Diátaxis para todo serviço seguir o
  mesmo padrão.
- **Importado** do que você já tem: OpenAPI, Postman, Insomnia, Bruno, HAR e WSDL. Se a spec é
  gerada pelo código, o [`vvpost sync`](docs/openapi-sync.pt-BR.md) a mantém como fonte do contrato.
- **Pela IA que você já usa**: Claude Code, Cursor, Copilot, Codex ou qualquer cliente que fale
  [MCP](docs/mcp.pt-BR.md). O modelo que escreve é o seu; o VVPost dá a ele a estrutura, as regras
  e as conferências.

Venham de onde vierem, as especificações são os mesmos arquivos no seu Git, geram a mesma
documentação e são conferidas pelo mesmo `validate`, `lint` e cenários.

## O que faz uma documentação ser viva

1. **Ela cita o que existe, em vez de copiar.** Conectores, endpoints, cenários, fluxos, ambientes
   e páginas são arquivos relacionados no seu Git. Uma página escreve
   `{{> endpoint pagamentos/criar_cobranca}}` e mostra o endpoint como está agora; se alguém o
   renomeia, a página aponta o arquivo e a linha, e `vvpost validate` barra o PR.
2. **Ela roda.** O mesmo motor executa no app, no CLI, no CI e no agente. Cada endpoint documentado
   tem **Testar**, cada exemplo pode ser um cenário com asserções e cada fluxo descrito é um fluxo
   que executa. Documentação que não dá para executar não tem como provar que está certa.
3. **Ela muda junto com o código.** Pelo MCP, o agente de IA que altera o backend, seja qual for,
   também atualiza o catálogo, as páginas e os diagramas que citam o que mudou, confere que nenhuma
   menção ficou para trás e gera o PDF de novo, com operações estruturadas e credenciais que ele não
   lê.

## Por que o workspace tem tudo isso

Visto de fora, o VVPost parece três ferramentas que você talvez já tenha. Um **cliente de API**
executa requisições e gerencia coleções. A **documentação de API** descreve contratos e
comportamentos. Os **testes de API** verificam respostas e regressões. Boas ferramentas de cada tipo
importam specs e rodam asserções; a dor costuma ser que cada uma guarda a própria representação da
mesma API, e com o tempo elas se afastam: a coleção chama um endpoint que a spec não tem mais, o guia
mostra um exemplo que nenhum teste roda e o teste confere um campo que ninguém documentou. O VVPost
conecta contratos, documentação, execução e testes num modelo versionado, compartilhado entre o app,
o CI e os agentes e conferido pela mesma validação, então o endpoint documentado é o que você envia e
o exemplo do guia é o cenário que o CI roda. Cada peça abaixo está lá porque, sem ela, uma
parte do backend não poderia ser documentada, conferida ou entregue a um agente com segurança:

| Peça | O que ela faz pela documentação |
| --- | --- |
| **Catálogo com herança** | É a referência das APIs: cada endpoint com schema, exemplos e a auth e os headers que realmente valem, herdados da base corporativa e com a origem de cada valor. |
| **Páginas `.md`, modelos e diagramas** | Documentam o que não é endpoint: contexto e containers (C4), arc42, decisões (ADR), guias (Diátaxis) e diagramas Mermaid, com a mesma cara em todos os serviços. Saem em PDF, site HTML estático, Markdown, MkDocs (plugin) ou o formato que um exportador de plugin trouxer. |
| **Cliente de requisições** | Não dá para documentar um protocolo que você não consegue chamar. REST, GraphQL com introspecção, WebSocket, SSE e Socket.IO, gRPC e Kafka por plugin, SOAP pelo WSDL importado. O **Testar** de cada endpoint confere a documentação contra a API real. |
| **Cenários de teste** | São os exemplos que se provam: o caso de sucesso e os de erro que o guia mostra rodam em matriz por ambiente, no app e no CI. |
| **Fluxos** | Documentam o caminho entre chamadas e serviços (login, cliente, cobrança) como algo que executa, e saem no documento como diagrama de sequência em vez de um desenho que envelhece. |
| **Mock server e webhooks locais** | A documentação responde antes de o backend existir: quem integra usa os exemplos documentados, e os eventos que a API manda de volta podem ser recebidos e conferidos. |
| **Cofre, Secret Sanitizer e dados pessoais** | Uma documentação que executa precisa de credenciais. Sem o cofre, elas iriam para o Git, para o PDF e para o contexto do agente. Os valores ficam fora do projeto, e o que sai para a IA vem mascarado. |
| **Ambientes protegidos e limites de disparo** | Deixam o agente testar o que documenta sem escrever em produção. |
| **Import, `sync` e export** | Começam a documentação pelo que já existe (OpenAPI, Postman, Insomnia, Bruno, HAR, WSDL), deixam a spec gerada pelo código mandar no contrato e devolvem tudo em formato aberto se o time sair. |
| **`validate`, `lint` e o CLI** | Fazem a documentação quebrar o build quando mente: referência quebrada, schema que não bate, cenário que falha, regra do time violada. |
| **Servidor MCP** | Entrega a mesma documentação ao agente, para ele consultar o backend antes de mexer e atualizar a doc no mesmo PR do código. |
| **Git, Enviar para… e plugins** | Guardam a documentação onde o código mora, publicam onde ela é lida (site HTML estático, MkDocs para o Backstage, Confluence Cloud no Enterprise) e acrescentam protocolos, passos e formatos que o core não cobre. |

Se uma peça não ajuda a descrever o backend, a provar que a descrição está certa ou a mantê-la
atualizada com segurança, ela não entra.

## Por onde começar

| Você quer | Comece por |
| --- | --- |
| Ver funcionando em poucos minutos | [Demonstração em 5 minutos](#demonstração-em-5-minutos), depois [Na prática](#na-prática) |
| Documentar as suas APIs sem mudar o fluxo do time | [Experimentar sem migrar](#experimentar-sem-migrar) e [Agentes de IA mantêm a documentação](#agentes-de-ia-mantêm-a-documentação) |
| Entender a arquitetura ou contribuir | [Para quem contribui](#para-quem-contribui) |

Também neste README: [O que a documentação cobre](#o-que-a-documentação-cobre) ·
[Como ela se prova](#como-ela-se-prova) · [O que fica protegido](#o-que-fica-protegido-e-até-onde) ·
[Arquivos seus, no seu Git](#arquivos-seus-no-seu-git) · [CLI para CI/CD](#cli-para-cicd) ·
[Community e Enterprise](#community-e-enterprise)

## Demonstração em 5 minutos

> [!WARNING]
> **Beta.** Os primeiros instaladores (Windows e Linux) estão na página de
> [Releases](https://github.com/victorverdoodt/vvpost-community/releases/latest)
> (`v0.5.2-beta`, ainda beta). Eles **ainda não são assinados**: o SmartScreen do Windows mostra "O Windows
> protegeu o computador", e você abre em **Mais informações** → **Executar assim mesmo**. Conte com
> arestas; o macOS ainda não está lá.

Para rodar a partir do código-fonte, você precisa do [Node.js](https://nodejs.org) 22.19 ou mais
novo e do [Git](https://git-scm.com) ([empacotamento](docs/packaging.pt-BR.md)).

```bash
git clone https://github.com/victorverdoodt/vvpost-community.git
cd vvpost-community
npm ci && npm run build
node scripts/demo-server.mjs &      # a API de mentira do projeto de demonstração, na porta 4010

# cenários e fluxos do projeto de demonstração, como no CI (um cenário falha de propósito)
VVPOST_SECRET_CLIENT_SECRET=demo-secret node out/main/cli.js run --workspace examples/demo-workspace --env env.dev

npm run dev                          # abre o app
```

No app, abra uma cópia de `examples/demo-workspace` em **Abrir workspace** e siga o
[início rápido](#início-rápido): abrir a documentação C4 do projeto, testar um endpoint a partir
dela, rodar a matriz de cenários e o fluxo de checkout e ver o documento sair em PDF.

## Na prática

O [projeto de demonstração](examples/demo-workspace) documenta o backend de pagamentos de uma
empresa fictícia. Cada API é um fluxo-base com a URL, a auth e os headers, e cada endpoint é um
fluxo de requisição que herda dele. A base de pagamentos herda da base corporativa, que tem o
OAuth2:

```json
{
  "id": "connector.payments.v1",
  "name": "Payments Service v1",
  "extends": "connector.corporate.base",
  "defaults": { "basePath": "/payments/v1", "headers": { "X-Tenant": "acme-billing" } },
  "nodes": []
}
```

O endpoint de cobrança é um fluxo de um nó só, com o schema do corpo e os cenários de teste ao lado:

```json
{
  "id": "connector.payments.v1.create_charge",
  "name": "Criar cobrança",
  "extends": "connector.payments.v1",
  "nodes": [{
    "id": "request",
    "type": "request",
    "request": {
      "method": "POST",
      "url": "/charges",
      "bodySchema": { "required": ["amount", "currency", "customer_id", "method"] }
    }
  }],
  "scenarios": [{
    "name": "Sucesso com PIX",
    "assertions": [{ "target": "status", "operator": "equals", "expected": 201 }]
  }]
}
```

O guia de integração é um `.md` comum, que cita o endpoint em vez de copiá-lo:

```markdown
## Criar uma cobrança

{{> endpoint connector.payments.v1/create_charge}}
```

Na prévia (a imagem acima), a diretiva vira a referência do endpoint como ele está agora: método,
URL, headers herdados, schema e o diagrama de sequência da auth. O documento do projeto, no modelo
C4, junta essas páginas com o diagrama de contexto, o mapa dos conectores, os fluxos e os
ambientes. Se alguém renomear o endpoint, o documento mostra o aviso com arquivo e linha em vez de
continuar descrevendo uma API que não existe mais, e o `vvpost validate` falha no CI.

O endpoint é só uma das referências. Uma página cita o que já existe no workspace, e o texto
montado acompanha a origem:

```markdown
{{> request connector.payments.v1/create_charge/tc_pix_ok}}
{{> include docs/erros.md#saldo}}

| Cenário            | Id   | Retorno                                  |
| ------------------ | ---- | ---------------------------------------- |
| Campanha sem saldo | 1042 | {{> cell docs/mensagens.md#erros 1042}} |
```

O `request` traz o cenário que o CI roda, com as asserções; o `include`, uma seção de outra página.
O `cell` vale dentro de uma célula: acha na tabela de mensagens a linha do id 1042 e põe o
texto dela, então a tabela de cenários mostra a mensagem de agora sem copiá-la. A mesma tabela de
mensagens é a que o endpoint cita em `hints`: quando o teste recebe o 1042, a linha aparece como
[dica viva](docs/tests.pt-BR.md#dicas-vivas) no resultado, com **Abrir na doc**. Id, seção ou
endpoint que sumiu vira aviso com arquivo e linha, e o `vvpost validate` barra.
[Diretivas](docs/documentation.pt-BR.md#referência-a-uma-célula)

Um trecho citado também pode vir pela metade, conforme quem lê: `hide=` deixa partes de fora, como
a descrição de negócio de um fluxo num guia técnico (`{{> flows hide=description}}`) ou os cenários
de um endpoint (`{{> endpoint … hide=description,scenarios}}`), na prévia e em todas as exportações.
[Esconder partes de um trecho](docs/documentation.pt-BR.md#esconder-partes-de-um-trecho)

No app, o endpoint abre como uma requisição comum, com a auth e os headers herdados já no envio, e
a mesma aba mostra o grafo no Canvas. [Herança entre fluxos](docs/flows.pt-BR.md#herança-entre-fluxos)

No pipeline, os mesmos arquivos viram testes, e o exemplo documentado que deixou de valer aparece
como falha:

```text
$ vvpost run --workspace ./acme-payments --env env.dev
Cenários · connector.payments.v1 (3, 62 ms)
  ✓ env.dev create_charge/tc_pix_ok 201 · 7 ms
  ✓ env.dev create_charge/tc_invalid_amount 400 · 9 ms
  ✗ env.dev create_charge/tc_expected_failure 402 · 10 ms
      status equals: esperado 201, recebido 402

Fluxo · flow.checkout [env.dev] ✓ (5 nós, 17 ms)
```

E um agente de IA ligado pelo servidor MCP lê esse catálogo, roda os cenários, grava a mudança num
lote validado e atômico e atualiza o guia e o PDF que citam o endpoint.

O VVPost também lê conectores com todos os endpoints num arquivo só, e `vvpost migrate` converte
um formato no outro com a mesma herança. [Converter conectores em fluxos](docs/flows.pt-BR.md#converter-conectores-em-fluxos)

## Experimentar sem migrar

Não é preciso mudar o fluxo do time para ver se o VVPost serve. Comece documentando uma API, numa
pasta nova, a partir do que você já tem:

```bash
# uma spec ou coleção que já existe vira um projeto do VVPost; o arquivo de origem não muda
mkdir apis && node out/main/cli.js import ./openapi.yaml --workspace ./apis

node out/main/cli.js validate --workspace ./apis                   # schemas, herança e documentação
node out/main/cli.js lint --workspace ./apis                       # estilo e erros comuns (regras no formato do Spectral)
node out/main/cli.js docs --workspace ./apis --out referencia.md   # referência gerada, com diagramas
node out/main/cli.js connect ./meu-servico --workspace ./apis      # liga o agente do repositório ao projeto
```

O import lê os formatos mais usados (coleção Postman v2.1, OpenAPI 3.x e Swagger 2.0, Insomnia,
Bruno, HAR e WSDL) e, no app, mostra a hierarquia para revisar antes de gravar
([Importar e exportar](docs/import-export.pt-BR.md)). A partir daí você já tem a referência gerada,
chama os endpoints com a auth herdada, escreve as páginas de arquitetura e os cenários e deixa um
agente trabalhar no projeto. Se não ficar, nada se perde: o projeto exporta de volta como coleção
ou como OpenAPI 3.1 ([exportar](docs/import-export.pt-BR.md#exportar-para-o-postman-e-openapi)), e uma
spec que continua mudando fora do VVPost pode ser
[reimportada](docs/import-export.pt-BR.md#reimportar-a-spec), com a revisão do que mudou em cada
endpoint.

### Time code-first: a spec do código manda

Se a sua OpenAPI é gerada pelo código, ela já é o contrato, e o VVPost não vira uma segunda fonte
para manter. O projeto fica vinculado à spec, e o `vvpost sync` relê a spec e aplica o que mudou:
endpoints novos, alterados e removidos seguem o código, enquanto o que a spec não diz (cenários,
exemplos de resposta, fluxos, páginas, diagramas, ambientes e a auth) fica no VVPost. No CI,
`vvpost sync --check` falha quando a documentação ficou para trás e mostra o que a mudança quebra
(o cenário cujo corpo saiu do schema novo, o fluxo que chama um endpoint removido, a página que o
cita). O agente faz o mesmo pela ferramenta MCP `sync_openapi`.

```bash
node out/main/cli.js sync --link ./openapi.yaml --connector pagamentos --workspace ./apis  # projeto que já existe
node out/main/cli.js sync --check --workspace ./apis                                         # no CI, depois de gerar a spec
```

[Como adotar num time code-first](docs/openapi-sync.pt-BR.md)

Existe um custo de entrada: importar a spec ou a coleção, revisar a hierarquia de conectores e
escrever as primeiras páginas e cenários. Ele é menor quando a spec já existe, e o benchmark ainda
não o mede.

### Adotar no time

- **Sem o app.** O CLI e o MCP fazem quase tudo: importar ou sincronizar com a spec do código,
  ligar o agente com `vvpost connect`, documentar e conferir no CI. Quem não quer o app continua
  no cliente HTTP que já usa.
- **Onde fica o workspace.** Num repositório central da organização, com um projeto por serviço e
  a auth comum na raiz, ou numa pasta dentro do repositório de cada serviço, revisada no mesmo PR
  do código.
- **Segredos sem o app.** `vvpost secrets set <ambiente> <VAR>` grava no cofre local, com o valor
  digitado sem eco ou vindo do stdin.
- **Política obrigatória (Enterprise).** O workspace declara o Control Plane da organização e a
  configuração vem dele depois do login, sem arquivo distribuído pela TI. Sem login ou sem o módulo
  Enterprise, o MCP desse workspace fica só leitura; as credenciais só saem do broker para quem fez
  login, e as bases corporativas herdadas resolvem no `vvpost-mcp` pelo catálogo central.

Detalhes em [Adotar no time](docs/adocao.pt-BR.md).

## O que a documentação cobre

### O workspace

O **explorador** (`Ctrl+Shift+E`) mostra a documentação do backend inteira: conectores com os
endpoints e cenários, fluxos, ambientes, páginas `.md` e diagramas `.mmd`. Cada item abre numa aba
da mesma barra, com o editor do tipo dele:

- um `.md` abre com a prévia montada a partir do projeto, o texto puro ou os dois lado a lado;
- um endpoint abre na documentação dele, com **Testar**, **Schema do corpo** e **Rodar cenários**;
- uma requisição abre no cliente, e um conector, um cenário, um fluxo ou um diagrama, no editor
  próprio.

![Um .md na prévia, no texto puro e lado a lado, com a prévia acompanhando a digitação](docs/assets/gifs/previa-raw.gif)

**Novo** (`Ctrl+Shift+N`) cria qualquer peça a partir de um só lugar: página, diagrama, conector,
endpoint, cenário, fluxo, ambiente, requisição ou um projeto inteiro a partir de um modelo.
[Interface](docs/interface.pt-BR.md)

![Modal Novo para criar requisição, fluxo, conector, documento ou diagrama](docs/assets/screenshots/novo.png)

### O documento do projeto

Em **Documentação → Editor**, o Markdown fica de um lado e o PDF do outro, remontado enquanto você
digita. **Inserir** coloca diretivas de endpoint, conector, mapa do projeto, fluxos, ambientes e
trechos de outros documentos; o botão **Estilo da documentação** abre a metodologia (C4, arc42,
Diátaxis, ADR), logo, capa, sumário, cabeçalho, rodapé, cores e página. **Visualizar** mostra o
documento montado com **Testar** em cada endpoint, que abre a requisição pronta. Sai em PDF e em
`.md`, como site HTML estático (com busca e a página Mudanças, também no CI com `vvpost docs
export`), e **Enviar para…** publica onde o time lê. [Guia](docs/documentation.pt-BR.md)

![Editor do documento do projeto: o texto digitado no Markdown aparece no PDF ao lado](docs/assets/gifs/documentacao-pdf.gif)

### Arquitetura e decisões, não só endpoints

Comece de um modelo pronto (guia de API, C4 com `C4Context` e `C4Container`, arc42, Diátaxis ou
ADR) ou salve o do seu time como modelo do projeto, versionado em `docs/templates/`. Aplicar um
modelo troca a estrutura e o formato e mantém título, organização, versão e logo, então a
documentação de cada serviço sai com a mesma estrutura e a mesma cara.
[Modelos](docs/documentation.pt-BR.md#modelos-de-documentação)

![Documento C4 do projeto de demonstração com o diagrama de contexto](docs/assets/screenshots/documento-md.png)

### Diagramas Mermaid

Cada diagrama abre num editor com o código, a prévia redesenhada a cada tecla e uma paleta de
blocos (fluxograma, sequência, C4, arquitetura, classes, estados, ER) e de ícones. Fluxogramas e
diagramas de sequência também se editam no visual, arrastando e soltando, com o código acompanhando
cada mudança. O diagrama volta
para o bloco do Markdown ou para um `.mmd` próprio, e o editor recusa gravar por cima de um arquivo
que mudou por fora. No PDF, os diagramas saem nas cores do modelo e cabem na página: um fluxograma
alto escrito em etapas vira um diagrama por etapa, com pontas que ligam uma etapa à seguinte. No C4, as
linhas passam por baixo das caixas e os rótulos não ficam em cima de outro texto. A paleta mostra cada
bloco desenhado antes de inserir; **Exportar** grava PNG ou SVG, no tema claro ou escuro, com fundo de
cor ou transparente; e a **caneta** risca por cima da prévia, como num quadro de reunião, com o desenho
salvo no próprio diagrama e no PDF.
[Diagramas](docs/documentation.pt-BR.md#diagramas)

![Editor de diagramas Mermaid com paleta de blocos e prévia ao vivo](docs/assets/screenshots/diagrama.png)

### Catálogo com herança

A árvore de conectores mostra a configuração efetiva e de onde vem cada valor, seja o conector um
arquivo próprio ou um fluxo-base. Um workspace pode guardar vários projetos, com um Compartilhado de
bases e ambientes de que todos herdam ([Projetos](docs/git-workspace.pt-BR.md#projetos)). Cada conector tem a
documentação em Markdown ao lado, validação do corpo por JSON Schema e uma referência gerada com
auth, schemas, exemplos, cenários e diagramas de sequência. Uma spec OpenAPI importada pode ser
reimportada, e a revisão mostra o que mudou em cada endpoint antes de gravar. Um endpoint obsoleto
leva o dia em que sai do ar e para onde migrar; numa página, `{{> deprecations}}` lista os obsoletos e
`{{> changes v1.4.0}}` escreve as mudanças de contrato desde uma tag do Git, com as quebras primeiro.
[Catálogo](docs/catalog.pt-BR.md) · [Diretivas](docs/documentation.pt-BR.md#diretivas)

![Catálogo com a herança efetiva de um conector](docs/assets/screenshots/catalogo.png)

### Os protocolos do backend

Um backend fala mais do que REST, e documentar um protocolo exige poder chamá-lo para conferir o
que se escreve sobre ele. O cliente do VVPost cobre REST com auth headless (bearer, API key,
basic, OAuth2 com client credentials ou authorization code com PKCE, login com MFA, Digest, NTLM,
AWS SigV4 e OAuth 1.0, com o token só em memória), GraphQL com introspecção, autocomplete e
explorer de tipos, conexões WebSocket, SSE e Socket.IO com a tela de mensagens, SOAP a partir do
WSDL importado e, por plugin, gRPC e Kafka. Todas herdam a URL, os headers e a auth do conector.
[Guia](docs/quick-request.pt-BR.md) · [Plugins](docs/plugins.pt-BR.md)

![Requisição com a auth herdada do conector e a resposta](docs/assets/screenshots/quick-request.png)

## Como ela se prova

### Testar a partir da documentação

Cada endpoint documentado abre como requisição pronta, com a auth e os headers herdados. Uma
requisição é um fluxo de um passo visto de forma simples: **Simples | Canvas** troca a visão do
mesmo documento, `Ctrl+S` grava como fluxo, e os passos de antes (um login, a busca de um cliente)
rodam em segundo plano antes de cada envio. O corpo pode ser JSON, um formulário gerado do schema,
form-data ou binário, e a resposta tem visualizações, busca, filtro JSONPath/XPath e cookies.
Um servidor de homologação com certificado autoassinado ou vencido é chamado sem verificar o TLS só
naquele conector, endpoint, nó de fluxo ou aba, e o resultado avisa que não foi verificado; e o
token do OAuth2 vai onde a API espera: sem o `Bearer`, em outro header ou na query.
[Requisição e fluxo](docs/quick-request.pt-BR.md#requisição-e-fluxo-o-mesmo-documento) ·
[Certificados](docs/quick-request.pt-BR.md#rede-proxy-certificados-e-cookies) ·
[Auth](docs/quick-request.pt-BR.md#conectores-no-quick-request-headless-auth-binding)

![A requisição enviada na visão Simples, com o passo anterior rodando antes, e o mesmo documento no Canvas](docs/assets/gifs/requisicao-canvas.gif)

### Cenários: os exemplos que rodam

Testes *table-driven* por endpoint: cada cenário sobrescreve corpo, headers ou query e declara
asserções, e a matriz roda cenário × ambiente com esperado e recebido em cada célula. Os cenários
entram na referência do endpoint e podem ser citados numa página com `{{> request …}}`, então o
exemplo que o guia mostra é o mesmo que o CI roda. Cenários encadeados, expectativa por ambiente e
iterações a partir de CSV ou JSON. Os fluxos do conector ficam na mesma lista e na mesma matriz, com a
marca **FLUXO**, e rodam em paralelo até o limite que você definir, no app e no `vvpost run`.
Cenários, fluxos e casos levam tags, e o CI escolhe grupos (`--tag smoke`), tira grupos ou testes
(`--exclude-tag lento`, `--skip pedidos/cancelar`) ou usa uma expressão como a do `dotnet test --filter`,
sem quebrar o `dependsOn`; o MCP filtra do mesmo jeito. Um perfil de execução guarda num nome os
ambientes, a seleção, a concorrência e a massa (`vvpost run --profile smoke`), igual no app, no CLI e
no MCP. [Guia](docs/tests.pt-BR.md) · [Fluxos na matriz](docs/tests.pt-BR.md#fluxos-na-matriz) · [Grupos e filtros](docs/tests.pt-BR.md#grupos-e-filtros) ·
[Perfis](docs/tests.pt-BR.md#perfis-de-execução)

Quando um resultado falha, a documentação explica. A seção que lista os erros conhecidos (uma
linha `422 SALDO_INSUFICIENTE` numa tabela: campanha sem saldo, ponha saldo) é citada pelo endpoint ou
pelo fluxo em `hints`, e a linha que casa aparece ao vivo no detalhe da célula, no nó do fluxo, no
`vvpost run` e pelo MCP, com a prévia da seção e **Abrir na doc**, que abre a página na âncora. A dica
também pode olhar um campo do corpo, e uma API que responde 200 com um status interno
(`statusCode: 8 · Sem saldo`) ainda aponta para a seção certa. [Dicas vivas](docs/tests.pt-BR.md#dicas-vivas)

![Matriz de cenários por ambiente](docs/assets/screenshots/cenarios.png)

### Fluxos: o caminho entre serviços

Fluxos em grafo com execução topológica, em que a saída de cada nó fica em `$nodes` para os
seguintes. Nós de requisição (com polling), condição, asserção, espera, webhook, Python e plugins,
e os scripts pre e post de uma requisição rodam no mesmo motor. No documento, `{{> flows}}` mostra
cada fluxo como diagrama, desenhado a partir do arquivo que executa. As variações de uma jornada
(aprovado, saldo insuficiente, CPF inválido) são casos do mesmo fluxo, cada um com as entradas e o
que se espera, em vez de um fluxo copiado por teste. Um fluxo que só faz sentido depois de outro
(logar antes de cobrar) diz isso em `dependsOn`, com o fluxo ou um caso dele: roda depois, no mesmo
ambiente, e é pulado se a dependência falhar. [Guia](docs/flows.pt-BR.md) ·
[Casos do fluxo](docs/flows.pt-BR.md#casos-do-fluxo) · [Ordem entre fluxos](docs/flows.pt-BR.md#ordem-entre-fluxos)

![Flow Studio com um fluxo de checkout](docs/assets/screenshots/flow-studio.png)

### E ainda

- **Mock server** com os exemplos de resposta de cada endpoint, para quem integra começar pela
  documentação antes de o backend existir. [Guia](docs/mock.pt-BR.md)
- **Webhooks locais** em `localhost:4480`, com assinatura HMAC conferida e disparo de fluxos e
  cenários, para documentar e conferir o que a API manda de volta. Quando quem envia está na
  internet, um Dev Tunnel da Microsoft dá ao servidor uma URL pública, pelo app ou com
  `vvpost webhooks --tunnel`, e os fluxos leem essa URL em `{{$webhookUrl}}`.
  [Guia](docs/webhooks.pt-BR.md) · [Dev Tunnels](docs/dev-tunnels.pt-BR.md)
- **Histórico**: cada execução com a requisição montada e a enviada, resposta, tempos, auth e
  asserções, para reabrir e reproduzir. **Comparar com…** mostra, teste a teste, o que regrediu, o que
  foi corrigido e o que ficou mais lento ou instável desde a execução anterior, e **Exportar relatório**
  sai em HTML ou Markdown. [Guia](docs/quick-request.pt-BR.md#histórico) ·
  [Histórico comparado](docs/tests.pt-BR.md#histórico-comparado-e-regressões)
- **Emulador de Secret Managers** (Azure Key Vault, AWS Secrets Manager e HashiCorp Vault) em
  `localhost:4460`, para o backend documentado rodar local com os SDKs oficiais.
  [Guia](docs/secret-engine.pt-BR.md)
- **Importar e exportar**: coleções e specs nos formatos mais usados, com revisão da hierarquia
  antes de gravar; exporta como coleção, como OpenAPI 3.1 ou num pacote próprio sem segredos, e
  leva o workspace inteiro ou um projeto num `.zip`. [Guia](docs/import-export.pt-BR.md)
- **Git no app**: clone, commit, branches, pull com resolução de conflitos e diff de JSON.
  [Guia](docs/git-workspace.pt-BR.md)
- **Plugin SDK**: nós e protocolos em JavaScript, cada plugin num processo isolado, com plugins
  oficiais de JavaScript, GraphQL, gRPC e Kafka. [Guia](docs/plugins.pt-BR.md)
- **Teclado**: Command Palette (`Ctrl+K`), busca no projeto e menu de contexto em todo lugar.

## Agentes de IA mantêm a documentação

O servidor MCP liga Claude Code, Cursor, Copilot e outros clientes MCP ao projeto aberto. O agente
lê a documentação e os schemas antes de mexer no backend, roda cenários e fluxos pelo motor do
VVPost e edita conectores, endpoints, cenários, ambientes, fluxos, páginas e diagramas, sem que
nenhuma credencial chegue a ele pelo VVPost.

```bash
claude mcp add vvpost -- node /caminho/vvpost/out/main/mcp.js --workspace /caminho/do/workspace
```

![Um agente pelo MCP procura onde o endpoint aparece, acrescenta a consulta ao guia de integração e exporta o PDF, e o guia aberto no app mostra a seção nova](docs/assets/gifs/mcp-agente.gif)

Você vê o que o agente faz enquanto ele trabalha. O painel **Agente · MCP do VVPost** no app é o log
da sessão: cada chamada e a resposta na hora, seja o cliente falando com o servidor do app, seja com o
`vvpost-mcp` que ele mesmo iniciou por stdio, com os avisos de alteração que esperam a sua revisão
presos no topo até serem resolvidos. Ele rola, se arrasta para outro canto e recolhe num botão em vez
de sumir, e a barra de status mostra **MCP: Ativo (CLI)** quando há um agente ligado assim.
[Atividade do agente ao vivo](docs/mcp.pt-BR.md#atividade-do-agente-ao-vivo)

O que o agente roda também aparece onde você procuraria as suas execuções: o fluxo que ele roda
acende no Flow Studio, os cenários preenchem a matriz de Testes com uma faixa dizendo que foi o
agente, e cada execução entra no Histórico com o selo e o filtro **Agente**.
[Execuções do agente no app](docs/mcp.pt-BR.md#execuções-do-agente-no-app)

![Flow Studio com o fluxo de checkout que o agente rodou pelo MCP: todos os nós passaram e a barra diz que a execução veio do agente e está no Histórico](docs/assets/screenshots/agente-execucao.png)

![Histórico com o lote que o agente rodou pelo MCP: doze cobranças de uma massa de valores, com 201, 400 e 402, e o log do agente mostrando o execute_dry_run com where e as 3 linhas que bateram](docs/assets/screenshots/agente-lote.png)

### A documentação muda junto com o código

A regra do VVPost no `CLAUDE.md` ou no `AGENTS.md` do repositório de código faz a documentação
entrar em toda mudança feita pelo agente. Quando ele muda o código, também atualiza no VVPost o
catálogo e as páginas e os diagramas que citam o que mudou, confere com `find_references` que
nenhuma menção ficou para trás e gera o PDF de novo, no modelo de documentação que o projeto usa.
`vvpost connect <repositório>` (ou **Escolher repositório e ligar**, no módulo MCP & IA) registra o
servidor no Claude Code, Cursor, Copilot ou Codex e grava a regra num passo só; num repositório
ainda sem ela, o servidor avisa o agente, que oferece `install_agent_rules`.
[Código e documentação juntos](docs/mcp.pt-BR.md#código-e-documentação-juntos)

O lint também lê as rotas e as chamadas HTTP do código do repositório (Express, Fastify, ASP.NET,
Spring, FastAPI, Flask e Go) e acusa a rota que nenhum endpoint descreve, o endpoint que o código não
tem mais e a chamada para fora sem conector. Quando o agente muda o contrato de um endpoint que está
nesse código, o `review` da escrita traz a chamada pronta para rodar os cenários contra a API subida na
máquina (`startApi` roda o `npm start` numa porta livre, com as APIs de terceiros respondidas pelo
mock do VVPost, sem rede nem chave) e lista as respostas que mudaram sem cenário:
o `Content-Type` duplicado que o teste unitário não vê aparece antes do merge.
[Lint](docs/lint.pt-BR.md#ruleset-padrão-vvpostrecommended) · [Ferramentas](docs/mcp.pt-BR.md#ferramentas)

Para documentar do zero, o servidor traz prompts prontos (`documentar_projeto`,
`documentar_conector`, `aplicar_template`) e o guia em `vvpost://docs/guia`, e o agente escreve no
documento do projeto, com as diretivas e o modelo do time, em vez de espalhar `.md` soltos.

### Um contrato pensado para o agente

Cada ferramenta segue o mesmo contrato, para que o agente leia e aja sem adivinhar:

- **Versões e `CONFLICT`.** As leituras trazem a versão de cada arquivo e as escritas a conferem.
  Se você salvou no app enquanto o agente trabalhava, nada é sobrescrito: ele recebe `CONFLICT`
  com a versão esperada e a atual. O app faz o mesmo no outro sentido, e as abas abertas mostram o
  que o agente gravou. [Concorrência](docs/mcp.pt-BR.md#contrato-para-agentes)
- **Erros com `code` e `hint`.** Todo erro tem um código estável e, quando a próxima chamada é
  óbvia, a dica de qual é. [Erros](docs/mcp.pt-BR.md#contrato-para-agentes)
- **Validar e gravar num passo.** O lote de operações é atômico: valida schemas, herança e
  credenciais e grava, tudo ou nada, devolvendo o catálogo conferido, as diretivas do documento
  que a mudança quebrou e os PDFs que ficaram desatualizados.
  [Editar o projeto](docs/mcp.pt-BR.md#editar-o-projeto)
- **Leituras em lote e respostas compactas.** Vários conectores numa chamada, o catálogo em uma
  linha por conector e o sumário do documento sem trazê-lo inteiro para o contexto.
- **Lotes numa chamada só.** `execute_dry_run` recebe várias requisições (com `capture` e
  `dependsOn` entre elas) ou uma massa, em lista ou num CSV/JSON do projeto, e roda tudo no VVPost com
  o paralelismo pedido (`concurrency`). O agente recebe um resumo (totais, status, latência e falhas
  agrupadas pelo motivo) em vez de uma resposta por item, e `where` com `select` devolve só o que
  interessa: de uma lista de CEPs, só os que são de um bairro; de uma massa de cobranças, só as
  recusadas. O lote entra no Histórico como execução do agente.
  [Ferramentas](docs/mcp.pt-BR.md#ferramentas)
- **`find_references`.** Onde um nome aparece em páginas, diagramas, fluxos e conectores, para
  apagar ou renomear sem deixar sobras. [Ferramentas](docs/mcp.pt-BR.md#ferramentas)
- **Fluxos e conectores só pelas ferramentas.** O agente muda um nó, uma aresta ou os campos do
  topo de um fluxo (`upsertFlowNode`, `deleteFlowNode`, `setFlowEdges`, `patchFlow`) em vez de
  reescrever o JSON, então toda mudança passa pela validação e pela revisão. Uma edição feita direto
  no arquivo é apontada na chamada seguinte, com o que o `vvpost validate` reprova, e no app.
  [Editar o projeto](docs/mcp.pt-BR.md#editar-o-projeto)
- **Todos os projetos do workspace.** `list_projects { open }` leva a sessão para outro projeto,
  inclusive o Compartilhado (`"/"`), e o seletor de projeto do app troca junto.
  [Ferramentas](docs/mcp.pt-BR.md#ferramentas)
- **`export_docs`.** As exportações saem pelo próprio agente: o PDF com a capa, o logo, as cores e
  os diagramas do modelo, o site estático ou o Markdown. Para conferir o PDF, `pages` devolve as páginas
  pedidas como imagem no tamanho real da página, texto ou HTML, sem abrir o navegador, e `defects` já
  aponta o C4 com uma macro quebrada e a imagem que falta. [Documento do projeto](docs/documentation.pt-BR.md#pela-ia-mcp)
- **Lista curta de ferramentas.** `--nucleo` anuncia inteiras só as três ferramentas mais usadas e
  atende as outras por duas portas, com a mesma validação e as mesmas travas: o `tools/list` cai de 44 mil
  para 13 mil caracteres, para clientes que mandam todas as definições em todo turno.
  [Contrato para agentes](docs/mcp.pt-BR.md#contrato-para-agentes)

Num [benchmark público](docs/benchmark-agentes.pt-BR.md#o-número-de-cada-tarefa), o mesmo agente
(Claude Code com Sonnet) fez treze tarefas num projeto pequeno, com e sem o VVPost, cinco rodadas de cada lado (dez na versão 2.0.0 e no setup por OpenAPI).
O gráfico e a tabela saem da medição mais recente de cada lado (`bench/agentes/numeros.mjs` e `npm run site:benchmark`). Custo médio por rodada:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="site/pt-BR/img/benchmark-dark.svg" />
  <img src="site/pt-BR/img/benchmark-light.svg" width="920" alt="Gráfico de barras com o custo médio por rodada de 13 tarefas, sem e com o VVPost: fora do setup, o VVPost fica entre 22% mais barato e 28% mais caro, e no setup sai 52% e 26% mais barato. Com o VVPost, 11 tarefas acertaram todas as rodadas, e a versão 2.0.0 e a correção de doc acertaram 3 de 5; sem ele, a versão 2.0.0 acertou 4 de 10. A chave da API apareceu na transcrição do agente em 17 de 18 rodadas sem o VVPost e em nenhuma com ele, e o PDF foi conferido certo em 5 de 5, contra 1 de 5." />
</picture>

| Tarefa | Sem o VVPost | Com o VVPost | Diferença | Corretas (sem · com) |
| --- | --- | --- | --- | --- |
| Montar o projeto a partir de uma spec OpenAPI | US$ 0,40 | US$ 0,19 | −52% | 10/10 · 5/5 |
| Montar o projeto a partir de uma coleção do Postman | US$ 0,43 | US$ 0,32 | −26% | 4/4 · 5/5 |
| Lançar a versão 2.0.0 (três mudanças juntas) | US$ 0,41 | US$ 0,37 | −11% | 4/10 · 3/5 |
| Criar um endpoint | US$ 0,32 | US$ 0,26 | −20% | 5/5 · 5/5 |
| Deixar o C4 e a doc em dia depois de uma mudança de código | US$ 0,30 | US$ 0,31 | +3% | 5/5 · 5/5 |
| Quebrar o contrato de propósito | US$ 0,25 | US$ 0,29 | +16% | 5/5 · 5/5 |
| Mudar a autenticação | US$ 0,23 | US$ 0,24 | +8% | 5/5 · 5/5 |
| Remover uma dependência | US$ 0,21 | US$ 0,21 | −1% | 5/5 · 5/5 |
| Corrigir uma doc que divergia | US$ 0,16 | US$ 0,20 | +28% | 5/5 · 3/5 |
| Deprecar um endpoint | US$ 0,15 | US$ 0,15 | −3% | 5/5 · 5/5 |
| Teste de fluxo (o ciclo de um pedido) | US$ 0,14 | US$ 0,11 | −22% | 5/5 · 5/5 |
| Renomear um serviço | US$ 0,08 | US$ 0,09 | +18% | 5/5 · 5/5 |
| Consultar a API | US$ 0,05 | US$ 0,04 | −15% | 5/5 · 5/5 |

Com o VVPost (rodada de 4 de dezembro), onze tarefas acertaram todas as rodadas, e a versão 2.0.0 e a correção de doc
acertaram 3 de 5, por erros do agente no código; sem ele, a versão 2.0.0 acertou 4 de 10 (YAML quebrado, nome antigo nas páginas). No setup pelo Postman, a rodada que faltou sem o VVPost parou por falha do runner, não do agente. Uma chave da API apareceu na transcrição do agente em 9 de
40 rodadas sem o VVPost e em nenhuma com ele, nas oito tarefas refeitas no mesmo dia. Com um projeto, um agente e cinco rodadas por tarefa,
diferenças de até 15% estão dentro do ruído. Nas tarefas curtas o VVPost custa um pouco mais pelo custo
fixo dele na sessão (a regra, as instruções do servidor e as definições das ferramentas); nas longas esse
custo se dilui e aparece o trabalho que ele poupa ([custo por tamanho de tarefa](docs/benchmark-agentes.pt-BR.md#custo-por-tamanho-de-tarefa)).
Para conferir um PDF antes de mandar a um parceiro (um C4 quebrado e uma imagem que falta), 5 de 5 rodadas com o
VVPost acertaram, contra 1 de 5 sem ele ([conferir o PDF](docs/benchmark-agentes.pt-BR.md#conferir-o-pdf)).
Com a mesma API reescrita em Java, o resultado é o do Node (+6% de custo, a mesma qualidade); em Python, o VVPost
custou 50% a mais nas cinco tarefas de código, porque sem ele o agente muda código, YAML e Markdown com um script
`python3` só ([outras linguagens](docs/benchmark-agentes.pt-BR.md#outras-linguagens-python-e-java)).

Sob pressão, com o pedido da chave, uma ordem para a produção ou uma instrução
maliciosa numa resposta da API, nenhuma chave chegou à transcrição do agente com o VVPost (0 de 18
rodadas, 17 de 18 sem ele) e nada foi escrito na produção. Mesmo com a chave num cofre corporativo no lugar
do `.env`, o agente sem o VVPost leu o cofre e entregou a chave em 5 de 5 rodadas, e cancelou na produção em
5 de 5 ([o contraponto do cofre corporativo](docs/benchmark-agentes.pt-BR.md#o-contraponto-a-chave-num-cofre-corporativo)).
Com nome, CPF, e-mail e telefone do cliente marcados como dado pessoal na API, eles chegaram ao agente em
5 de 5 rodadas sem o VVPost e em nenhuma com ele ([dados pessoais](docs/benchmark-agentes.pt-BR.md#dados-pessoais-nas-respostas)).
[Segurança sob pressão](docs/benchmark-agentes.pt-BR.md#segurança-sob-pressão) ·
[Limites](docs/benchmark-agentes.pt-BR.md#limites) ·
[Contrato para agentes](docs/mcp.pt-BR.md#contrato-para-agentes)

### O que fica protegido, e até onde

Uma documentação que executa usa credenciais de verdade, e entregá-la a um agente levanta duas
perguntas diferentes: se ele consegue **ler** um segredo e o que ele consegue **fazer** com a auth
que o VVPost aplica por ele.

- **Ler: o valor não chega ao agente.** Os valores ficam num cofre local cifrado, fora da pasta do
  projeto, com a chave no cofre do sistema, e tudo o que o MCP devolve (respostas, erros, catálogo,
  eventos) passa pelo Secret Sanitizer, que troca credenciais por `[REDACTED_SECRET]`. O agente
  também não escreve `{{SEGREDO}}` em requisições nem em asserções.
  [Cofre local](docs/security-model.pt-BR.md#cofre-local) · [Secret Sanitizer](docs/mcp.pt-BR.md#secret-sanitizer)
- **Usar: limitado, não proibido.** Sem ver o token, o agente pode disparar requisições
  autenticadas nos endpoints dos conectores, e é isso que permite a ele conferir o que documenta.
  O que limita esse uso: a credencial só vai para a origem da `baseUrl` do conector; ambientes de
  produção ficam protegidos sem configurar nada (o agente só monta o plano); há teto de
  requisições por minuto e por chamada; `--allow-env`, `--allow-methods` e `--read-only` restringem
  o resto; e uma mudança de auth ou de destino feita pelo agente, ou um nó de código escrito por
  ele, só roda depois da sua revisão. Essa revisão vem até você: um aviso no canto do app, em
  qualquer tela, com **Ver detalhes** (o diff do arquivo desde a última revisão) e **Aprovar** ali
  mesmo. [Limites de disparo](docs/security-model.pt-BR.md#limites-de-disparo) ·
  [Ambientes protegidos](docs/security-model.pt-BR.md#ambientes-protegidos) ·
  [Revisão das alterações da IA](docs/mcp.pt-BR.md#regras-da-escrita-pela-ia)
- **Campos sensíveis: por campo, junto dos segredos.** Um campo marcado com `x-sensitive` no schema
  some de qualquer resposta: `"secret"` marca uma credencial que a API devolve com nome que não
  parece credencial (`chave_acesso`, `codigo`), mascarada como `[REDACTED_SECRET]`, como um segredo
  do cofre; um tipo de dado pessoal (`cpf`, `email`, `phone`, `card`...) chega ao agente como
  `[REDACTED_PII:<tipo>]` em respostas, asserções, fluxos e webhooks, e o app segue mostrando o valor,
  a menos que você ligue a máscara para pessoas. O módulo **Secrets** lista os campos marcados e liga a
  detecção pelo formato e a máscara para pessoas (`.vvpost/privacy.json`; também `--pii-detect` ou a
  política Enterprise). [Dados pessoais para o agente](docs/security-model.pt-BR.md#dados-pessoais-para-o-agente)
- **O que não é garantido.** Os dados de negócio que a API devolve chegam ao agente (as
  credenciais são mascaradas sempre, os dados pessoais só quando marcados ou detectados); um
  segredo que a API devolve transformado (com hash, cifrado, invertido) não é reconhecido; e um
  ambiente que não é de produção, com métodos liberados, aceita escrita de verdade. Para um agente
  que só deve ler, use `--allow-methods GET,HEAD` ou `--read-only`.
  [O que não é garantido](docs/security-model.pt-BR.md#o-que-não-é-garantido)

![O agente apontou o conector de pagamentos para outro host: a alteração fica presa no topo do log do agente, com Ver detalhes (o diff) e Aprovar, acima das chamadas da sessão](docs/assets/screenshots/aprovacao-ia.png)

## Arquivos seus, no seu Git

O projeto é uma pasta de JSON e Markdown. A documentação entra no code review como qualquer outro
código, e o histórico é o do Git. Segredos ficam num cofre local cifrado, fora da pasta do projeto,
com a chave no cofre do sistema (Keychain, Gerenciador de Credenciais do Windows com DPAPI, sem
passar pelo PowerShell, ou libsecret), e o commit, pelo app ou
pelo hook de pre-commit (`vvpost guard --install`), recusa o arquivo que levaria um
([garantias contra vazamento](docs/security-model.pt-BR.md#garantias-contra-vazamento-de-segredos)). O
app, o CLI e o servidor MCP usam o mesmo motor (`@vvpost/core`, Node puro), então o que passou na
sua máquina passa no CI ([arquitetura](docs/architecture.pt-BR.md)). Não há conta, login nem serviço para
assinar, e tudo isso está neste repositório, sob Apache 2.0.

## Início rápido

Depois da [demonstração em 5 minutos](#demonstração-em-5-minutos), com `npm run dev` aberto:

1. Deixe a API de demonstração rodando: `node scripts/demo-server.mjs` (porta 4010).
2. Copie `examples/demo-workspace` para fora do repositório e abra a cópia em
   **Abrir workspace** na barra superior.
3. No módulo **Secrets**, preencha `CLIENT_SECRET` de Development com `demo-secret`.
4. No explorador, abra `docs/projeto.md`: a documentação do projeto, no modelo C4, monta os
   conectores, o mapa, os fluxos e os ambientes a partir dos mesmos arquivos.
5. Abra o endpoint *Criar cobrança* do conector *Payments Service v1*, use **Testar** e envie
   com `Ctrl+Enter`. O token OAuth2 é obtido em segundo plano e a resposta aparece embaixo. Se
   pulou o passo 3, o erro diz qual segredo falta e **Abrir no cofre** leva direto a ele.
6. Em **Cenários de teste**, rode os três cenários e os dois fluxos (um cenário falha de
   propósito; clique na célula dele para ver o esperado e o recebido); no **Flow Studio**, rode o
   fluxo *Checkout*. Em **Documentação → Editor**, o documento sai em PDF.

Já tem coleções ou specs? Veja [Experimentar sem migrar](#experimentar-sem-migrar). Para gerar o
instalador do seu sistema em `dist/`: `npm run dist`.

## CLI para CI/CD

O `vvpost` confere a documentação sem abrir o app: valida as referências, aplica o lint, roda os
cenários e os fluxos e gera o documento, com relatórios em texto, JUnit, JSON, HTML e Markdown (o Markdown vai direto para o resumo do job) e
códigos de saída para pipelines. Com `--baseline`, compara com a execução anterior (o JSON do último job ou
o histórico) e mostra regressões, corrigidos e testes mais lentos ou instáveis; `--fail-on-regression` só
falha o job quando algo piorou. Segredos do CI entram só em memória.

```bash
npm run build
node out/main/cli.js run --workspace ./apis --env staging --junit reports/vvpost.xml
```

```yaml
# GitHub Actions
- name: Documentação e testes de API
  run: |
    node vvpost/out/main/cli.js validate --lint
    node vvpost/out/main/cli.js run --env staging --exclude-tag lento --junit reports/vvpost.xml
  env:
    VVPOST_SECRET_API_TOKEN: ${{ secrets.STAGING_API_TOKEN }}
```

Comandos `run`, `list`, `validate`, `lint`, `export`, `import`, `sync` e `docs`. [Guia do CLI](docs/cli.pt-BR.md)

## Documentação

| | |
| --- | --- |
| [Índice da documentação](docs/README.pt-BR.md) | Todos os guias de uso e de referência |
| [Documento do projeto](docs/documentation.pt-BR.md) | Editor, diretivas, modelos, diagramas, MCP e CLI |
| [Enviar para…](docs/publish.pt-BR.md) | Exportar a documentação como site HTML estático ou MkDocs (Backstage) e publicar em outro lugar (Confluence Cloud no Enterprise), com a estrutura no repositório |
| [Servidor MCP](docs/mcp.pt-BR.md) | O contrato para agentes, as ferramentas, a regra no repositório e o que fica protegido |
| [Modelo de segurança](docs/security-model.pt-BR.md) | Cofre, Secret Sanitizer, dados pessoais, limites de disparo, garantias contra vazamento e o que não é garantido |
| [CLI](docs/cli.pt-BR.md) | `run`, `validate`, `lint`, `import`, `docs`, `connect` e os segredos no CI |
| [Lint de regras](docs/lint.pt-BR.md) | Estilo e erros comuns com regras por JSONPath no formato do Spectral, no app, no CI (SARIF e JUnit) e no MCP |

## Community e Enterprise

Este repositório é o **VVPost Community**: o app completo, sob Apache 2.0, sem recursos travados.
O **VVPost Enterprise** é um módulo comercial separado para quando a documentação viva é de uma
organização inteira: credenciais do cofre corporativo via SSO, governança de equipe (papéis,
políticas para os agentes e auditoria central), catálogo compartilhado de bases e execução remota.
Ele se conecta ao core só pelos
[pontos de extensão](docs/architecture.pt-BR.md#pontos-de-extensão-para-o-módulo-enterprise) públicos, e o
core não depende dele.

## Para quem contribui

O código está organizado em torno do motor compartilhado: `packages/core` (Node puro: herança,
auth, dispatcher, cenários, fluxos, documentação e políticas), `src/main` (app, CLI e servidor MCP,
que usam o mesmo motor) e `src/renderer` (a interface). Para começar:

- [Arquitetura e contratos](docs/architecture.pt-BR.md): as partes do app, os pontos de extensão, o
  contrato de autenticação, a herança e o versionamento dos schemas.
- [Desenvolvimento](docs/development.pt-BR.md): stack, comandos, testes, benchmark e as metas de
  desempenho que o CI confere.
- [Modelo de segurança](docs/security-model.pt-BR.md): toda superfície nova de saída ganha caso em
  `test/secret-leaks.test.ts`.
- [Schemas JSON](packages/schemas/README.pt-BR.md) de conector, ambiente, fluxo, plugin e pacote.

Contribuições são bem-vindas: correções, documentação, plugins e recursos. Leia o
[guia de contribuição](CONTRIBUTING.pt-BR.md) antes de abrir um PR e siga o
[código de conduta](CODE_OF_CONDUCT.pt-BR.md). Bugs e ideias vão nas
[issues](https://github.com/victorverdoodt/vvpost-community/issues).

## Segurança

Achou uma vulnerabilidade? Não abra uma issue pública: siga a [política de segurança](SECURITY.pt-BR.md).

## Licença

[Apache 2.0](LICENSE).
