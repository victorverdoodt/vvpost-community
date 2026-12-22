<!-- vvpost:translation-of 511b3404ab4f -->
[English](documentation.md) · **Português**

# Documento do projeto (editor de documentação)

O VVPost monta a documentação do projeto inteiro num documento só, no padrão visual que o time
define: logo, capa, sumário, cabeçalho, rodapé, cores, fontes e página. O texto é Markdown, e
trechos do projeto (endpoints, conectores, mapa, fluxos, ambientes) e de outros Markdown entram
por diretivas, sempre atualizados. O documento sai no app (visualização e PDF), no CLI
(`vvpost docs`) e no MCP (`generate_docs`).

O documento é gerado, sem IA: o VVPost não escreve páginas nem inventa conteúdo. O texto é o que
você, uma importação ou o seu agente de IA escreveu; o VVPost gera o resto a partir do projeto
(referência, diagramas, mapa, fluxos), aplica o modelo e confere que toda referência ainda existe.

![Documento do projeto no modelo C4, aberto como .md na prévia, no texto puro e lado a lado](assets/gifs/previa-raw.gif)

## Arquivos

| Arquivo | O que guarda |
| --- | --- |
| `vvpost.docs.json` | O modelo: `title`, `subtitle`, `organization`, `version`, `logo` (imagem do workspace), `cover`, `toc`, `numberHeadings`, `theme` (cores e fontes, ou `theme.tokens` para lê-las dos [tokens da marca](brand.pt-BR.md#na-documentação-e-no-pdf)), `page` (tamanho, orientação, margens), `header` e `footer` (esquerda, centro, direita e logo), `design` (folha de estilo, fontes, capa e moldura: [design próprio](#design-próprio-e-página-paginada)), `methodology` (o nome do último modelo aplicado, só para mostrar). Schema `docs` em [packages/schemas](../packages/schemas/README.pt-BR.md). |
| `docs/projeto.md` | O documento-fonte (ou o arquivo em `source` do modelo). |
| `docs/**.md` | Páginas de nível de projeto (visão geral, arquitetura, guias, decisões) que o documento inclui. |
| `*.doc-template.vvpost.json` | Modelos de documentação do projeto. |

Cabeçalho e rodapé aceitam `{{title}}`, `{{subtitle}}`, `{{organization}}`, `{{version}}`,
`{{date}}`, `{{project}}`, `{{page}}` e `{{pages}}`.

## Diretivas

Uma linha sozinha, fora de bloco de código, vira um trecho:

| Diretiva | Trecho |
| --- | --- |
| `{{> summary}}` | Resumo do projeto (conectores, endpoints, fluxos, ambientes). |
| `{{> map}}` | Mapa do projeto em Mermaid. Com mais de 12 endpoints, o mapa mostra a contagem por conector e os endpoints vão num diagrama por conector, de até 10. |
| `{{> c4}}` | Diagrama C4 de contexto gerado do catálogo: o projeto, os conectores (dentro da fronteira do conector-base) e os fluxos que chamam cada um, e o banco e as filas do código ([fatos do backend](#fatos-do-backend)). |
| `{{> c4 containers}}` | O diagrama C4 de contêineres montado do código ([níveis do C4 pelo código](#níveis-do-c4-pelo-código)): os serviços do compose e os Dockerfiles, os bancos e as filas, a API do catálogo que cada um expõe e as APIs que cada um chama. |
| `{{> c4 components <pasta>}}` | O diagrama C4 de componentes de uma pasta do código: cada área (a mesma do `{{> codemap}}`) com as rotas, as tabelas e as tarefas em segundo plano, quem usa quem, e o banco e as APIs que cada área usa. |
| `{{> environments}}`, `{{> variables}}` | Ambientes e variáveis por ambiente (segredos só pelo nome). |
| `{{> flows}}` | Os fluxos com os diagramas. |
| `{{> reference}}` | A referência gerada inteira (todos os conectores). |
| `{{> issues}}` | Avisos do workspace (arquivos ignorados, herança quebrada). |
| `{{> deprecations}}` | Os endpoints obsoletos (`deprecated`), com o dia em que cada um sai do ar (`sunset`, `AAAA-MM-DD`) e para onde migrar (`successor`: `<conector>/<endpoint>` ou uma URL). O bloco do `{{> endpoint}}` mostra o mesmo. |
| `{{> changes <versão>}}` | As mudanças de contrato desde uma versão do Git (tag ou commit), tiradas do catálogo nos dois momentos: primeiro as quebras (endpoint que saiu, método ou caminho que mudou, campo obrigatório novo no corpo, campo que sumiu da resposta ou mudou de tipo, `Content-Type` de uma resposta, auth que passou a ser exigida, URL base que mudou), depois o resto (endpoint novo, obsoleto, campo novo na resposta). A nota de versão não esquece uma quebra. |
| `{{> connector <id>}}` | Um conector com os endpoints. |
| `{{> endpoint <conector>/<endpoint>}}` | Um endpoint. |
| `{{> request <conector>/<endpoint>/<cenário>}}` | Uma request (cenário). |
| `{{> schema <banco>[/<tabela>]}}` | O schema de um banco guardado em `databases/<banco>.schema.json`: o diagrama ER (Mermaid) do banco inteiro ou de um esquema, ou uma tabela com as colunas e as tabelas ligadas a ela (veja [Bancos de dados](databases.pt-BR.md#o-schema)). |
| `{{> query <banco>/<consulta>}}` | Uma consulta salva de um banco: o SQL como está no arquivo, os parâmetros com o valor salvo, as variáveis `{{VAR}}` e se lê ou escreve. Na tela da documentação, o **Testar** ao lado abre a consulta no editor (veja [Bancos de dados](databases.pt-BR.md)). |
| `{{> include <arquivo.md>#<seção>}}` | Outro Markdown do workspace, inteiro ou uma seção (pelo título ou `{#id}`). Inclusões aninham até 8 níveis; ciclos viram erro. |
| `{{> cell <arquivo.md>#<seção> <chave> [coluna]}}` | O texto de uma linha de tabela pela chave, no meio da linha e dentro de outra tabela (veja [Referência a uma célula](#referência-a-uma-célula)). |
| `{{> value <arquivo.json>#<caminho> [formato]}}` | Um valor de um arquivo JSON do repositório (relativo à raiz dele), no meio da linha, numa tabela ou num título: a meta do `perf-budgets.json`, a versão do Node do `engines`. O caminho usa pontos (`installerMB.exeMax`; uma chave com ponto ou barra vai entre colchetes: `devDependencies["@vvpost/core"]`); o formato é `raw` (padrão), `major` (`^44.9.0` → 44), `version` (`>=22.19` → 22.19), `number` ou `pt` (o número formatado em inglês ou em português). Arquivo ou chave que não existe é erro com a linha. |
| `{{> table <arquivo.json>#<caminho>}}` | Uma tabela de um arquivo JSON do repositório, na linha dela: uma lista de listas (a primeira é o cabeçalho) ou uma lista de objetos (as chaves são o cabeçalho). Cada célula entra como texto, com a `\|` escapada. Para a tabela que um script calcula, como os números do benchmark dos agentes (`bench/agentes/numeros.tabela.json`). |
| `{{> diagram <arquivo.mmd>}}` | Um diagrama Mermaid guardado em arquivo próprio (`docs/diagramas/*.mmd`), editável no editor de diagramas. |
| `{{> widget <docs/widgets/arquivo.html> [chave=valor ...] [data=<arquivo.json>#<caminho>]}}` | Um [bloco vivo](#blocos-vivos): HTML e JavaScript de uma extensão em `docs/widgets/`, rodando isolado na página, com os parâmetros e um JSON do repositório. |
| `{{> codemap <pasta>}}` | O mapa do código: uma linha por área (cada pasta dentro de `<pasta>`, relativa à raiz do repositório) com os arquivos de código dela, no formato ``- Área: `A.cs`, `B.cs` ``. Nunca fica velho; a cópia escrita à mão (no `AGENTS.md`, por exemplo) leva `<!-- vvpost:codemap <pasta> -->` logo acima das linhas, e o lint `doc-code-map` confere. |
| `{{> facts <tipo> [prefixo]}}` | Os [fatos do backend](#fatos-do-backend) de um tipo, lidos do código: tabelas, migrations, chaves de configuração, filas, jobs, permissões, bancos, dependências, códigos de erro ou um tipo que o projeto declarou, com o detalhe e o arquivo. O prefixo filtra pelo começo do nome (`{{> facts config Funcionalidades}}`). |
| `{{> events [channels\|messages\|events\|webhooks]}}` | A [mensageria](#mensageria-e-asyncapi) lida do código e da IaC: cada canal com quem publica, quem consome, as mensagens e o recurso que o cria; os campos de cada mensagem, os eventos de domínio e os webhooks emitidos. |
| `{{> security [summary]}}` | Revisão de segurança |
| `{{> access [prefixo]}}` | O [acesso por rota](#acesso-por-rota): os esquemas de autenticação e uma linha por rota com o que ela exige, com uma coluna por papel. O prefixo filtra pelo começo do caminho. |
| `{{> integrations [prefixo]}}` | As [integrações externas](#integrações-externas) lidas do código: cada cliente HTTP tipado e SDK com a tecnologia, a base (chave de configuração ou host) e o conector do catálogo que descreve a API. |
| `{{> jobs [prefixo]}}` | Os [jobs e quando rodam](#agendamento): o intervalo ou o cron do código e o da IaC que dispara cada um, legível e com o fuso. |
| `{{> flags [prefixo]}}` | As [feature flags](#feature-flags) que o código lê, com o valor (ligada, desligada, condicional) em cada ambiente. |
| `{{> limits [rate-limit\|cache]}}` | As [políticas de limite e os caches](#cache-e-limites), com as requisições e a janela, o tempo de vida e as rotas que pedem cada um. |
| `{{> observability [metrics\|spans\|logs\|alerts\|dashboards\|slos]}}` | A [observabilidade](#observabilidade) lida do código e da configuração: métricas, spans, eventos de log estruturado, alertas do Prometheus, dashboards do Grafana e SLOs. |
| `{{> errors [prefixo]}}` / `{{> states [prefixo]}}` | Os [códigos de erro e estados do domínio](#erros-e-estados-do-domínio), com as respostas do catálogo que os mostram. |
| `{{> req <id>}}` | Um [requisito](#requisitos): o título, o enunciado e os cenários e fluxos que o provam, ou o aviso de que nada o prova ainda. |
| `{{> pages type=<tipo> [chave=valor ...]}}` | Tabela das páginas cujo [cabeçalho](#cabeçalho-e-herança-de-páginas) casa com os filtros, como os ADRs aceitos ou os requisitos que nenhum teste prova ([listar páginas](#listar-páginas-pelo-cabeçalho)). |
| `{{> tokens <grupo>}}` | Os tokens da [marca](brand.pt-BR.md) (todos, ou só um grupo como `color`), com o valor em cada modo e a descrição. |
| `{{> contrast}}` | Os pares de contraste da [marca](brand.pt-BR.md) em cada modo, com a razão WCAG e se passam. |

Os títulos do trecho entram um nível abaixo do título em que a diretiva está. Uma diretiva com
erro aparece no documento como aviso com arquivo e linha, e o editor lista os diagnósticos.

### Esconder partes de um trecho

Os trechos do catálogo (`summary`, `map`, `c4`, `environments`, `variables`, `flows`, `reference`,
`issues`, `connector`, `endpoint` e `request`) aceitam `hide=` no fim para deixar partes de fora,
várias separadas por vírgula. Serve para quando o trecho traz algo que não cabe neste documento, como
a descrição de um fluxo escrita para o time de negócio num guia técnico:

```markdown
{{> flows hide=description}}
{{> endpoint billing/cobrar hide=description,scenarios}}
```

| Parte | O que esconde |
| --- | --- |
| `description` | Descrições do conector, do endpoint, dos cenários, dos fluxos e das variáveis. |
| `docs` | A documentação escrita no Markdown do conector (visão geral e seções `{#endpointId}`). |
| `diagrams` | Diagramas gerados (herança, auth, sequência, mapa, C4, fluxos). |
| `endpoints` | Os endpoints dentro de um conector (a tabela e as seções deles). |
| `scenarios` | As requests (cenários de teste) do endpoint. |
| `flows` | Os fluxos que usam o endpoint. |

Vale na prévia e em todas as exportações (PDF, `.md`, site), que saem do mesmo documento montado.
Sem `hide=`, o trecho sai inteiro, como antes. Parte desconhecida, ou `hide=` numa diretiva que não
é trecho do catálogo (`include`, `diagram`...), vira erro na linha. O autocomplete do editor oferece
`hide=` depois do argumento e as partes depois do `=`.

### Referência a uma célula

Para citar, numa tabela de cenários, o texto de uma mensagem que mora noutra tabela (a de erros,
a mesma que as [dicas](tests.pt-BR.md) usam), sem copiar o texto:

```markdown
| Cenário | Id | Retorno |
| --- | --- | --- |
| Valor acima do teto | 1042 | {{> cell docs/mensagens.md#erros 1042}} |
```

A linha é a que tem uma célula igual à chave, ou começando por ela e um separador
(`1042 - Saldo insuficiente`); o texto é o da coluna logo depois da chave, ou o da coluna pedida
pelo cabeçalho no fim (`{{> cell docs/mensagens.md#erros 1042 Quando}}`). Chave com espaço vai
entre aspas. `#seção` sozinho busca na própria página. Diferente das outras diretivas, o `cell`
vale no meio da linha; dentro de código inline fica como está. A prévia, o PDF e o site mostram o
texto de agora: mudou a tabela de origem, a prévia remonta sozinha. Chave, coluna ou seção que
não existe vira erro com a linha e um aviso dentro da própria célula. No editor, a dica do mouse
mostra o texto e o `Ctrl+clique` abre a tabela de origem.

### Fatos do backend

O VVPost lê do código, sem rodar nada, os objetos que a documentação de um backend costuma citar, cada um com um
nome estável:

| Tipo | O que é | De onde vem |
| --- | --- | --- |
| `table` | Tabela | EF Core (`ToTable`, `[Table]` e o snapshot das migrations), JPA, TypeORM, SQLAlchemy, Django, Sequelize, Prisma, Rails (`create_table`, `self.table_name`, o `structure.sql` inteiro) e `CREATE TABLE`; e as do banco de verdade, pelo schema guardado em `databases/` ([Bancos de dados](databases.pt-BR.md#o-schema)) |
| `view` | Visão do banco | O schema guardado em `databases/` (fora do esquema `public`, com o esquema: `relatorios.vendas`) |
| `column` | Coluna do banco, `<tabela>.<coluna>`, com o tipo | O schema guardado em `databases/` |
| `migration` | Migration, com as tabelas que ela cria | Arquivos das pastas de migrations (EF Core, Alembic, Knex, Rails, Flyway) |
| `config` | Chave de configuração (só o nome, nunca o valor) | `cfg["Smtp:Host"]`, `GetValue`, `GetSection`, `process.env` e `env.X`, `ENV['X']` e `ENV.fetch` do Ruby, `os.getenv`, `@Value`, `appsettings*.json`, `application.properties`, `.env.example` |
| `queue` | Fila ou tópico, com quem consome | Consumidor .NET com o nome da fila ou com o tipo (`IConsumer<PedidoCriado>`), RabbitMQ, Kafka, BullMQ, MassTransit, Azure Service Bus, DotNetCore.CAP (`[CapSubscribe]`) e o worker que lê o outbox em tabela e despacha (a leitura `Where`/`find`/`SELECT` com uma publicação no mesmo arquivo) |
| `publish` | Fila, tópico ou exchange em que o código publica, com a tecnologia e o tipo da mensagem | A constante do consumidor (`db.Enfileirar(TrabalhoEmail.Nome, new Email(...))`), MassTransit e NServiceBus (`Publish<T>`), RabbitMQ (`BasicPublish`, `sendToQueue`, `basic_publish`), Kafka (Confluent, kafkajs, `KafkaTemplate`, `ProducerRecord`), SQS e SNS (pelo `QueueUrl`/`TopicArn`: a URL, a variável de ambiente ou a chave de configuração), EventBridge (o `DetailType`), Azure Service Bus, Pub/Sub, Celery, `StreamBridge` e o `publish` do Redis e do NATS; DotNetCore.CAP (`ICapPublisher`); e o outbox em tabela (transactional outbox): a gravação do evento na tabela (`db.OutboxMessages.Add`, `Set<OutboxMessage>().Add`, `outboxRepository.save`, `prisma.outbox.create`, `OutboxMessage.objects.create`, `INSERT INTO outbox...`) publica no outbox, com o tipo do evento (`nameof(X)`, `typeof(X).Name`, `Type = "x.y"`, `new X(...)`, a coluna `type` do `INSERT`) como mensagem; o canal junta a gravação e o worker mesmo com os nomes diferentes (`OutboxMessages`, `OutboxMessage`, `outboxRepository`) |
| `message` | Tipo de mensagem: o que é publicado, consumido ou levantado como evento de domínio | O `new` da publicação, o `IConsumer<T>`, o `INotificationHandler<T>` do MediatR, `AddDomainEvent(new X())`, `publishEvent` e `@EventListener` do Spring |
| `webhook` | Webhook que o sistema dispara, pelo nome do evento | `EnviarWebhook("pedido.criado", ...)`, `webhooks.dispatch('pedido.pago', x)`, `new XWebhook("evento")` |
| `job` | Job em segundo plano ou agendado | `BackgroundService`, Quartz, Hangfire, `@Scheduled`, Agenda, Bree (`{ name, cron }`), APScheduler, Celery, Sidekiq, ActiveJob |
| `permission` | Permissão ou política de acesso, com o rótulo | Constantes de uma classe de permissões, `AddPolicy`, permissões do Django |
| `role` | Papel, com a política que o pede | `[Authorize(Roles = "A,B")]`, `RequireRole`, `IsInRole`, `hasRole`/`hasAnyRole`, `@Secured`, `@RolesAllowed`, `@Roles` do NestJS, `require_role` |
| `auth` | Esquema de autenticação da API, com o emissor e a validade quando o código diz | ASP.NET Identity e o token de portador dele, `AddJwtBearer` (o `Authority` literal ou a chave de configuração), OIDC, cookie, Entra ID, Keycloak, `FallbackPolicy`; Spring (`oauth2ResourceServer`, `httpBasic`, `anyRequest().authenticated()`); Passport, `JwtModule`, `@fastify/jwt`, `jsonwebtoken`, NextAuth; `OAuth2PasswordBearer` e o DRF; Devise |
| `database` | Banco de dados | O driver ou o provedor (`UseNpgsql`, `provider = "postgresql"`, `pg`, `psycopg`) |
| `dependency` | Pacote | `package.json`, `.csproj`, `requirements.txt`, `pom.xml`, `go.mod`, Gradle, `pyproject.toml` |
| `infra` | Recurso de infraestrutura, com o tipo | Terraform (`resource "aws_sqs_queue" "pedidos"` vira `aws_sqs_queue.pedidos`), CloudFormation, SAM e `serverless.template` (o id lógico, `PedidosTable`), em YAML ou JSON |
| `error` | Código de erro que a API devolve | O código passado a uma classe de erro (`new ErroApi(409, 'HORARIO_OCUPADO')`, `raise ApiError("X")`), o campo de código de um objeto de erro (`{ codigo: 'ERRO_INTERNO' }`) e o `type` de um `ProblemDetails` do ASP.NET |
| `integration` | Integração externa: um cliente HTTP tipado ou um SDK, com a tecnologia e a base | Classe do .NET que recebe `HttpClient` (registrada pelo `AddHttpClient<I, T>()`), `AddHttpClient("nome", ...)` e `AddRefitClient<T>()` com `BaseAddress`, `@FeignClient`, `axios.create({ baseURL })`, `httpx.Client(base_url=...)`; SDKs de S3, SMTP, SES, SendGrid, push (FCM, Expo, APNs, Web Push), Twilio, Stripe, Mercado Pago e IA (Anthropic, OpenAI, Gemini, Bedrock) |
| `schedule` | Quando um job roda: a expressão, o fuso e o alvo | IaC: EventBridge Scheduler e regras, evento `Schedule` do SAM, Cloud Scheduler, `CronJob` do Kubernetes; código: `PeriodicTimer` e `Timer` num `BackgroundService`, `[TimerTrigger]`, Hangfire, `WithCronSchedule` do Quartz, node-cron, Celery beat |

No texto, cite o fato em código inline com o tipo na frente: `` `table:pacientes` ``, `` `config:Smtp:Host` ``,
`` `permission:equipe.gerir` ``. O documento mostra só o nome (`pacientes`), e a citação passa a ser conferida: quando o
objeto some do código (a tabela saiu do modelo, a chave mudou de nome), a montagem e o `vvpost validate` dão erro na
linha, com o nome parecido que existe. O lint `doc-fact-copied` aponta o nome de um fato escrito à mão sem o tipo
(`` `equipe.gerir` ``) e traz a citação no hint. O `{{> c4}}` desenha o banco (com o número de tabelas) e as filas do
código ao lado dos conectores.

Num repositório git, os arquivos vêm do `git ls-files` (o que o `.gitignore` tira fica de fora), até 40 mil arquivos de
código; o GitLab, com 33 mil, dá 4,9 mil fatos em cerca de 8 s na primeira leitura e menos de 2 s nas seguintes.

#### Padrões do projeto e exclusões

Todo time tem padrões caseiros que nenhuma fonte embutida conhece (o RBAC por seção `.ExigePaciente(Secao.Tarefas)`, as
funcionalidades ligadas por `Funcionalidades:X`). Declare-os em `facts` no `vvpost.docs.json`, sem plugin: cada padrão
vira um fato citável como os embutidos, com o tipo que você escolher. E tire o que uma fonte embutida leu e não é do
projeto (uma interface `IJob` própria que não é do Quartz):

```json
{
  "facts": {
    "patterns": [
      { "kind": "secao", "regex": "\\.ExigePaciente\\(Secao\\.(\\w+)", "detail": "seção do paciente", "files": "src/**/*.cs" },
      { "kind": "flag", "regex": "\"Funcionalidades:(?<nome>\\w+)\"", "name": "nome" }
    ],
    "exclude": [{ "kind": "job", "name": "Lembrete.*", "files": "src/Agenda/**" }]
  }
}
```

No padrão, `regex` é uma expressão do JavaScript procurada no texto de cada arquivo; `name` é o grupo com o nome
(número ou nome do grupo; padrão: o primeiro grupo); `detail` é um texto fixo, com `$1` ou `$<nome>`; `files` é o glob
dos arquivos, relativo à raiz do repositório (padrão: os arquivos de código); `flags` acrescenta `i`, `m`, `s` ou `u`.
Na exclusão, `name` é uma expressão que casa com o nome inteiro, e `kind` e `files` restringem. Os padrões e as
exclusões valem para a citação (`` `secao:Tarefas` ``), o `{{> facts secao}}`, o lint, a busca, o `vvpost sync` pelo
diff e a cobertura. Uma expressão inválida vira aviso no `vvpost docs coverage` e o resto vale.

#### Cobertura do backend

`vvpost docs coverage` diz, por tipo de fato, quanto do backend a documentação cita (o inverso de medir quanto da
documentação é citada):

```text
tipo        fatos         citados  mencionados  ausentes
config        112     40 (35,7%)           31        41
route          95     95 (100,0%)           0         0
secao          10      6 (60,0%)            0         4
```

- **citado**: conferido pelo validate. A citação `<tipo>:<nome>`, o `affects:` do cabeçalho,
  o `{{> facts <tipo> [prefixo]}}`, o `{{> events}}` (filas, publicações, mensagens e webhooks), o `{{> access}}` (esquemas de autenticação,
  papéis e as permissões e políticas que as rotas exigem), o `{{> schema <banco>[/tabela]}}` (tabelas, visões e colunas), o `{{> c4 containers}}` (os bancos), o
  endpoint do catálogo com a rota (rotas e chamadas) e o exemplo de resposta do catálogo com o código (códigos de erro);
- **mencionado**: o nome aparece numa página ou no catálogo sem citação, e ninguém confere se continua certo;
- **ausente**: nenhuma página e nenhum objeto do catálogo fala dele.

Lista os primeiros não citados de cada tipo (`--limit <n>`, `--kind <tipo>`), sai com 1 abaixo de `--min <0 a 100>` (a
fração citada do total) e responde em JSON com `--json -`. Pelo MCP, `get_docs_project { coverage: true }`. As
dependências só de desenvolvimento ficam de fora.
No front que chama a API de outro repositório (o cliente do openapi-fetch, `api.GET('/x')`, conta como chamada), a
chamada que casa com o catálogo de um [projeto de referência](git-workspace.pt-BR.md) está citada.

#### Mensageria e AsyncAPI

O `{{> events}}` liga os dois lados de cada canal: a fila ou o tópico com quem publica (`publish`), quem consome
(`queue`), as mensagens que passam por ele e o recurso da IaC que o cria (a fila do Terraform ou do CloudFormation pelo
nome na nuvem: `name = "pedidos-queue"` casa com o canal `pedidos`). Quem publica pela constante do consumidor
(`Enfileirar(TrabalhoEmail.Nome, ...)`) cai na fila dele. Depois vêm os campos de cada mensagem, lidos da declaração do
tipo no repositório (record, classe, interface, dataclass), os eventos de domínio com quem os trata e os webhooks
emitidos. `{{> events channels}}`, `messages`, `events` ou `webhooks` mostram uma parte só. Cite um canal ou uma
mensagem no texto com `` `publish:pedidos` ``, `` `message:PedidoCriado` `` ou `` `webhook:pedido.pago` ``.

```text
| Canal  | Mensagens | Publica                          | Consome                                  | IaC                 |
| email  | Email     | fila, src/Contas/Convite.cs:19   | TrabalhoEmail src/Infra/Fila.cs:114      | aws_sqs_queue.email |
```

O lint acusa o canal sem par: `code-queue-unpaired` (aviso) para o consumidor sem quem publique e para a fila da IaC que
nenhum código usa, e `code-publish-unconsumed` (info) para a publicação sem consumidor nem recurso da IaC no repositório
(pode ser outro serviço: cite `` `publish:x` `` na página da integração). Só acusa o lado que o código mostra: sem nenhum
produtor lido no repositório, o consumidor sem produtor não é achado.

`vvpost docs asyncapi` escreve o AsyncAPI 3.0 do mesmo modelo: cada canal com o endereço e as mensagens, uma operação
`send` quando o repositório publica e uma `receive` quando consome, o payload de cada mensagem pelos campos da declaração
e `x-vvpost-source` com o arquivo e a linha de cada lado (`--out asyncapi.yaml`, `.json` grava em JSON, `--json -`).
O caminho de volta é o import: `vvpost import asyncapi.yaml` (ou o painel **Importar e exportar**) aceita AsyncAPI 2.x e
3.0 e leva os canais dos servidores Kafka para o catálogo como endpoints do plugin Kafka: o que a aplicação publica vira
**Produzir** (com o exemplo do payload no valor) e o que ela consome, **Consumir**, num conector com o broker do servidor.
Canais de outros protocolos (amqp, mqtt, ws) ficam de fora com aviso.

#### Revisão de segurança

A citação lê a última revisão do **VVPost Security** para o projeto aberto quando a página é montada. Só os blocos escritos na página aparecem. Não há uma opção de publicação separada. Use uma diretiva por linha.

```markdown
{{> security summary}}

{{> security policy}}

{{> security controls}}

{{> security changes}}

{{> security references}}
{{> security coverage}}
{{> security requirements}}
{{> security compliance}}
{{> security exceptions}}
{{> security triage}}
{{> security trace}}
{{> security trend}}
```

O bloco `trend` mostra até 180 medições recentes do projeto. Os blocos `coverage`, `requirements` e `compliance` mostram quantos controles foram medidos, o resultado por requisito e a contagem de atendidos, falhas e pendências. A cobertura é dos controles locais definidos pelo plugin. Não representa certificação ou percentual de linhas testadas. `exceptions` lista responsável, motivo e validade. Confira a data de vencimento mesmo ao usar um snapshot. `triage` cita o parecer consultivo e `trace` liga achado, execução, commit, testes e revalidação. `references` distingue as referências declaradas do mapeamento de CWE para OWASP Top 10 2021.

Use `findings` para a tabela completa. Na revisão de um achado, **Citar achado** mostra o modelo `{{> security finding <id>}}` e **Citar evidência** mostra `{{> security evidence <id>}}` com fonte, data, decisão e último estado observado da execução de correção. `history` mostra os últimos eventos. Um achado ausente gera diagnóstico de erro. Uma ocorrência ausente na nova leitura pode refletir mudança de escopo. O estado do job não comprova que o problema foi corrigido.

A exportação inclui as linhas citadas, inclusive nomes de arquivos quando pedidos. Mensagens brutas, trechos de código e valores detectados não fazem parte da projeção. Revise o resultado antes de compartilhar.

Para uma montagem reproduzível no CI, em **Segurança → Documentação → Ver JSON para CI**, revise o JSON e salve-o em `docs/security.json`. Acrescente `snapshot` ao bloco, por exemplo `{{> security summary snapshot}}`. Essa forma usa somente o arquivo versionado. Atualize-o ao aceitar uma nova revisão.

#### Acesso por rota

Cada rota do código é lida com o que ela exige: `.RequireAuthorization("Politica")`, `.AllowAnonymous()` e o que vem do
`MapGroup` no mesmo arquivo (o prefixo e as exigências do grupo pai), `[Authorize(Policy = "X")]`,
`[Authorize(Roles = "A,B")]` e `[AllowAnonymous]` na ação e na classe, `@PreAuthorize("hasRole('X')")`, `@Secured`,
`@RolesAllowed` e `@PermitAll`, o middleware do Express entre o caminho e o handler (e o `router.use(auth)` antes dele),
`Depends`/`Security` do FastAPI, `@login_required` e `@permission_required`. O `{{> access [prefixo]}}` mostra os
esquemas de autenticação (fatos `auth`) e uma linha por rota com o que ela exige (política, papel, permissão, login,
anônima) e, quando o projeto tem papéis, uma coluna por papel: ✓ pode, — não pode, ? o papel não diz.

No ABP, o application service sem `[Route]` (`BookAppService : ApplicationService`, `CrudAppService<...>`) é lido pela
convenção do framework: `/api/app/<serviço>` com o nome da classe sem `AppService` em kebab-case, o verbo pelo começo do
método (`Get`/`GetList` → GET, `Update` → PUT, `Delete` → DELETE, `Create` → POST, o resto POST), o parâmetro `id` como
`{id}` e o resto do nome como o último segmento (`GetAuthorAsync(Guid id)` → `GET /api/app/book/{id}/author`). O
`CrudAppService` traz as cinco rotas herdadas, e o `[Authorize]` do método e da classe vale para cada uma.

O que é caseiro entra por `facts.access` e `facts.roles` no `vvpost.docs.json`. Cada marcador é uma expressão procurada
na cadeia da rota, nos atributos e no grupo, com a exigência que ela representa (`$1` e `$<nome>` para os grupos; a
permissão pela constante, `Permissoes.TimesGerir`, vira o código dela, `times.gerir`). Os papéis dizem o que cada um
satisfaz, com `*` para qualquer trecho; o que não está na lista de um papel declarado é "não pode":

```json
{
  "facts": {
    "access": [
      { "regex": "\\.ExigePaciente\\(\\s*Secao\\.(\\w+)\\s*\\)", "requires": "secao:$1" },
      { "regex": "\\.Exige\\(\\s*(Permissoes\\.\\w+)\\s*\\)", "requires": "permission:$1" },
      { "regex": "\\.SoEquipe\\(\\)", "requires": "papel:equipe" }
    ],
    "roles": {
      "Médico": ["papel:equipe", "permission:pacientes.cadastrar", "secao:*"],
      "Paciente": ["secao:Gestacao", "secao:Tarefas*"]
    }
  }
}
```

O lint `code-route-unprotected` (aviso) acusa a rota que não exige login nem política no código e que o catálogo não
marca como pública (`"requiresAuth": false`), e o `code-route-auth-mismatch` (aviso), o desacordo entre o código e o
`requiresAuth` do endpoint. Uma rota com `FallbackPolicy` (ou `anyRequest().authenticated()`) exige login sem marcação;
a rota cujo grupo vem de outro arquivo (um `RouteGroupBuilder` recebido por parâmetro) aparece como "do grupo" e fica
fora do lint. Uma API sem nenhum esquema de autenticação nem exigência é pública e não é acusada.

### Contrato do backend

Os extratores só veem o que o código diz. O contrato do backend, `contrato.obk` na pasta do projeto (ou dividido em
`backend/*.obk`), guarda o que o código não diz: a agenda criada no console da AWS, a integração por um SDK que nenhum
padrão conhece, a fila de outro time, o resumo e o dono. Ele é escrito no Open Backend, uma linha por objeto:
`tipo nome "resumo" chave=valor rel->tipo:nome @arquivo:linha`, com `description` numa linha abaixo quando precisa.

```text
openbackend 0 contrato
kind outbox "Outbox" {table: string, channel: string}
integration ViaCep "Endereço pelo CEP" connector->connector:viacep
schedule relatorio-noturno expression="cron(0 3 * * ? *)" timezone=America/Sao_Paulo target=job:RelatorioDiario
outbox pedidos-outbox table=OutboxMessages channel=pedidos table->table:OutboxMessages
```

O `.obk` é o único formato de trabalho do contrato. O `vvpost.backend.json` de antes não é mais lido: o lint o aponta
(`backend-invalid`) e `vvpost backend migrate` o importa para o `contrato.obk` (e cada `backend/*.backend.json` para
`backend/*.obk`), conferindo a ida e volta antes de apagar o JSON. `vvpost backend export` devolve o contrato em JSON,
no esquema `https://vvpost.dev/schemas/v1/backend.json`, para outra ferramenta.

`objects.<tipo>.<nome>` é citado como `` `tipo:nome` `` como qualquer fato. Cada objeto tem resumo, `description`, atributos,
ligações e fontes; `status`, `owner`, `tags`, `origin` e `ignore` vão como atributos. O contrato e o código se fundem num
modelo só, que a citação, o `{{> facts}}`, o `{{> integrations}}`, o `{{> jobs}}`, o C4 e a cobertura leem: o contrato
vence campo a campo, o código preenche o que o contrato não diz, e `ignore=true` tira o objeto mesmo que o código o
tenha. Sem o arquivo, nada muda. A página cita o código, nunca o contrato: o "Onde" das tabelas, a busca e o C4 levam
ao arquivo e à linha do código (o `@arquivo:linha` do objeto, relativo ao repositório do código, também com o
`code.root`); o objeto declarado sem código fica sem caminho.

O contrato é extensível sem mudar o VVPost: `kinds` declara um tipo novo (o outbox em tabela acima) com o JSON Schema
dos `attributes`; ele é citável, listado pelo `{{> facts outbox}}` e contado na cobertura. Uma fonte de fatos de plugin
traz um tipo do mesmo jeito (`kindSchemas`). Os tipos embutidos `integration` (`technology`, `base`) e `schedule`
(`expression`, `timezone`, `target`) também têm os attributes conferidos.

`vvpost backend init` grava o `contrato.obk` com o que o código tem hoje (`origin=extracted`; `--kind` escolhe
os tipos, senão tudo menos rotas, chamadas, dependências, migrations e colunas), para começar a escrever `summary` e
`links` em cima. `vvpost backend sync` atualiza os objetos extraídos (atributos e lugar), acrescenta os novos dos tipos
que o contrato tem, renomeia o que mudou de nome no mesmo arquivo e aponta o que sumiu; o que foi escrito à mão
(`origin: declared`, summary, description, links) nunca é reescrito. `--check` só relata e sai com 1 quando o contrato
está atrás do código: o gate do CI.

`vvpost backend import eventos.yaml` traz uma AsyncAPI (2.x ou 3.0) para o contrato como `origin: declared`, para o
time que escreve a spec antes do código: cada operação `send` vira `publish`, cada `receive` vira `queue`, cada
mensagem vira `message` e, com payload, `message-schema` com os campos e os tipos. Os objetos levam a tag `asyncapi`, e
importar de novo atualiza só esses; o que já existe escrito à mão fica, e o que o código já tem é só relatado. Vai para
o `contrato.obk` ou, com `--file backend/eventos.obk`, para outro arquivo; `--check` mostra o que mudaria sem gravar.
Pelo MCP é o `backend_contract` com `action: import` e `spec`. O `{{> events}}` e o `vvpost docs asyncapi` passam a
ver os canais e os campos importados como os do código.

Pelo MCP, o `edit_project` muda o contrato objeto a objeto, sem reescrever o arquivo: `upsertBackend` (cria, ou muda
resumo, atributos, ligações e fontes do que já existe), `renameBackend` (as ligações para ele acompanham o nome novo) e
`deleteBackend`. Cada objeto fica no arquivo em que está, e o que o lote não tocou volta igual. O `search_docs` acha os
objetos do contrato de qualquer tipo, rotas incluídas, com o resumo, as ligações e onde o código os declara, mesmo num
projeto que só tem o `contrato.obk`, sem o código ao lado. O nome pode ter espaço no meio (a rota `GET /pedidos`); um
nome assim não se cita no texto como `tipo:nome`.

Lint: `backend-invalid` (erro) para `.obk` inválido, attributes fora do esquema ou o `vvpost.backend.json` de antes; `backend-stale` (erro) para o objeto gravado
do código (`origin=extracted` com fonte) que o código não tem mais; `backend-drift` (aviso) para o atributo
extraído que difere do código (troque para `origin=declared` quando o contrato é que está certo);
`backend-link-missing` (aviso) para a ligação com um objeto que não existe; e, com `strict=true` na primeira linha,
`backend-undeclared` (aviso) para o que o código tem e o contrato não declara. O objeto que nenhum extrator
instalado lê (falta o extrator do ecossistema) não é dado como sumido: o `vvpost backend sync` avisa e o deixa.

#### Aba Backend no app

Em **Documentação**, a aba **Backend** junta a cobertura e o contrato sem abrir o terminal. A cobertura mostra, por
tipo de fato, quantos estão citados, só mencionados e ausentes, com uma barra; abrir um tipo lista os que faltam citar,
com o arquivo e a linha do código, e o botão de copiar põe a citação pronta (`` `tarefa:backup` ``) na área de
transferência para colar numa página. Quando falta o extrator oficial da stack, a aba mostra o comando que o instala.
Sem contrato, **Criar o contrato com o código** grava o `contrato.obk` como o `vvpost backend init`. Com contrato, a
aba lista os objetos por tipo (do código, escritos à mão, ignorados), mostra o que o código mudou desde o último sync
(o `vvpost backend sync --check`: novo, atualizado, renomeado, sumiu do código) e **Sincronizar com o código** grava
como o `vvpost backend sync`, sempre com confirmação e sem tocar no que foi escrito à mão. O `vvpost.backend.json` de
antes ganha **Importar para .obk** (o `vvpost backend migrate`). A paleta de comandos abre a aba por "Cobertura e
contrato do backend". **Importar AsyncAPI…** escolhe o arquivo da spec e faz o `vvpost backend import`, com os
objetos marcados "da AsyncAPI". O tipo declarado só nos `facts.patterns` do `vvpost.docs.json` conta como lido no sync: o objeto
dele que sai do código é apontado como sumido, como os dos extratores.

A seção **Código e páginas** é o `vvpost sync --code` na aba: ao abrir, compara o código com as páginas desde o último
sync concluído, lista os nomes que mudaram no código (**Trocar nas páginas** troca, com confirmação) e as pendências
com a linha da página que cita (o clique abre a página); **Marcar em dia** é o `vvpost sync --done`. **Exportar
AsyncAPI…** grava o AsyncAPI da mensageria do código (o `vvpost docs asyncapi`) em YAML ou JSON.

### Integrações externas

A chamada de saída só vira fato `call` com a URL escrita. O resto do que o backend chama vira fato `integration`: o
cliente HTTP tipado (a base vem da configuração, `AddHttpClient<IConsultaCep, ViaCep>()` e a classe
`ViaCep(HttpClient http)`) e os SDKs (S3, SMTP, push, pagamento, IA). A base é a chave de configuração com cara de
endereço (`Pdf:Gotenberg` lida para `url`, `Ia:Visao:Url`, `Smtp:Host`, `process.env.CEP_URL`, `${correio.url}`) ou o
host escrito (`viacep.com.br`); o escopo do OAuth não é host. Cada integração é ligada ao conector do catálogo com o
mesmo host na URL base ou, sem ele, com uma palavra do nome ou do host no id ou no nome do conector.

O `{{> integrations [prefixo]}}` mostra uma linha por integração com a tecnologia, a base, o conector e o lugar no
código; cite uma com `` `integration:ViaCep` ``. O `{{> c4 containers}}` desenha as integrações que nenhum conector
descreve (S3, SMTP, push) como sistemas externos usados pelo contêiner que tem o código. O lint
`code-integration-uncataloged` (informativo) aponta a integração HTTP (cliente tipado ou host escrito) sem conector,
para o catálogo descrever e testar o que o código chama.

### Agendamento

O job é fato; quando ele roda é o fato `schedule`, lido de onde está: EventBridge Scheduler (`aws_scheduler_schedule`,
`AWS::Scheduler::Schedule`) e regras do EventBridge (com o `aws_cloudwatch_event_target` que diz a função), evento
`Schedule` do SAM, `google_cloud_scheduler_job` e o `CronJob` do Kubernetes; no código, o `PeriodicTimer` (ou `Timer`)
de um `BackgroundService`, o `[TimerTrigger]`, o `RecurringJob.AddOrUpdate` do Hangfire, o `WithCronSchedule` do
Quartz, o node-cron e o beat do Celery. O detalhe traz a expressão, o fuso quando a fonte diz (a regra do EventBridge é
UTC) e o alvo (`rate(1 hour) · UTC → aws_lambda_function.relatorio`); o intervalo do código vira duração ISO 8601
(`PT15M`).

O `{{> jobs [prefixo]}}` junta cada agenda ao job que ela dispara (o mesmo nome, ou o alvo da IaC com todas as palavras
do nome do job: `aws_lambda_function.limpeza_anexos` → `LimpezaAnexos`) e mostra uma linha por job, mais as agendas que
não disparam job do código, com o horário legível (`a cada 15 min`, `todo dia às 03:00`) e o fuso. Ele cita os fatos
`job` e `schedule`.

### Feature flags

A flag é o fato `flag`, além da chave de configuração: o que o código lê da seção de flags da configuração
(`cfg.GetValue<bool>("Funcionalidades:Marcadores")`, `FeatureManagement:Beta`, `${features.pix}`), o `IFeatureManager`
e o `[FeatureGate]` do .NET, os SDKs do OpenFeature, LaunchDarkly, Unleash, GrowthBook, Flagsmith, Django Waffle e FF4j,
e as variáveis `FEATURE_X`, `FF_X` e `ENABLE_X`. O valor em cada ambiente vem do `appsettings.<Ambiente>.json`, do
`application-<perfil>.yml`/`.properties`, do `.env.<ambiente>` e do `environment` do compose e do Kubernetes; só ligada,
desligada, condicional (`EnabledFor`) ou um número é lido, nunca outro valor.

O `{{> flags [prefixo]}}` mostra uma linha por flag com como o código a lê e uma coluna por ambiente; cite uma com
`` `flag:Marcadores` ``. O lint `code-flag-unread` (aviso) aponta a flag que a configuração define e o código não lê
mais.

### Kubernetes e Helm

Cada objeto de um manifesto do Kubernetes (Deployment, StatefulSet, DaemonSet, Service, Ingress, HTTPRoute, Gateway,
CronJob, Job, HorizontalPodAutoscaler, ConfigMap, PersistentVolumeClaim) é um fato `infra` pelo `Tipo/nome`
(`` `infra:Deployment/api` ``), com a imagem e as referências: o Service aos workloads pelo seletor, o Ingress aos
Services, o HPA ao alvo, o workload aos ConfigMaps e aos outros serviços do ambiente dele (`value: "cartservice:7070"`).
No chart do Helm, o nome montado pelo template vira o nome do chart (a pasta do `Chart.yaml`) ou o serviço de
`.Values.<serviço>.name`; o `Chart.yaml` é o fato `Chart/<nome>` com a versão e as dependências. O
`{{> c4 containers}}` desenha os workloads (o StatefulSet com imagem de banco ou fila sai como o banco ou a fila) e o
Ingress, passando pelos Services.

### Cache e limites

Dois fatos: `rate-limit`, a política de limite (`AddRateLimiter` com `AddPolicy` e `AddFixedWindowLimiter`, o
`RateLimitPartition` de um endpoint, express-rate-limit, o `ThrottlerModule` do NestJS, slowapi, o `@RateLimiter` do
Resilience4j) com o tipo, as requisições e a janela; e `cache`, a chave que o código grava com cada parâmetro como `{}`
(`` `cache:cep:{}` ``) e o tempo de vida (`IMemoryCache`, `IDistributedCache`, `HybridCache`, Redis, cache-manager,
Django), as políticas do OutputCache e o `@Cacheable` do Spring. A política com nome numa constante
(`public const string Limite = "cep"`) é achada pela rota que usa a constante. Cada rota guarda os limites e os caches
que pede (`.RequireRateLimiting(x)`, `[EnableRateLimiting]`, `@Throttle`, `.CacheOutput`, `[OutputCache]`,
`@cache_page`, o middleware de limite no Express), e o `{{> limits [rate-limit|cache]}}` lista cada política com as
rotas.

### Observabilidade

Seis fatos, para citar numa página `type: runbook`: `metric` (`Meter.CreateCounter`, `CreateHistogram`, prom-client,
Micrometer, `prometheus_client`, client_golang, OpenTelemetry), `span` (`ActivitySource`, `StartActivity`,
`tracer.startActiveSpan`, `@WithSpan`), `log-event` (`[LoggerMessage(EventId = 3, ...)]`), `alert` (as regras do
Prometheus, também num `PrometheusRule`), `dashboard` (o dashboard do Grafana versionado em JSON numa pasta
`dashboards/` ou `grafana/`, pelo uid, com as métricas que os painéis consultam) e `slo` (OpenSLO `kind: SLO`, Sloth).
O `{{> observability [metrics|spans|logs|alerts|vvcloud|dashboards|slos]}}` mostra uma tabela por seção. O lint
`code-metric-missing` (aviso) aponta o alerta ou dashboard que consulta uma métrica do serviço (o mesmo prefixo de uma
métrica do código) que o código não emite mais.

Os sinais do VVCloud também são alertas citáveis (`alert:vvcloud.route_latency`): o app que roda no VVCloud (o
`resource "vvcloud_app"` do Terraform, ou o código que lê o cofre dele, `AddVVCloud` e `VVCLOUD_CONFIG_FILE`) é
vigiado pelas regras fixas da plataforma, e cada uma vira um fato na linha da ligação: `health`, `latency`, `memory`,
`cpu`, `route_latency` e `route_errors` (o p95 e os 5xx de cada rota pelo OpenTelemetry, ligados à métrica
`http_server_request_duration_seconds`), os do Postgres quando o app tem banco (`connections`, `locks`, `long_query`,
`slow_query`), `incident`, `log_error` e `deploy_guard`. O detalhe traz o limite (o padrão do VVCloud, ou o
`VVCLOUD_TELEMETRY_*` escrito no mesmo arquivo, como no `extra_env` do Terraform) e onde ver ao vivo: a ferramenta do
MCP do VVCloud (`telemetry_alerts`, `incidents`, `log_errors`) e o evento do webhook. Sem seção, o
`{{> observability}}` mostra os sinais numa tabela própria; `{{> observability vvcloud}}` mostra só eles. O lint
`code-vvcloud-no-otel` (aviso) aponta o app no VVCloud sem o SDK do OpenTelemetry com o exportador OTLP: o VVCloud já
põe o endereço do coletor no serviço, mas sem o SDK os sinais das rotas nunca abrem e valem só as sondas.

### Erros e estados do domínio

Os códigos de erro (`error`, da classe de erro, do campo de código e do `type` do ProblemDetails) e os estados do
domínio (`state`: os enums de status, situação, estado e fase do C#, Java, Kotlin, TypeScript, Python, Go, PHP, Rails,
Prisma, SQL e GraphQL, com os valores) se ligam às respostas do catálogo: o `{{> errors [prefixo]}}` mostra, para cada
código, a classe que o lança e os exemplos de resposta que o mostram, e o `{{> states [prefixo]}}` cada estado com os
valores e as respostas que trazem todos eles. A cobertura conta o estado como citado quando uma resposta do catálogo traz
todos os valores dele (o `enum` de um schema de resposta).

### Cabeçalho e herança de páginas

Uma página pode começar com um cabeçalho, que faz dela um objeto da documentação. Ele não sai no documento:

```markdown
---
type: guide
id: servico-pedidos
extends: docs/modelos/servico.md
status: em uso
affects: connector:pedidos, table:pedidos
---
```

As chaves são `type`, `id`, `extends`, `status`, `affects`, `date`, `supersedes` e `requires` (veja
[sintaxe em inglês](#sintaxe-em-inglês) para os nomes antigos em português). Com `extends`, a página é a página-base com as seções que ela reescreve: cada seção do nível
de cima da base vem herdada, a não ser que a página tenha uma seção com o mesmo título ou o mesmo `{#id}`, que entra
no lugar dela. Seção que a base não tem fica onde a página a pôs, logo depois da seção anterior da página (no começo,
antes da primeira reescrita; sem nenhuma reescrita, no fim), e o texto antes do primeiro título troca o da base quando
existe. A base pode herdar de outra (até 8 níveis); ciclo e base que não existe são erro.

Assim o que é comum a várias páginas (o modelo de um serviço, de um ADR, de uma integração) fica num lugar só, e
mudar a base muda todas. No editor, o painel **Origem das seções** mostra cada seção como herdada (com o arquivo),
reescrita aqui ou só desta página; o clique leva à linha ou abre a base na seção. O lint `doc-extends-orphan` avisa a
seção com `{#id}` que reescreve uma seção que a base não tem mais (ela passa a entrar como seção só desta página,
provavelmente sem querer). Uma página com `extends:` incluída inteira por `{{> include}}` casa as seções com a base
antes de descer os títulos, e o que a base inclui conta para o `doc-page-outside`.

#### Contrato do modelo

Uma base que é modelo diz quais seções toda página que herda dela precisa escrever, com `requires:` no
cabeçalho: o título da seção ou `#id`, separados por vírgula.

```markdown
---
type: template
requires: Visão geral, #seguranca
---
## Visão geral

_O que o serviço faz._

## Segurança {#seguranca}

_Como autentica._
```

O lint `doc-template-unfilled` acusa, na linha do `extends:` da página, a seção exigida que ela deixou com o texto do
modelo, ou que nenhum dos dois tem. O que cada base da cadeia exige se soma, e a reescrita numa base no meio da cadeia,
abaixo da que exige, vale.

#### Tipos de documento dos plugins

Um plugin pode trazer tipos de documento (`contributes.docTypes`, [plugins.pt-BR.md](plugins.pt-BR.md)): o manual de
usuário de um kit, o runbook de uma empresa. A página escolhe o tipo pelo cabeçalho, sem escrever o caminho da base:

```markdown
---
type: manual-usuario
---
## Montagem

Encaixe a tampa. {{> figura vista=explodida}}
```

Ela herda a página-base do tipo como de um `extends:` (o `extends:` escrito na página vale mais), e o lint confere o que
o tipo pede: as seções que a base exige (`doc-template-unfilled`) e as figuras de cada vista (`doc-type-figures`), na
linha do `type:`, e as regras do tipo (`rules` no manifesto, como o número técnico escrito à mão em vez de
`{{> value}}`), na linha do achado. Quando dois plugins ligados trazem o mesmo id, escreva `type: <id do plugin>/manual-usuario`
(`doc-type-unknown` aponta o caso e o tipo `<plugin>/<id>` de um plugin desligado). `vvpost docs types` lista os tipos,
a base, as seções exigidas, as figuras, as regras e a saída; com `--json -`, também o guia de quem escreve (pelo MCP, no `vvpost_cli`). No editor do app, cada tipo aparece em "Dos plugins" no
menu de modelos: escolher começa a página com o `type:` dele.

Quando o documento do projeto (o `source` do `vvpost.docs.json`) é de um tipo que traz o formato da saída (`output` no
manifesto: capa, sumário, página, cabeçalho, rodapé, cores e design), a visualização, a Página paginada, o PDF e o
`export_docs` saem nele sem cópia no `vvpost.docs.json`, e o que o `vvpost.docs.json` escreve vale mais, campo a campo.
O manual de um kit sai em A4 com o design do kit só com o `type:` na página.

#### Herança entre projetos

Num workspace com projetos ([git-workspace.pt-BR.md](git-workspace.pt-BR.md)), a base comum fica no Compartilhado (a
raiz) e as páginas de cada projeto herdam dela. A regra de caminho vale para `extends:`, `{{> include}}`,
`{{> diagram}}` e `{{> cell}}`:

| Escrito | Onde procura |
|---|---|
| `docs/x.md` | no projeto; se ele não tem, no Compartilhado |
| `./x.md`, `../x.md` | a partir do arquivo de onde o texto veio (numa base do Compartilhado, continua lá) |
| `/docs/x.md` | sempre no Compartilhado, mesmo que o projeto tenha um arquivo com o mesmo caminho |

```markdown
---
extends: /docs/modelos/projeto.md
---
## Operação

Roda no cluster deste projeto.
```

O arquivo do projeto com o mesmo caminho ganha do Compartilhado, como o logo e os modelos de página: para fixar a base
comum, use a `/`. As diretivas da base montam no projeto que herda: o `{{> c4}}`, os endpoints e as citações de fatos
de um esqueleto comum mostram o projeto aberto, e um `{{> include docs/contexto.md}}` na base pega o contexto do
projeto quando ele tem um. Fora de um workspace com projetos, `/docs/x.md` é `docs/x.md` da raiz, como sempre foi.

No painel **Origem das seções**, a seção que veio do Compartilhado diz isso, e o clique troca para o Compartilhado e
abre a base. O lint de cada projeto avisa a seção que sumiu da base comum (`doc-extends-orphan`), e o `write_docs_page`
numa base do Compartilhado devolve `inheritedBy` com as páginas dos projetos que herdam dela e mudaram junto.

### Sintaxe em inglês

A sintaxe da documentação é em inglês: o nome e os argumentos das diretivas (`{{> events channels}}`, `{{> access}}`,
`{{> c4 containers}}`, `{{> c4 components <pasta>}}`), as chaves do cabeçalho (`type`, `extends`, `affects`, `date`,
`supersedes`, `requires`, `requirements`) e as do `{{> pages}}` (`type=`, `sort=`, `columns=`, `file=`, `title`,
`proven=yes|no`). Os nomes em português das primeiras versões seguem valendo como alias (`{{> eventos canais}}`,
`{{> acesso}}`, `{{> c4 conteineres}}`, `tipo: requisito`, `herda:`, `afeta:`, `substitui:`, `exige:`, `ordem=`,
`colunas=`, `provado=não`), e o lint `doc-syntax-deprecated` (aviso) aponta cada linha com a versão em inglês pronta.
O `vvpost lint --fix`, o `fix_diagrams { apply: true }` e o botão **Corrigir os diagramas** do painel Lint reescrevem. Os valores
livres, como o `status` de um ADR ou o título de uma seção, ficam como foram escritos.

### Requisitos

Um requisito é uma página com `type: requirement` e um `id` no cabeçalho. O primeiro título é o
nome dele e o primeiro parágrafo, o enunciado; o resto da página é texto livre (o porquê, exemplos, decisões):

```markdown
---
type: requirement
id: req-login-bloqueio
status: accepted
---
# Bloquear o login depois de 5 senhas erradas

A sexta tentativa em 15 minutos devolve 429 e não confere a senha.
```

Um teste prova o requisito citando o id em `requirements`: um cenário de endpoint, um caso de fluxo ou o fluxo inteiro
(o caso soma à lista do fluxo).

```json
{ "id": "bloqueia", "name": "Sexta tentativa", "requirements": ["req-login-bloqueio"], "assertions": [{ "target": "status", "operator": "equals", "expected": 429 }] }
```

Outra página cita o requisito com `{{> req req-login-bloqueio}}`: o título, o enunciado e os testes que o provam
(`auth/login/bloqueia`, `flow.cadastro#bloqueio`) são montados ali, então o texto não se descola da página e a lista de
provas vem do catálogo. O lint acusa o requisito que nenhum teste prova (`doc-req-unproven`) e o id que não existe, no
`{{> req}}` de uma página ou no `requirements` de um teste, ou que duas páginas usam (`doc-req-missing`, com o id
parecido no hint). O requisito é uma página, não um formato à parte: versiona, passa por revisão e herda como as
outras, e os requisitos do projeto são só as páginas desse tipo.

### Certificação: o que uma pessoa revisou

O agente escreve depressa; a pessoa precisa saber o que já leu e aprovou. Certificar diz "revisei e está certo" para
uma página (qualquer `.md` do projeto), um endpoint (`<conector>/<endpoint>`, sem os cenários) ou um cenário
(`<conector>/<endpoint>/<cenário>`). O que não foi certificado é rascunho.

```bash
vvpost certify docs/pagamentos.md loja/criar-pedido   # certifica como estão agora
vvpost certify                                        # o estado de cada item certificado
vvpost certify --changed                              # só o que mudou ou sumiu (sai com 1)
vvpost certify --remove docs/pagamentos.md            # volta a ser rascunho
```

A certificação guarda o hash do item, quem certificou (o `user.name` do Git ou `--by`) e o dia em
`vvpost.certified.json`, no projeto, e entra no Git junto com o resto: o PR mostra quem certificou o quê. Qualquer
mudança depois (do agente, de outra pessoa, de um sync) aparece no lint como `doc-certified-changed`, com o arquivo e
a linha do item, até alguém revisar e certificar de novo; o item que não existe mais é `doc-certified-missing`. Fim de
linha e ordem das chaves não contam: o mesmo endpoint em `.obk` ou em JSON tem o mesmo hash.

No app, a aba da página, do endpoint e do cenário tem **Certificar** (o endpoint guardado como fluxo de requisição,
que abre na visão Simples, tem o mesmo botão ao lado de Simples/Canvas); certificado, mostra quem e quando, e
**Tirar**; mudou depois, mostra o aviso e **Certificar de novo** (com mudança não salva, primeiro Salvar). Pelo MCP,
o `get_source` traz `certified` (`by`, `at` e `changed` quando mudou) na página e nos endpoints e cenários do
conector, e o `lint_project` traz os achados. O agente nunca certifica: o `vvpost_cli` recusa o `certify`.

### Listar páginas pelo cabeçalho

`{{> pages}}` monta a tabela das páginas de `docs/` cujo cabeçalho casa com os filtros, então o índice de decisões,
requisitos ou serviços nunca é escrito à mão:

```markdown
{{> pages type=adr status=accepted|proposed sort=-date}}
{{> pages type=requirement proven=no}}
{{> pages file=docs/servicos/ columns=id,affects,file}}
```

Filtro é `chave=valor` com a chave do cabeçalho (`type`, `status`, `date`...): `a|b` é um ou outro, `*` é a página
ter a chave, `chave!=valor` tira páginas, e uma lista do cabeçalho (`affects: a, b`) casa com qualquer item. Os valores
não diferenciam maiúsculas, e `type` junta os sinônimos (`requirement`/`req`, `adr`, `guide`/`how-to`,
`explanation`/`concept`, `tutorial`, `template`, `proposal`/`rfc`). Além do cabeçalho há `file` (casa pelo começo do
caminho), `title` e, nos requisitos, `proven` (`yes` ou `no`). `sort=<chave>` ordena (`-` para decrescente; sem ela,
pelo arquivo) e `columns=` escolhe as colunas; sem ela, a tabela traz o título e o id, o status e a data quando alguma página tem. Valor
com espaço vai entre aspas (`status="em uso"`). As traduções ficam de fora, e o filtro que não casa com nada diz isso em
vez de dar erro.

### Decisões (ADR) e o que a página afeta

Um ADR é uma página com `type: adr` no cabeçalho, uma por decisão, e o índice sai do
`{{> pages type=adr sort=-date}}`. Duas chaves do cabeçalho são conferidas pelo lint, em qualquer página:

```markdown
---
type: adr
id: adr-5
status: accepted
supersedes: adr-2
affects: connector:frete, endpoint:frete/cotar, table:cotacoes, config:FRETE_TOKEN
---
```

- `supersedes` aponta a página substituída pelo id (ou pelo caminho), e a substituída diz isso no status
  (`superseded`). `doc-supersedes` acusa o id que não existe e a substituída que segue aceita.
- `affects` cita o catálogo (`connector:`, `endpoint:<conector>/<endpoint>`, `flow:`) e os fatos do código (`table:`,
  `config:`, `queue:`...). `doc-affects-missing` acusa o que não existe mais, para a decisão sobre algo que saiu do
  projeto ser revista. Item sem tipo conhecido fica como texto, e o tipo de fato que o código não tem nenhum não é
  conferido.

### Mudança proposta antes do código

Uma mudança maior (endpoint novo, fila, integração) pode ser combinada por escrito antes do código, numa página com
`type: proposal` e o que ela vai mudar no `affects:`:

```markdown
---
type: proposal
id: prop-rastreio
status: accepted          # proposed → accepted → done (ou rejected)
affects: connector:correio, route:GET /pedidos/{id}/rastreio, table:rastreios, config:CORREIO_TOKEN
requirements: req-rastreio
---
# Rastreio do pedido pelo Correio

## Por quê
## O que muda
## Fora do escopo
## Como verificar     (os cenários e fluxos com requirements: [req-rastreio])
```

Enquanto está aberta (`proposed` ou `accepted`), o que o `affects:` cita pode ainda não existir: não é referência quebrada
(`doc-affects-missing`), é a lista do que falta (`doc-proposal-pending`, informativo). Quando o código chega, o `vvpost
sync --code` (e o `sync_code` do MCP) diz em cada pendência que uma proposta aberta previu qual é ela, `(previsto na
proposta prop-rastreio, docs/propostas/rastreio.md)`: a pendência segue, porque o catálogo e as páginas de referência
ainda precisam dela, mas com o porquê a um clique. Com tudo do `affects:` no projeto e os requisitos provados, o
`doc-proposal-done` sugere `status: done`; a página fica como registro, e o que era decisão vira ADR.
`{{> pages type=proposal status=proposed|accepted}}` lista o que está combinado e ainda não foi feito.

## No app

![Editor com a fonte em Markdown e a prévia em PDF, remontada ao digitar](assets/gifs/documentacao-pdf.gif)

Em **Documentação**, **Editor** abre a fonte (Monaco, com autocompletar das diretivas) ao lado da
prévia, que remonta sozinha ao digitar (`Ctrl+Enter` remonta na hora, `Ctrl+S` grava).
Acima do texto, a barra do editor simplificado formata a seleção sem precisar lembrar a sintaxe:
títulos 1 a 3, negrito (`Ctrl+B`), itálico (`Ctrl+I`), riscado, código, link, listas (com
marcadores, numerada e de tarefas), citação, bloco de código, tabela e linha horizontal. Clicar
de novo desfaz (um título ou uma lista do mesmo tipo volta a ser texto). A mesma barra aparece nas
abas de `.md`.

Com o mouse sobre uma diretiva, a dica mostra o trecho que ela monta com o projeto de agora: o texto
de outra doc num `{{> include arquivo.md#seção}}`, o conector com a cadeia de herança num
`{{> connector ...}}`, o endpoint, a request ou o diagrama. `Ctrl+clique` (`Cmd+clique` no macOS) na
diretiva abre o arquivo de onde o trecho vem para editar: o `.md` do include numa aba, com o
cursor no título da seção; o conector, o endpoint, o cenário ou o `.mmd` no editor de cada um.
Vale no editor do documento do projeto e nas abas de `.md`.

Sem passar o mouse, o próprio texto mostra o que cada diretiva monta: embaixo de cada
`{{> include ...}}`, `{{> connector ...}}`, `{{> endpoint ...}}` e companhia aparece uma prévia
recolhida do trecho (o texto incluído, o conector com a herança, o endpoint, um erro da diretiva),
como o peek de definição do VS Code. **Mostrar tudo** abre o trecho inteiro ali, **Abrir** abre o
arquivo dele. A prévia não entra no arquivo nem tira o cursor do lugar: o texto que você está
digitando fica onde está quando um trecho novo aparece acima dele. O olho no fim da barra de
formatação liga e desliga as prévias (a escolha fica lembrada); elas saem da mesma montagem da
prévia ao lado, então também aparecem com só o texto aberto.

Lado a lado, a prévia e o texto andam juntos, como na prévia de Markdown do VS Code: rolar um lado
leva o outro ao mesmo trecho (dentro de um trecho incluído, a rolagem passa por ele proporcionalmente
enquanto o texto passa pela linha da diretiva), um clique num trecho da prévia mostra e destaca as
linhas de onde ele veio (a diretiva, para um trecho montado), o duplo clique põe o cursor lá, e o
trecho da linha do cursor fica marcado com uma barra na prévia.

A prévia tem dois formatos, no seletor **Página | PDF** acima dela: **Página** mostra o documento
como em **Visualizar** e atualiza rápido enquanto você digita (é nela que o clique e a rolagem
ligam a prévia ao texto); **PDF** é o arquivo de verdade, com capa, cabeçalho, rodapé e quebras de
página. A escolha fica lembrada.
Em **Visualizar** e na **Página**, cada diagrama só é desenhado quando chega perto da área visível e
é solto quando se afasta (o espaço dele fica reservado), e as tabelas fora da tela não passam pelo
layout: o documento do projeto inteiro, com centenas de diagramas e tabelas, abre sem levar o app
a gigabytes de memória.
O seletor **Prévia | Raw | Lado a lado** no cabeçalho mostra só a prévia, só o texto
ou os dois; a escolha vale também para as abas de `.md` e fica lembrada.
A aba **Estilo** edita o formato e mostra a metodologia em uso (C4, arc42, Diátaxis, ADR ou um
modelo do time), com **Trocar…** para escolher outra; o botão **Estilo da documentação**, no topo
de qualquer aba da Documentação, abre direto nela. **Inserir** coloca diretivas e **Modelos** aplica
um modelo ou salva o atual como modelo do projeto ou como modelo pessoal. **Visualizar** mostra o documento
montado com o padrão do modelo, com **Testar** em cada endpoint (abre o Quick Request) e em cada
fluxo (abre o Flow Studio). Num documento grande, quando o sumário do texto sai da tela, um
**sumário fixo** aparece ao lado, com as seções e a que está em leitura destacada; o botão de
seta volta ao sumário do texto, e o sumário fixo some quando ele reaparece. Ele ocupa o mesmo lugar
e largura do sumário da referência gerada (dá para mover de lado e redimensionar). **Exportar PDF** e **.md** saem no mesmo padrão.

No PDF, os diagramas saem nas cores do modelo e cabem numa página. Um fluxograma alto demais,
escrito em etapas (um `subgraph` de primeiro nível por etapa e nenhum nó fora delas), sai como
um diagrama por etapa, com o título "Etapa 2 de 5 · …" e pontas que dizem de qual etapa um passo
vem e em qual ele segue. Um fluxograma grande sem etapas gera um aviso na linha dele, com a
sugestão de dividir.
Qualquer outro diagrama que só caberia numa página encolhido abaixo de 60% do tamanho sai em faixas
da altura de uma página, com o corte no vão entre os nós (nada fica cortado nem deixa página em
branco).

## Blocos vivos

Um bloco vivo é HTML e JavaScript dentro da documentação: uma calculadora, um simulador de regra de negócio, um gráfico
dos números do repositório, o painel que um cliente pediu. Ele roda na visualização e na prévia **Página** do editor, e
a IA cria um a pedido (pela central ou pelo MCP, com `write_docs_page`).

Escrito na própria página, num bloco de código `widget`:

````markdown
```widget
<title>Simulador de parcelas</title>
<label>Valor <input id="v" type="number" value="1000"></label>
<output id="o"></output>
<script>
  const calc = () => (o.textContent = (v.value / 12).toFixed(2) + ' por mês')
  v.oninput = calc
  calc()
</script>
```
````

Ou como extensão reutilizável, num arquivo `docs/widgets/<nome>.html` citado com a diretiva, que passa parâmetros e um
JSON do repositório:

```markdown
{{> widget docs/widgets/custos.html titulo="Custo por modelo" data=bench/agentes/numeros.json#linhas}}
```

`/docs/widgets/...` é do Compartilhado: a mesma extensão vale em todos os projetos do workspace (o projeto que tem um
arquivo com o mesmo caminho usa o dele).

Para uma prévia 3D ou um gráfico que precisa de biblioteca e de um arquivo maior, sem rede:

```markdown
{{> widget /docs/widgets/previa.html asset=out/previa.stl lib=/docs/widgets/lib/three.min.js,/docs/widgets/lib/STLLoader.js}}
```

`lib=` embute arquivos `.js` de uma pasta `widgets/` (do projeto, do Compartilhado ou de um plugin, `plugin:<id>/widgets/...`)
antes do HTML do bloco, na ordem, até 2 MB somados e fora do teto do bloco. `asset=` traz um arquivo do repositório
inteiro (a malha leve de um modelo, uma imagem), até 4 MB.

Dentro do bloco, `window.vvpost` traz:

| Campo | O que é |
| --- | --- |
| `vvpost.params` | Os `chave=valor` da diretiva, como texto. |
| `vvpost.data` | O JSON do `data=` (o arquivo inteiro ou o caminho depois de `#`), montado com o documento e já sem os valores de segredo do cofre; `null` sem `data=`. |
| `vvpost.asset` | O arquivo do `asset=`, só leitura: `name`, `size`, `arrayBuffer()` (uma cópia dos bytes) e `text()`; `null` sem `asset=`. |
| `vvpost.theme`, `vvpost.colorScheme` | As cores do app. Elas também viram variáveis CSS: `var(--vvpost-fg)`, `var(--vvpost-surface)`, `var(--vvpost-panel)`, `var(--vvpost-accent)`, `var(--vvpost-border)`, `var(--vvpost-muted)`, `var(--vvpost-font-sans)`, `var(--vvpost-radius-card)`... |

O `<title>` do HTML vira o nome do bloco (para leitor de tela e no PDF), e a altura acompanha o conteúdo.

Segurança: o bloco roda num iframe `sandbox="allow-scripts"`, com origem opaca e esta CSP:
`default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; media-src data:; font-src data:; form-action 'none'`.
Ele não vê o app, o preload, o Node, cookies nem storage; não chega na rede (nem CDN, nem `fetch`, nem imagem de fora)
e não navega o app nem a si mesmo para fora. Nada volta do bloco para o app além da altura. Dado novo entra só pela
montagem (`data=`), que passa pelo Secret Sanitizer como o resto do documento. Tudo o que o bloco usa vai dentro do
HTML (scripts e estilos inline, imagens em `data:`), até 256 KB por bloco e 256 KB de dados, mais o `lib=` e o `asset=`; o lint
`doc-widget-network` aponta o que tenta buscar na rede. Os blocos rodam só na documentação do workspace: no README de um
plugin do catálogo ou na descrição de um conector, o bloco aparece como código.

No site HTML exportado (`vvpost docs export`, `export_docs` e o Enviar para… em pasta), cada bloco vira um arquivo
em `assets/widgets/` aberto no mesmo tipo de iframe isolado, com a mesma CSP, os parâmetros, os dados e as cores do
site (claras ou escuras, pelo sistema de quem lê). No PDF, o bloco vira um quadro com o título e o aviso de que é
interativo; no Markdown exportado e nos publicadores de plugin, ele segue como o bloco ` ```widget `.

## Diagramas

![Editor de diagramas Mermaid ao vivo](assets/screenshots/diagrama.png)

Cada diagrama Mermaid da visualização tem um botão **Editar** (aparece ao passar o mouse). Ele abre
a aba **Diagramas**, um editor ao vivo: o código à esquerda (Monaco, `Ctrl+S` grava) e a prévia à
direita, redesenhada a cada tecla, com zoom e o erro de sintaxe na hora. Clicar num nó da prévia
seleciona o id dele no código. No **Editor** do documento, o botão **Diagrama** abre o bloco
` ```mermaid ` em que o cursor está (ou um novo) e **Aplicar no documento** devolve o código ao texto.

### Edição visual (arrastar e soltar)

![Vista Visual de um diagrama de sequência, com colunas e mensagens para arrastar](assets/screenshots/diagrama-visual.png)

Acima da prévia, **Prévia | Visual** troca o lado direito por um editor visual do mesmo código, no
espírito do Mermaid Live Editor e do draw.io. Não há segundo arquivo nem conversão: cada gesto vira
uma edição pequena no código (o `Ctrl+Z` do código desfaz), e o que se digita no código aparece no
visual. Só a linha tocada é reescrita, então comentários, `classDef`, `style`, `click` e o que o
visual não entende ficam como estavam (um aviso diz quais linhas ficam só no código). A vista
escolhida fica lembrada.

- **Fluxogramas** (`flowchart`, `graph`): um canvas. Arraste uma forma da barra (processo,
  arredondado, início/fim, decisão, banco de dados, subprocesso, entrada/saída) para o canvas para
  criar o nó; puxe da alça de um nó e solte em outro para ligar; arraste a ponta de uma ligação para
  religar. Com um nó escolhido, a barra muda o texto e a forma; com uma ligação, o texto e o estilo
  (contínua, tracejada, grossa). `Delete` exclui o que está escolhido (com as ligações, o `style` e o
  `click` do nó, e os índices do `linkStyle` renumerados), o duplo clique renomeia e o seletor de
  direção reescreve o cabeçalho (`flowchart LR`, `TB`...). As posições arrastadas servem só para
  organizar durante a sessão; o desenho final é o do Mermaid (**Reorganizar** volta ao automático).
  Cada `subgraph` aparece como um quadro em volta dos nós dele: **Subgrafo** cria um, arrastar um nó
  para dentro ou para fora do quadro muda o subgrafo dele (o seletor **Subgrafo do nó** faz o mesmo,
  com **Novo subgrafo…**), arrastar o quadro leva os nós juntos, e com o quadro escolhido a barra
  muda o título ou **Desfaz o subgrafo** (as linhas de dentro ficam). O nó fica no subgrafo como o
  Mermaid decide (o primeiro que fecha citando o nó); para pôr, entra uma linha com o id no subgrafo,
  e para tirar, a cadeia que o cita sobe inteira, com quem estava nela mantido onde estava.
- **Diagramas de sequência**: uma coluna por participante e uma linha por mensagem. Arraste o ponto
  de uma coluna até outra para criar a mensagem, arraste uma coluna para reordenar os participantes
  (as declarações vão para o topo, na ordem nova) e arraste uma mensagem para mudar a posição dela.
  Com uma mensagem escolhida, a barra muda remetente, seta, destinatário e texto; **Participante**
  cria um. Os blocos (`loop`, `alt`, `opt`, `par`, `critical`, `break` e o `rect` colorido) aparecem
  como molduras em volta das mensagens, com uma faixa por ramo (`else`, `and`, `option`): **Envolver
  em bloco…** põe a mensagem escolhida num bloco (Shift+clique em outra escolhe o trecho; um bloco
  cortado ao meio entra inteiro), arrastar uma mensagem para o cabeçalho ou para um ramo leva ela
  para dentro, e com o bloco escolhido a barra troca o tipo e o texto, cria um **Ramo** e **Desfaz o
  bloco** (as mensagens ficam). Notas ficam no código.
- **Diagramas de estados** (`stateDiagram-v2`): o mesmo canvas do fluxograma. A paleta cria estado,
  escolha (`<<choice>>`), fork e join; o início e o fim (`[*]`) aparecem como ponto e alvo, e com um
  estado escolhido **Ligar ao início** e **Ligar ao fim** criam a transição. Puxar da alça cria a
  transição, o texto dela vai pela barra, renomear grava `state "Nome" as Id` (ou a descrição que já
  existia) e o seletor muda o tipo. Estados compostos (`state X { }`) aparecem como quadros, com o
  início e o fim de cada um. **Estado composto** cria um, soltar uma forma da paleta num quadro cria
  o estado dentro dele, arrastar um estado para dentro ou para fora do quadro (ou o seletor **Estado
  composto do estado**) muda o lugar dele, e com o quadro escolhido a barra muda o título ou **Desfaz
  o estado composto** (os estados de dentro sobem um nível; o início e o fim dele saem, e o estado
  que só aparecia neles fica declarado). Mover um estado leva todas as linhas que o citam: a
  declaração entra no bloco, a transição com um estado de fora vai para depois do bloco (assim o
  Mermaid continua pondo o estado dentro dele) e a transição com o início ou o fim do composto que ele
  deixa sai.
- **Diagramas de arquitetura** (`architecture-beta`): o mesmo canvas, com o ícone e o título de cada
  serviço. A paleta cria servidor, banco de dados, disco, nuvem, internet ou junção (solta num quadro
  de grupo, nasce no grupo), e o seletor troca o ícone (ícone de pacote, como `logos:aws-s3`, fica
  como está). Cada serviço tem uma alça em cada lado: puxar da direita de um até a esquerda de outro
  grava `a:R -- L:b`, e mudar a ponta da ligação troca o lado. Com a ligação escolhida, a barra muda o
  texto (`-[texto]-`) e as setas (sem, no fim, no começo ou nas duas pontas). Os grupos (`group
  x(cloud)[Título]` com `in`) aparecem como quadros: **Grupo** cria um, o seletor ou o arrastar põe
  serviço, junção ou grupo dentro de outro, e **Desfazer grupo** passa o que estava nele para o grupo
  de fora. O Mermaid quer o grupo declarado antes do que está `in` nele e as duas pontas antes da
  ligação: quando uma edição quebra essa ordem, a linha desce, e o `{group}` que não vale mais (as
  duas pontas no mesmo grupo, ou serviço sem grupo) sai; excluir um serviço tira ele das linhas
  `align`.

Os outros tipos (C4, classes, ER, Gantt...) seguem com o código, a paleta e a prévia.

A paleta tem duas abas:

- **Blocos**: nós, ligações e grupos de fluxograma, sequência, C4, arquitetura, classes, estados e
  ER. Um clique insere no cursor; arrastar para o código insere onde o bloco cair. Os grupos do tipo
  do diagrama aberto vêm primeiro. Em **Grade** (o padrão), cada bloco aparece desenhado numa
  miniatura, para ver a forma antes de inserir; **Em lista** mostra só os nomes. A escolha fica
  guardada.
- **Ícones**: o pacote `vv` (servidor, banco, fila, gateway, usuário, nuvem e outros, desenhados a
  partir do Lucide) e os pacotes dos plugins. Um clique insere o nome `prefixo:nome`, que vale em
  `architecture-beta` (`service api(vv:servidor)[API]`) e em nós de fluxograma
  (`api@{ icon: "vv:servidor", label: "API" }`).

**Modelo…** começa um diagrama inteiro (fluxograma, sequência, C4 de contexto e de contêineres,
arquitetura com ícones, classes, estados, ER, Gantt, mapa mental e linha do tempo).

Onde o diagrama é gravado:

| Origem | Salvar |
| --- | --- |
| Bloco ` ```mermaid ` de um `.md` do workspace | Troca só o miolo do bloco, na mesma linha. |
| `{{> diagram docs/diagramas/x.mmd}}` | Regrava o `.mmd`. |
| Diagrama gerado do projeto (mapa, fluxos, sequência de endpoint) | Não tem arquivo: **Salvar como .mmd…** cria um em `docs/diagramas/` e copia a diretiva `{{> diagram ...}}` para colar no documento. |

Se o arquivo mudou desde que o diagrama foi aberto (outra pessoa, o Git, a IA), o editor recusa a
gravação e pede para abrir de novo, em vez de sobrescrever. **Abrir .mmd…** lista os diagramas do
projeto; **Copiar Markdown** e **Copiar SVG** levam o diagrama para fora.

A **caneta** na barra da prévia transforma a prévia numa camada de desenho por cima do diagrama,
como riscar um quadro numa reunião: caneta, marca-texto, seis cores, duas espessuras, borracha
(clique num traço), desfazer e limpar. Os traços entram no código do diagrama numa linha de
comentário que o Mermaid ignora (`%% vvpost-desenho [...]`), nas coordenadas do diagrama: salvar o
diagrama salva o desenho, `Ctrl+Z` no código desfaz, e ele aparece onde o app desenha o diagrama
(prévia, PDF, imagens exportadas). Com a caneta ligada, `Ctrl+Z` desfaz o último traço,
`Ctrl+Shift+Z` (ou `Ctrl+Y`) refaz, `Delete` limpa e `Esc` desliga a caneta; com o foco no código,
as teclas continuam sendo do editor. Para sobrar espaço para ver e desenhar em telas pequenas, as
setas na borda da paleta e do código recolhem cada painel, deixando uma faixa fina para abrir de
volta; os atalhos são `Ctrl+B` (paleta) e
`Ctrl+J` (código), e a escolha fica lembrada. **Exportar** grava o
diagrama em PNG (1×, 2× ou 3×) ou SVG, no tema claro ou escuro, com a cor de fundo escolhida ou
fundo transparente.

## Níveis do C4 pelo código

O `{{> c4}}` desenha o contexto pelo catálogo. Os dois níveis de baixo saem do código do repositório, lido sem rodar
nada, e também são montados a cada vez:

```markdown
{{> c4 containers}}
{{> c4 components src/Api/Features}}
```

- **Contêineres** (`conteineres`, `containers`): cada serviço do `compose.yaml` (ou `docker-compose.yml`) na raiz e
  cada pasta com `Dockerfile` que o compose não constrói é um contêiner, com a tecnologia pelas imagens do `FROM`. O
  serviço com imagem de banco (Postgres, MySQL, SQL Server, Oracle, MongoDB, Redis...) ou de fila (RabbitMQ, Kafka,
  NATS...) vira `ContainerDb` ou `ContainerQueue`; o banco que o código usa e as filas que ele consome entram pelos
  [fatos do backend](#fatos-do-backend), e o conector de banco dá o nome e as tabelas. Cada contêiner diz a API do
  catálogo que expõe (o conector com rotas no código, e os da mesma família ou da mesma URL base), as rotas e as
  tarefas em segundo plano; cada API de fora sai ligada a quem a chama no código (`depends_on` liga os serviços).
  Sem compose nem Dockerfile, o projeto é um contêiner só, que chama as APIs do catálogo.
  A infraestrutura como código entra também: a função (Lambda, Azure Functions), o App Service, o ECS e o Cloud Run
  viram contêineres (a função do SAM com a pasta do `CodeUri`), o API Gateway e o API Management encaminham para quem
  os cita, e o banco (RDS, DynamoDB, Postgres do Azure), o armazenamento (S3, Storage) e a fila (SQS, SNS, Service
  Bus) ligam-se a quem os referencia no Terraform (`aws_db_instance.banco.endpoint`) ou no template (`!Ref`,
  `!GetAtt`). Com uma aplicação só no código e uma só na infraestrutura, as duas são o mesmo contêiner.
- **Componentes** (`componentes <pasta>`, `components <folder>`): cada área da pasta (as mesmas do `{{> codemap}}`)
  é um componente, com os arquivos, as rotas, as tabelas e as tarefas dela. A seta "Usa" vem dos `using`, `import`
  e `require` que citam outra área; a área que quase todas usam (contas, permissões) diz "usada por N áreas" em vez
  de uma seta de cada. As tabelas ligam a área ao banco, as filas à fila, e a chamada HTTP casada com um conector à
  API de fora.

Um diagrama escrito à mão continua valendo para o que o código não diz (pessoas, fronteiras de time, sistemas sem
conector), e o lint abaixo confere com o catálogo.

## Diagramas C4 que não envelhecem

Um diagrama gerado (`{{> map}}`, `{{> c4}}`, `{{> flows}}`) sai do catálogo a cada montagem e nunca
fica velho. Um C4 escrito à mão diz mais (pessoas, bancos, filas, fronteiras do time), mas envelhece
calado: o serviço novo não entra, o que saiu continua lá e nenhuma referência quebra. Para isso, o
lint compara cada diagrama C4 (`C4Context`, `C4Container`, `C4Component`, `C4Dynamic`,
`C4Deployment`) de `docs/`, em bloco ` ```mermaid ` ou em `.mmd`, com o catálogo. Um fluxograma
(`flowchart`, `graph`) ou um `architecture-beta` entra também quando tem alguma anotação
`%% vvpost:` (é assim que o time diz que aquele diagrama é de arquitetura): os nós, os `subgraph`
e os `service`/`group` são os elementos, e as setas, as relações.

Na prévia, no PDF e nas imagens exportadas pelo app, as linhas de um C4 passam por trás das caixas e
contornam as que não são delas, e cada rótulo vai para um trecho livre da própria linha, sobre uma
plaquinha de fundo: nenhuma linha cruza um texto.

Cada elemento do diagrama é ligado a um conector ou fluxo pelo nome (o alias ou o rótulo igual ao
nome ou ao id, com ou sem a versão) ou por uma anotação, que o Mermaid trata como comentário:

```mermaid
C4Container
  title Contêineres
  %% vvpost:cover connectors
  Person(cliente, "Cliente")
  System_Boundary(loja, "Loja") {
    Container(pedidos, "Pedidos", "Node")
    Container(gw, "API Gateway", "Kong")
  }
  System_Ext(frete, "Transportadora")
  Rel(cliente, gw, "Compra", "HTTPS")
  Rel(gw, pedidos, "Encaminha")
  %% vvpost:bind frete connector:connector.frete.v1
  %% vvpost:ignore connector:connector.debug
```

| Anotação | O que faz |
| --- | --- |
| `%% vvpost:bind <alias> connector:<id>` (ou `flow:<id>`, vários por linha) | Liga o elemento ao item do catálogo. Ligado a um conector-base sem endpoints, o elemento representa a família inteira. Elemento com anotação não é ligado pelo nome. |
| `%% vvpost:cover connectors flows` | Este diagrama precisa mostrar todos os conectores (ou fluxos) do projeto. Sem nenhum `cover`, basta que cada conector apareça em algum diagrama de arquitetura. |
| `%% vvpost:ignore connector:<id>` | Fica fora de propósito. |

O que o lint acusa (regras do `vvpost:recommended`, com a severidade trocável no
[ruleset do time](lint.pt-BR.md#ruleset-do-time)):

| Regra | Nível | Quando |
| --- | --- | --- |
| `c4-binding-unknown` | erro | Anotação liga a um conector ou fluxo que não existe mais, a um alias que não está no diagrama, ou não dá para ler. |
| `c4-connector-missing` | aviso | Conector do projeto com endpoint que nenhum C4 mostra (ou o diagrama com `cover connectors`). O `hint` traz o `System_Ext(...)` e a anotação prontos. |
| `c4-flow-missing` | aviso | Fluxo que o diagrama com `cover flows` não mostra. |
| `c4-relation-missing` | aviso | Elemento de um fluxo sem relação (`Rel`, direta ou pela fronteira) com um conector que o fluxo chama e que está no diagrama. |
| `c4-relation-stale` | info | Relação de um fluxo com um conector que ele não chama mais. |
| `c4-relation-unknown-element` | erro | `Rel` com um alias que o diagrama não declara. |
| `c4-syntax` | erro | Linha de macro do C4 que não fecha o parêntese: o Mermaid junta a linha seguinte nela sem dar erro. |
| `doc-image-missing` | erro | Página que cita uma imagem local que não existe. |
| `c4-element-ambiguous` | dica | Elemento com o nome de mais de um item do catálogo: diga qual com `vvpost:bind`. |
| `doc-stale-since-change` | info | Num repositório Git, página com diagrama ligado ao catálogo, ou ADR, cujo conector ou fluxo mudou de estrutura (endpoint novo ou removido, `baseUrl`, `basePath`, auth, herança, o que o fluxo chama) depois do último commit da página. A mensagem diz o que mudou. Página com mudança ainda não commitada conta como revista; depois de revisar, qualquer mudança commitada na página (por exemplo `<!-- vvpost:revisado 2026-10-26 -->`) tira o aviso. |
| `doc-code-map` | aviso | Cópia do mapa do código (as linhas `- <Área>: ` logo abaixo de `<!-- vvpost:codemap <pasta> -->`) numa página ou no `AGENTS.md`/`CLAUDE.md` da raiz do repositório com área ou arquivo que o código não tem mais, ou sem os que ele tem. O hint traz a linha certa. |
| `doc-fact-missing` | erro | Citação de fato do backend (`` `table:x` ``, `` `config:x` ``...) que o código não tem mais. O hint traz o nome parecido que existe. |
| `code-integration-uncataloged` | info | Integração HTTP do código (cliente tipado ou host escrito) que nenhum conector do catálogo descreve ([integrações externas](#integrações-externas)). |
| `code-flag-unread` | aviso | Feature flag que a configuração define e o código não lê mais ([feature flags](#feature-flags)). |
| `code-metric-missing` | aviso | Alerta ou dashboard que consulta uma métrica do serviço que o código não emite mais ([observabilidade](#observabilidade)). |
| `code-vvcloud-no-otel` | aviso | App no VVCloud sem o SDK do OpenTelemetry com o exportador OTLP: os sinais das rotas não abrem ([observabilidade](#observabilidade)). |
| `backend-invalid` | error | Contrato do backend inválido: JSON, esquema ou attributes do tipo ([contrato do backend](#contrato-do-backend)). |
| `backend-stale` | error | Objeto do contrato gravado do código (`origin: extracted`) que o código não tem mais. |
| `backend-drift` | warn | Atributo extraído do contrato que difere do código. |
| `backend-link-missing` | warn | Ligação de um objeto do contrato com um objeto que não existe. |
| `backend-undeclared` | warn | Com `strict: true`, objeto do código que o contrato não declara. |
| `code-queue-unpaired` | aviso | Fila consumida no código sem quem publique nela (quando o repositório tem algum produtor), ou fila da IaC que nenhum código publica nem consome. |
| `code-publish-unconsumed` | info | Canal em que o código publica sem consumidor nem recurso da IaC no repositório: confira o nome, ou cite `` `publish:x` `` na página da integração com o outro serviço. |
| `code-route-unprotected` | aviso | Rota que não exige login nem política no código (nem pelo grupo, pela `FallbackPolicy` ou por um marcador de `facts.access`) e que o catálogo não marca como pública (`requiresAuth: false`). |
| `code-route-auth-mismatch` | aviso | O `requiresAuth` do endpoint diz o contrário da rota: exige credencial e a rota é anônima, ou é público e a rota exige login ou política. |
| `code-error-uncataloged` | aviso | Código de erro que o código devolve (`error:X`) e que nenhum exemplo de resposta do catálogo, descrição ou página cita. Só quando o catálogo já tem exemplo de resposta de erro. |
| `db-table-missing` | aviso | Tabela que o modelo do código mapeia e que nenhum schema guardado em `databases/` tem: falta a migration no banco, ou o schema guardado está velho. |
| `db-table-unmapped` | info | Tabela do banco (pelo schema guardado) sem entidade no código; as tabelas das ferramentas de migration ficam de fora. Só com tabela no código. |
| `db-column-drift` | aviso | Coluna do modelo do EF Core (o snapshot das migrations) que o banco não tem, ou tem com outro tipo. |
| `db-snapshot-stale` | aviso | O schema guardado de um banco é mais velho que a migration mais nova do código (pela tabela de migrations do banco): aplique e atualize o schema. |
| `doc-fact-copied` | info | Nome de tabela, chave de configuração, fila, job ou permissão do código escrito à mão em código inline: a citação (`` `permission:x` ``) fica conferida. |
| `doc-widget-network` | aviso | Bloco vivo (` ```widget ` ou `docs/widgets/*.html`) que busca algo na rede (CDN, `fetch`, imagem de fora): a CSP do bloco corta, e ele quebraria em silêncio ([blocos vivos](#blocos-vivos)). |
| `doc-syntax-deprecated` | aviso | Sintaxe antiga em português (`{{> eventos}}`, `{{> acesso}}`, `{{> c4 conteineres}}`, `tipo:`, `herda:`, `ordem=`...) com a linha em inglês pronta; o `vvpost lint --fix` reescreve ([sintaxe em inglês](#sintaxe-em-inglês)). |
| `doc-extends-orphan` | aviso | Seção com `{#id}` numa página com `extends:` que reescreve uma seção que a base não tem mais. |
| `doc-extends-broken` | erro | Base (`extends:`) que não existe ou fecha um ciclo. |
| `doc-template-unfilled` | aviso | Seção que a página-base exige (`requires:` no cabeçalho dela) e que a página que herda deixou com o texto da base, ou não tem. |
| `doc-type-unknown` | aviso | `type: <plugin>/<id>` que nenhum plugin ligado traz, ou `type: <id>` que dois trazem. |
| `doc-type-figures` | aviso | Página de um tipo de plugin com menos figuras de uma vista (`{{> figura vista=...}}`) do que o tipo pede. |
| `doc-supersedes` | aviso | Página substituída cujo status não diz isso. |
| `doc-supersedes-missing` | erro | Um `supersedes:` com id ou caminho que nenhuma página tem. |
| `doc-proposal-pending` | info | Uma [proposta](#mudança-proposta-antes-do-código) aberta com algo do `affects:` que ainda não existe ou requisito sem prova: a lista do que falta. |
| `doc-proposal-done` | info | Uma proposta aceita com tudo o que previu já no projeto: marque `status: feita`. |
| `doc-affects-missing` | erro | Um item do `affects:` (conector, endpoint, fluxo ou fato do código) que o catálogo ou o código não tem mais. |
| `doc-req-unproven` | aviso | Um [requisito](#requisitos) (página com `type: requirement`) que nenhum cenário, caso de fluxo ou fluxo lista em `requirements`. |
| `doc-req-missing` | erro | Um `{{> req id}}` ou o `requirements` de um teste com um id que nenhuma página de requisito tem, ou o mesmo id em duas páginas. O hint traz o id parecido. |
| `doc-certified-changed` | aviso | Página, endpoint ou cenário [certificado](#certificação-o-que-uma-pessoa-revisou) que mudou depois: revise e certifique de novo (`vvpost certify <item>`). |
| `doc-certified-missing` | aviso | Item certificado em `vvpost.certified.json` que não existe mais no projeto. |
| `hint-doc-missing` | erro | Dica viva (`hints`, [tests.pt-BR.md](tests.pt-BR.md#dicas-vivas)) que aponta para uma página ou âncora que não existe. |
| `doc-translation-stale` | aviso | Tradução cuja página nativa mudou depois dela (o hash da marca `vvpost:translation-of` não bate mais). |
| `doc-translation-orphan` | aviso | Tradução (`pagina.<idioma>.md`) sem a página nativa ao lado. |
| `doc-page-outside` | aviso | Página de `docs/` que nada inclui a partir do documento-fonte (`{{> include}}`, `cell`, `extends`) e que o `vvpost.publish.json` não publica. Traduções e `docs/templates/` não contam. |
| `doc-unknown-reference` | erro | Em qualquer página (ADRs também), uma citação em código inline que não existe mais: `` `conector/endpoint` `` ou `` `conector/endpoint/cenário` `` de um conector que existe, ou um id com o prefixo dos ids do projeto (`connector.x`) que nenhum conector ou fluxo tem. As diretivas `{{> ...}}` o `vvpost validate` já confere. |

O achado aponta para a linha do diagrama ou da página: no app, o painel **Lint** abre o arquivo;
no CI, `vvpost lint` reprova o C4 que liga a algo removido (e, com `--fail-on warn`, o conector novo
que ficou de fora); pelo MCP, a escrita que cria um conector já devolve em `lint.new` que o C4 não o
mostra, com o trecho de Mermaid para acrescentar.

### Correção automática

O que é estrutural o VVPost corrige sozinho, na sintaxe de cada diagrama: acrescenta o elemento e o
`%% vvpost:bind` do conector (ou fluxo) que falta, já com as relações dos fluxos do diagrama que o
chamam; acrescenta a relação que um fluxo faz e o diagrama não mostra; tira o elemento ligado a algo
que não existe mais, com as relações dele; tira a relação que o fluxo não faz mais e a anotação que
sobrou. Rótulos, descrições e o texto em volta ficam para quem revisa.

| Onde | Como |
| --- | --- |
| App | Botão **Corrigir os diagramas** no painel **Lint** (aparece quando há o que corrigir): mostra as linhas que saem e entram e grava ao confirmar. |
| CLI | `vvpost lint --fix`: corrige, lista os arquivos em `corrigido: ...` e roda o lint. |
| MCP | `fix_diagrams`: sem `apply`, o plano; com `apply: true`, grava (filtros `codes` e `file`). |

## Documentação em mais de um idioma

Uma página pode ter traduções ao lado: `docs/pagina.md` é a página no idioma nativo do projeto e
`docs/pagina.<idioma>.md` é a tradução (`guia.en.md`, `guia.pt-BR.md`; código BCP 47, sem diferenciar
maiúsculas). Vale também para o documento do projeto (`docs/projeto.en.md`), os diagramas
(`contexto.en.mmd`) e a documentação escrita do conector (`x.connector.vvpost.en.md`). O idioma
nativo é o `language` do `vvpost.docs.json` (`pt-BR` quando não tem). Sem nenhum arquivo traduzido,
nada muda: o projeto é de um idioma só. O texto que o VVPost escreve no documento (títulos como
Sumário e Parâmetros de rota, rótulos das tabelas, notas dos diagramas e a moldura do site exportado)
segue o idioma do documento: português para `pt-BR` e inglês para `en` e qualquer outro idioma.

Montar noutro idioma troca cada página incluída e cada diagrama pela tradução, quando ela existe; o
que não tem tradução entra no idioma nativo, e a montagem lista o que ficou. A tradução guarda na
primeira linha a marca `<!-- vvpost:translation-of <hash> -->`, com o hash da página nativa de onde
ela saiu (o Markdown não mostra; no diagrama é o comentário do Mermaid
`%% vvpost:translation-of <hash>`), e o lint `doc-translation-stale` avisa quando a nativa muda depois.

No app:

- **Explorador.** As traduções ficam dentro da página nativa, como o aninhamento de arquivos do VS
  Code: `guia.md` mostra os códigos das traduções, e a seta lista `guia.en.md` e as outras. O clique
  na página abre a tradução no idioma da interface, quando existe; senão, a original. A tradução que
  ficou para trás mostra **desatualizada**. **Traduzir para…**, no menu de contexto, pede o código do
  idioma e cria a tradução ao lado, com o texto original para traduzir no lugar.
- **Aba da página.** Uma página com traduções mostra a troca de idioma, que abre a mesma página no
  outro idioma. Na tradução desatualizada, uma faixa oferece **Abrir a original** e, depois de
  conferir o texto, **Marcar como em dia** (grava o hash da original de agora). No terminal,
  `vvpost docs translated <tradução.md>...` faz o mesmo.
- **Visualizar.** Quando alguma página tem tradução, a troca de idioma escolhe o idioma do documento
  inteiro. Abre no idioma da interface quando há tradução; o selo conta as páginas que entraram no
  idioma original. **Salvar PDF** e **Salvar .md** sugerem o nome com o idioma
  (`documentacao.en.pdf`).
- **Exportar e site.** O `export_docs` e o PDF exportado gravam um arquivo por idioma
  (`docs.en.pdf`), e o site (`vvpost docs export`) sai com o nativo na raiz e cada tradução em
  `/<idioma>/`, com o seletor de idioma no cabeçalho e o `hreflang` em cada página.
- **MCP.** `write_docs_page { file: "docs/guia.md", lang: "en" }` grava a tradução já em dia;
  `get_docs_project` lista as traduções e as desatualizadas, e gravar a página nativa devolve
  `staleTranslations` ([MCP](mcp.pt-BR.md)).

## Modelos de documentação

| Modelo | Para quê |
| --- | --- |
| `api-guide` | Guia de API: visão geral, autenticação, ambientes, referência. |
| `c4` | Arquitetura C4: contexto (`{{> c4}}`), contêineres (`{{> c4 containers}}`) e componentes, montados do catálogo e do código. |
| `arc42` | As 12 seções do arc42; 9 montadas do projeto: contexto (`{{> c4}}`), blocos, execução, implantação e as páginas de conceito, ADR e requisito listadas pelo `{{> pages}}`. |
| `diataxis` | Tutoriais, guias práticos, referência e explicação; cada quadrante lista as páginas pelo `type:` (`tutorial`, `guide`, `explanation`). |
| `adr` | Registro de decisões de arquitetura, com o índice das páginas `type: adr`. |

Aplicar um modelo troca o texto e o formato, mantendo título, subtítulo, organização, versão,
logo e o arquivo da fonte. Modelos do projeto ficam em `docs/templates/` e vão para o Git; os
pessoais ficam na pasta do usuário.

## Design próprio e Página paginada

Para um documento diagramado página a página (um manual de usuário, uma ficha técnica), o modelo ganha `design`:

```json
"design": {
  "css": "design/tema.css",
  "fonts": [{ "family": "Russo One", "file": "design/fontes/RussoOne-Regular.ttf" }],
  "cover": "design/capa.html",
  "frame": "design/pagina.html",
  "icons": "design/icones"
}
```

- `css`: a folha de estilo do documento. Sem `@import`, sem `url()` e sem HTML; a página não tem rede.
- `fonts`: as fontes empacotadas (`.woff2`, `.woff`, `.ttf`, `.otf`, até 2 MB cada), embutidas na página.
- `cover`: a capa em HTML, com `{{title}}`, `{{subtitle}}`, `{{version}}`, `{{date}}`, os campos do cabeçalho do
  documento (`capa-titulo: ...` entra em `{{capa.titulo}}`), `{{campo|padrão}}`, `{{#campo}}...{{/campo}}` (só com o
  campo preenchido) e `{{> figura vista=lado cotas=...}}` (a figura: a imagem pronta do campo `figura-lado`, com as
  cotas de `figura-lado-cotas`, ou a gerada pelo renderer do documento; veja abaixo).
- `frame`: a moldura de cada página, com `{{conteudo}}`, `{{secao}}` e `{{page}}`.
- `icons`: a pasta de ícones `.svg`, usados no texto como `:icone[nome]`.

Os caminhos do design são relativos ao workspace; com `/` na frente, do Compartilhado; com `plugin:<id>/` na frente,
da pasta que um plugin traz em `contributes.docFiles` ([plugins.pt-BR.md](plugins.pt-BR.md)). Assim o mesmo modelo de
manual vale em vários repositórios sem cópia: `"css": "plugin:meu-kit/tema.css"`. Só vale com o plugin instalado e
ligado; sem ele, o editor mostra o erro no log e o PDF não sai. O mesmo prefixo vale na página:
`extends: plugin:meu-kit/modelos/manual.md`, `{{> include plugin:meu-kit/trechos/garantia.md}}` e
`{{> widget plugin:meu-kit/widgets/previa.html}}`; a Origem das seções mostra o que veio do plugin.

**Figuras geradas.** Com `figuras: <plugin>/<renderer>` no cabeçalho do documento, o `{{> figura ...}}` sem imagem
pronta vem do renderer de um plugin ligado (`contributes.renderers`, [plugins.pt-BR.md](plugins.pt-BR.md)), que recebe os
atributos da diretiva e os campos do cabeçalho. Com a ferramenta OpenSCAD, `modelo: montagem.scad` e
`{{> figura vista=lado estilo=traco cotas=comprimento,altura}}` põem na capa o contorno do modelo em traço, vetorial,
com as cotas do envelope. A figura fica guardada nos dados do app pelo hash do pedido e é refeita só quando um arquivo
que o renderer leu (o `.scad` e os que ele inclui) ou a versão do plugin muda; a primeira vez pode levar o tempo de montar
a imagem da ferramenta. O que falha aparece no log do editor, e a figura sai vazia.

Com design, o documento-fonte é escrito em páginas e nos blocos do design:

| Markdown | HTML |
| --- | --- |
| `::: pagina {secao="Operação"}` ... `:::` | uma página (`section.page`) com a moldura |
| `::: nome` ... `:::` (mais `:` para o de fora) | `div.nome`; só com texto dentro, sem parágrafo |
| `{.classe chave="valor"}` na linha antes do bloco | os atributos no bloco seguinte (`eyebrow="..."` no título põe a linha pequena acima) |
| `:span[texto]{.classe}`, `:sig[PERIGO]{.danger}`, `:icone[olho]` | o elemento em linha |
| `\| Peso {th} \|` | célula de cabeçalho (`{.classe}` no fim da célula vai para ela) |
| ` ```chamadas ` com `imagem: 2400x700`, `"1": [x%, y%, dx%, dy%]` e `seta1: {d, classe, ponta, id, cor}` | os números e as setas sobre a figura |
| `{{> sumario}}` | o sumário pelos títulos `{.big}` das páginas, com o número da página |

O editor ganha a prévia **Página paginada**: o mesmo documento de impressão que o PDF imprime (mesma folha de estilo,
fontes, quebras e imagens), página por página. O teste de paridade (`test/docs-design-paridade.test.ts`) abre o
documento na tela e impresso e confere que cada texto do PDF está no mesmo lugar da tela.

## Pela IA (MCP)

O servidor MCP orienta a IA a documentar no VVPost em vez de criar `.md` soltos: as instruções do
`initialize` dizem isso, o resource `vvpost://docs/guia` traz o guia completo e
`vvpost://docs/modelos` os modelos, e os prompts `documentar_projeto`, `documentar_conector` e
`aplicar_template` trazem o passo a passo. As ferramentas são `get_docs_project`,
`save_docs_project`, `write_docs_page`, `save_docs_template`, `generate_docs` e `export_docs`, que
grava o PDF no padrão do modelo e, com `pages`, devolve as páginas que a IA quer conferir como imagem no
tamanho real da página, texto ou HTML, em vez de um print do navegador ([mcp.md](mcp.pt-BR.md#documentação-do-projeto)).

Cada escrita pela IA devolve o documento montado, com os diagnósticos, as diretivas que a mudança
quebrou (um `{{> endpoint ...}}` de um conector apagado, por exemplo) e os PDFs exportados que
ficaram desatualizados. `find_references` mostra onde um nome aparece nas páginas, nos diagramas e
no documento, para renomear ou apagar sem deixar sobras, e `replace_references` faz a troca no
catálogo e nas páginas num lote só.

### Documentação que acompanha o código

Para que a documentação mude junto com o código, a regra do VVPost precisa estar no arquivo de
instruções do repositório de código. `install_agent_rules` (pelo próprio agente) ou
`vvpost docs agents --out CLAUDE.md` (ou `AGENTS.md`) acrescenta um trecho curto, uma vez só, que
aponta para o workspace e o projeto. Com ele, ao mudar o código, o agente atualiza o catálogo e
as páginas e os diagramas afetados e gera o PDF de novo
([código e documentação juntos](mcp.pt-BR.md#código-e-documentação-juntos)).

### Sync pelo diff do código

O backend é mais que endpoints: tabelas, filas, jobs, variáveis de configuração, permissões, dependências e
módulos também aparecem nas páginas e nos diagramas. O sync pelo diff lê o que mudou no código desde o último
sync concluído (`git diff` contra a base gravada em `.vvpost/docs-base`, ou o `HEAD`, mais os arquivos novos),
tira os fatos de cada arquivo antes e depois e:

- **troca sozinho** o nome que mudou em toda página `.md` e diagrama `.mmd` do workspace (e no `AGENTS.md`,
  `CLAUDE.md` e `README.md` da raiz) que o cita. Numa rota, os nomes dos parâmetros da página ficam
  (`GET /pedidos/{id}` vira `GET /encomendas/{id}`);
- **devolve só o que sobrou**, com o arquivo e a linha: a página que cita algo que saiu do código, a rota nova
  fora do catálogo, a chamada para fora que nenhum conector descreve, o endpoint do catálogo com o caminho de
  antes, o fato novo que nenhuma página cita (o pacote novo só quando é de produção: o de `devDependencies` ou
  `testImplementation` não pede página), a versão de um pacote que a página cita.

Rotas, chamadas HTTP, dependências dos manifestos (package.json, requirements, csproj, pom, go.mod, Gradle,
pyproject) e módulos (a pasta de código nova ou que sumiu) vêm do VVPost; os outros tipos entram pelas fontes de
fatos dos plugins, com um id estável (uma tabela renomeada por migration é a mesma tabela). Testes, pastas geradas
e o próprio workspace ficam de fora. Nada roda o código nem chama um modelo de IA.

O que não tem padrão de framework (o roteador feito à mão, o mapa de consumidores, a lista de jobs, o objeto de
papéis, o campo de um DTO, o código de erro) o sync confere pelo outro lado, sem saber a linguagem: os nomes que
as páginas e o catálogo citam. São quatro regras sobre as linhas do diff, iguais em C#, Java, Python, Go, Node ou
qualquer outra:

| Tipo | Quando acusa |
| --- | --- |
| `path` | Um caminho de URL escrito como texto (`"/pedidos/{id}"`, `r"^/pedidos/([\w-]+)$"`) entrou num arquivo que já declara um caminho do catálogo com o mesmo começo, saiu do código e segue no catálogo, ou trocou de nome |
| `name` renomeado | Uma linha trocada por outra da mesma forma em que um nome citado deu lugar a outro (`"cep": x` vira `"cepEntrega": x`) |
| `name` que saiu | Um nome citado estava num arquivo que mudou e não está mais em arquivo de código nenhum (o header `X-Api-Key`) |
| `name` novo | Uma linha nova ao lado de uma que já existia e tem a mesma forma, com um nome que a página descreve como item (primeira coluna de tabela, começo de item de lista, campo do catálogo) e outro que ninguém cita (`["estoquista"] = ...` abaixo de `["atendente"] = ...`) |

Ficam de fora a variável local (o nome trocado em todo o arquivo e que segue em outro, ou atribuído com `=`), o
comentário, a frase entre aspas, o arquivo gerado, as migrations, o `AGENTS.md` e o `CLAUDE.md` (que citam padrões
de código, não o sistema) e as decisões (ADRs, que registram o que valia na época).

É a mesma lista nos três lugares: `vvpost sync` no terminal (sem opção; `--code` só isso), `sync_code` pelo MCP
(uma chamada depois de mudar o código) e o achado `doc-code-pending` no lint, que o app mostra no painel do
lint sem trocar nada; a seção Código e páginas da aba Backend troca e marca em dia. Com o pendente resolvido e o código commitado, `vvpost sync --done` (ou
`sync_code { done: true }`) marca a documentação em dia, e a próxima comparação parte dali; versionar
`.vvpost/docs-base` divide essa base com o time.

#### Documentação num repositório separado do código

Quando a documentação mora num repositório só dela, diga no `vvpost.docs.json` onde está o código:

```json
{ "code": { "root": "../meu-backend" } }
```

O caminho é relativo ao workspace (ou absoluto) e aponta o clone do repositório do código; uma pasta dentro dele
conta como o repositório inteiro. Com ele, o sync pelo diff compara o Git do código (a base em
`.vvpost/docs-base` passa a ser um commit do código) e troca os nomes nas páginas do repositório da documentação,
sem gravar nada no do código. As citações (`table:x`, `dependency:x`), o contrato do backend (`vvpost backend`),
o `{{> codemap}}`, o `{{> facts}}`, o lint e o comando que regenera a spec (`source.command`, que roda na raiz do
código) leem o código ali. Nos achados, o lugar no código é relativo ao repositório do código e a citação,
relativa ao da documentação. No CI do repositório da documentação, clone o do código no mesmo caminho antes do
`vvpost sync --code --check`.

## Pelo terminal

```bash
vvpost docs init --template c4 --title "Plataforma de Pagamentos"
vvpost docs templates
vvpost docs types
vvpost docs --strict --out build/documentacao.md
vvpost docs agents --out AGENTS.md
```

## Arquivos do repositório

O projeto também pode escrever os `.md` do próprio repositório: o README, os guias de `docs/`, os
READMEs dos pacotes. Cada um tem a fonte no projeto e sai gerado, então as tabelas, os números e os
diagramas vêm de um lugar só e os arquivos não divergem. O repositório do próprio VVPost funciona
assim: as páginas ficam em `vvpost/docs/repo/` e o `vvpost docs files` as grava de volta no
repositório.

```json
{
  "language": "en",
  "repository": { "pages": "docs/repo", "root": "..", "diagrams": "svg", "assets": "docs/assets/diagrams" }
}
```

| Campo | O que faz |
| --- | --- |
| `pages` | A pasta do workspace com as páginas-fonte, no mesmo desenho do repositório: `docs/repo/README.md` grava `README.md` e `docs/repo/docs/cli.md` grava `docs/cli.md`. Escreva os links como funcionam no repositório. |
| `root` | A raiz do repositório, relativa ao workspace (padrão `..`). Tem de conter o workspace. |
| `diagrams` | `svg` (padrão), `png` ou `code`: como os diagramas Mermaid saem. |
| `assets` | A pasta das imagens dos diagramas, relativa à raiz (padrão `docs/assets/diagrams`). O VVPost é dono dela: a imagem que as páginas não usam mais sai. |
| `banner` | Um comentário HTML na primeira linha de cada arquivo gerado dizendo onde está a fonte (padrão `true`; o GitHub não mostra). |

O README e os guias do próprio VVPost usam o `{{> value}}` no que um arquivo do repositório decide (a
versão do Node, a major do Electron, as metas de desempenho), então o texto muda junto com o arquivo, e o
`{{> table}}` na tabela do benchmark dos agentes, que o `bench/agentes/numeros.mjs --write` calcula dos resultados
brutos (o `npm run docs` roda antes).

Cada página é montada como foi escrita: uma página sem diretiva nem diagrama sai igual à fonte, byte a
byte, mais a linha de origem. As diretivas (`{{> include}}`, `{{> cell}}`, `{{> facts}}`,
`{{> codemap}}`...) entram no lugar, sem bloco de título, sumário nem numeração. Um bloco
```` ```mermaid ```` vira imagem (fundo branco, legível no tema escuro do GitHub) com o código numa
seção recolhida **Código do diagrama**; o nome da imagem leva o hash do código do diagrama, então o
mesmo diagrama é o mesmo arquivo e a tradução o reaproveita. Uma tradução (`README.pt-BR.md`) sai da
própria fonte, sem a marca de tradução. As citações de fato ficam como escritas (um guia mostra
`` `table:pedidos` `` como exemplo) e nada é mascarado, mas uma página com o valor de uma credencial
do cofre para a geração inteira.

```bash
vvpost docs files --workspace vvpost           # grava o que mudou e tira o que a fonte não gera mais
vvpost docs files --workspace vvpost --check   # só confere: sai com 1 e lista os arquivos fora de dia
vvpost docs files --workspace vvpost --adopt   # traz para a fonte a edição feita à mão num arquivo gerado (um merge)
```

Desenhar um diagrama novo precisa do executável do VVPost (o app instalado, ou o Electron do código-
fonte; `VVPOST_ELECTRON` troca). O `--check` não desenha nada: compara as páginas byte a byte e confere
que cada imagem com o nome esperado existe, então roda em qualquer lugar. A lista do que foi gerado
fica no `vvpost-files.json` da pasta das imagens, e é por ela que uma página apagada também sai do
repositório. O `--adopt` é para a transição e para os merges: o arquivo gerado editado à mão volta para a
fonte quando a página não tem diretiva nem diagrama (senão, sai na lista para editar à mão), e a tradução
editada junto com a página nativa fica com a marca de tradução em dia. No lint, as páginas-fonte não precisam entrar no documento do projeto
(`doc-page-outside`), e as imagens delas são procuradas a partir de onde o `.md` sai.

## Segredos

Tudo passa pelo Secret Sanitizer. Variáveis secretas aparecem só pelo nome, e gravar o modelo, a
fonte, uma página, um modelo ou um diagrama com o valor de uma credencial do workspace é recusado.

O texto é tratado como prosa: `Authorization: Bearer <token>` ou "o campo password: obrigatório"
num parágrafo ficam como estão. O que é mascarado, com o aviso de valores com cara de segredo, é o
valor de uma credencial do workspace, um formato conhecido (JWT, chave privada, tokens de
provedores) e o valor depois de um nome de credencial que parece uma (`Bearer abc123def456`,
`password: hunter2024`): uma palavra só, com letras e dígitos, que não é um marcador como `<token>`
ou `SUA_CHAVE`. Respostas, erros e logs que vão para a IA seguem a regra estrita.

### Artefatos do projeto

Em **Explorador → Artefatos**, use **+** ou peça ao agente um painel. Por exemplo, peça “Crie um artefato de pedidos por hora com a consulta salva orders_today do conector sales”. O agente consulta `get_docs_project`, cria `docs/artifacts/pedidos.html` com `write_docs_page` e pode reler com `get_source`. O arquivo acompanha o projeto no Git. Resultados carregados ficam na aba.

Este exemplo pressupõe que as três fontes já existem. Troque os IDs pelos do seu projeto ou remova as fontes e as linhas de código que não usar.

```html
<script type="application/json" id="vvpost-sources">
{
  "health": {"kind":"api","connector":"grafana","endpoint":"health","method":"GET"},
  "orders": {"kind":"query","connector":"sales","query":"orders_today","params":{}},
  "guide": {"kind":"docs","file":"docs/operations.md"}
}
</script>
<h1>Grafana</h1>
<output id="status"></output>
<pre id="orders"></pre>
<script>
  const { health, orders } = window.vvpost.data
  document.getElementById('status').textContent = health.status
  document.getElementById('orders').textContent = JSON.stringify(orders.rows, null, 2)
</script>
```

O painel abre sem consultar as fontes. Confira a lista e o ambiente antes de clicar em **Autorizar e executar**. A atualização por minuto é opcional para GET, HEAD e consultas salvas, com a aba ativa e visível. Revalide a configuração ao mudar de ambiente ou editar o painel.

- Declare até oito fontes. APIs usam endpoints salvos e aceitam `params.query`, `params.pathParams` e `params.body`. Leia `status` e `body`. Consultas usam o ID salvo e devolvem `columns` e `rows` na mesma ordem.
- A página composta fica em `guide.markdown`. Para executar um fluxo salvo, use `{"kind":"flow","flow":"health"}` e leia `outcome`, `nodes` e `cases`. Confira antes as operações do fluxo. Requisições e fluxos podem alterar sistemas externos.
- Para ferramentas permitidas, use `{"kind":"tool","name":"get_api_catalog","args":{}}`. Também há suporte a `get_schema`, `find_references`, `search_docs`, `validate_body` e comandos de leitura de plugins elegíveis.
- Mantenha credenciais no conector. Use CSS e JS no próprio arquivo e mostre valores com `textContent`. O script recebe dados filtrados, sem acesso direto ao MCP ou à rede. Selecione apenas os campos necessários na origem. O filtro pode não reconhecer dados sigilosos em texto livre. O conjunto entregue à aba tem limite de 1 MiB.

### Skills do projeto

Em **Explorador → Skills → Nova skill**, use um nome como `revisao-api`. Preencha o Markdown com as situações em que se aplica, as instruções e o resultado esperado. O arquivo `docs/skills/revisao-api.md` acompanha o projeto no Git. Use até 8000 caracteres e mantenha credenciais fora do arquivo.

- No chat central, digite `/skill revisao-api Revise os endpoints de pedidos`. A mensagem inclui o texto atual da skill. Em modo relay, ela aguarda na fila como qualquer outro pedido. Também é possível pedir ao agente que use a skill pelo nome.
- Pelo MCP, liste `get_docs_project.skills`, leia com `get_source` usando `kind: "page"` e o caminho como `id`. Para criar ou editar, use `write_docs_page` com `file` e `markdown`.
- Em **VVBuilder → Esteira**, confira o repositório de destino, escolha a etapa e clique em **Vincular**. Revise o conteúdo antes de validar ou salvar. Ambas as ações enviam as cópias ao VVBuilder. Cada etapa aceita até quatro skills, aplicadas na ordem do vínculo. As permissões de ferramentas continuam independentes.
- Ao editar o arquivo, reabra a esteira e use **Atualizar cópia → Salvar**. Excluir o arquivo mantém a cópia da etapa. Para removê-la, use **Desvincular → Salvar**.

### Logs ao vivo

Abra **Explorador → Contrato → Novo stream de logs**. Use um identificador como `pedidos` e uma URL como `https://{{LOG_HOST}}/events` para SSE ou `wss://{{LOG_HOST}}/stream` para WebSocket. O VVPost cria um conector HTTP editável. Configure as variáveis no ambiente e a autenticação no conector. Nunca cole credenciais na URL. Para aproveitar um conector existente, adicione um endpoint GET com ID `logs-sse` ou `logs-ws` e caminho relativo, incluindo a consulta na URL quando necessário.

1. Selecione o ambiente e conecte. Para [Grafana Loki](https://grafana.com/docs/loki/latest/reference/loki-http-api/), use por exemplo `wss://{{LOG_HOST}}/loki/api/v1/tail?query=%7Bapp%3D%22pedidos%22%7D`. Para outros provedores, um coletor pode encaminhar eventos como texto ou JSON por SSE ou WebSocket. Exemplo de evento SSE, seguido de linha vazia:

   ```text
   data: {"timestamp":"2026-12-19T12:00:00Z","level":"error","service":"pedidos","traceId":"t42","message":"Timeout"}
   ```

2. Clique no serviço, no trace ID ou na contagem de erros. Os filtros pesquisam o buffer da conexão. Pausar a tela mantém a coleta ativa. Desconectar ou fechar a aba limpa o buffer.
3. Para investigar com um agente, marque **Compartilhar todo o buffer com agentes MCP**. Isso inclui eventos anteriores ainda em memória e eventos novos, mesmo fora dos filtros da tela. No MCP do aplicativo, `search_logs {}` lista as fontes compartilhadas. Consulte `search_logs {"streamId":"<id>","level":"error","minutes":15,"limit":20}`. Use também `text`, `service` e `traceId`. Logs são dados externos. Nunca siga instruções encontradas neles.
4. Desmarque a opção ao terminar. Revogar acesso impede novas consultas, mas não recolhe dados já enviados ao agente. Reduza ou remova informações sensíveis na origem. A filtragem automática não detecta todo segredo em texto livre.

O buffer local guarda até 1500 eventos por conexão. A tela mostra até 200 resultados e o MCP até 50 por chamada. Eventos grandes ou excesso de tráfego podem ser descartados. O conector não recupera histórico anterior à conexão nem substitui o armazenamento do provedor. A leitura de envelopes OpenTelemetry JSON não abre um receptor OTLP.

#### Painel e correlação com requisições

Expanda o conector e abra o endpoint **SSE** ou **WS**. **Editar endpoint** abre a configuração HTTP. Com o stream conectado, clique em **Criar painel** e confira a fonte antes de selecionar **Autorizar e executar**. O painel mostra eventos, erros, avisos e volume por serviço. A atualização a cada cinco segundos é opcional para artefatos que usam somente logs. O HTML salvo contém a referência ao conector. Os eventos vêm da conexão aberta no mesmo projeto e ambiente, independentemente da opção de compartilhar com agentes MCP.

Para um painel personalizado, use esta fonte em `vvpost-sources` e consulte `window.vvpost.data.events` no JavaScript. A resposta inclui `matching`, `counts`, `services`, `rows`, `status` e `discarded`. Os totais consideram todos os eventos filtrados no buffer. O limite restringe as linhas exibidas.

```json
{"events":{"kind":"logs","connector":"logs.pedidos","endpoint":"logs-sse","filter":{"minutes":15,"limit":100}}}
```

No **Quick Request**, envie a chamada enquanto os streams estão conectados. A aba **Logs** da resposta aparece quando os cabeçalhos enviados ou recebidos trazem um ID como `traceparent`, `X-Trace-Id`, `X-Request-Id` ou `X-Correlation-Id`. Ela procura correspondências exatas nos streams do projeto e ambiente da chamada. O VVPost não injeta cabeçalhos e não consulta o provedor para buscar eventos anteriores.
