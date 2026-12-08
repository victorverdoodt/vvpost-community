<!-- vvpost:translation-of 1c93ac62f4cb -->
[English](databases.md) · **Português**

# Bancos de dados

Um banco é um conector do catálogo, como uma API: o mesmo arquivo, a mesma herança, os mesmos ambientes e a
senha no cofre. As consultas rodam por um **driver**, um plugin que o VVPost baixa na primeira vez que precisa;
nenhum driver vem no instalador. Valem as mesmas travas de uma chamada HTTP: só leitura por padrão, produção
nunca escreve fora do app, dado pessoal sai mascarado e a credencial não aparece.

## O conector

A `baseUrl` usa o esquema do banco e a auth `basic` leva o usuário e a senha (segredo do cofre):

```json
{
  "id": "db.loja",
  "name": "Banco da loja",
  "version": "1.0.0",
  "config": {
    "baseUrl": "postgres://{{DB_HOST}}:5432/loja?sslmode=require",
    "auth": { "type": "basic", "username": "{{DB_USER}}", "password": "{{DB_PASSWORD}}" }
  },
  "endpoints": [
    {
      "id": "pedidosAbertos",
      "name": "Pedidos abertos de um cliente",
      "method": "GET",
      "path": "/pedidos-abertos",
      "plugin": {
        "adapter": "postgres",
        "config": { "sql": "select id, total from pedidos where cliente_id = :cliente and status = 'aberto'", "params": { "cliente": 42 } }
      }
    }
  ]
}
```

Uma **consulta com nome** é um endpoint cujo `plugin.adapter` é o driver: dá para citar, testar por cenário e
chamar pelo nome. Uma consulta salva nova vai para um arquivo `.sql` dela (próxima seção); o endpoint no conector
continua valendo, e é onde fica a consulta com cenários. O `sslmode` aceita `disable`, `prefer` (padrão), `require`, `verify-ca` e `verify-full`; o
`tls` do conector (CA, certificado do cliente) vale para o banco também.

## Consultas em arquivos .sql

Um banco guarda tudo numa pasta só, como as requisições de um fluxo-base (`flows/<id>/`): o conector e as
consultas, um `.sql` por consulta, em subpastas se quiser:

```
databases/db.loja/
  db.loja.connector.obk
  pedidos-abertos.sql
  relatorios/
    vendas-do-mes.sql
databases/db.loja.schema.json      # vvpost db schema
```

```sql
-- name: Pedidos abertos de um cliente
-- description: Os abertos, do mais novo ao mais antigo
-- param cliente: 42
-- param cep: "01001000"
select id, total from pedidos where cliente_id = :cliente and cep = :cep and status = 'aberto'
```

O padrão de nomes:

| Item | Padrão | Exemplo |
| --- | --- | --- |
| Banco | `db.<nome>`, em minúsculas com hífen | `db.loja`, `db.app-financeiro` |
| Pasta | `databases/<id do banco>/`, com o conector `<id>.connector.obk` | `databases/db.loja/` |
| Consulta | `<nome-em-kebab-case>.sql`; o nome do arquivo é o id | `pedidos-abertos.sql` → `db.loja.pedidos-abertos` |
| Subpasta | agrupa as consultas no explorador; não muda o id | `relatorios/vendas-do-mes.sql` → `db.loja.vendas-do-mes` |
| Variáveis | `<BANCO>_DB_HOST`, `<BANCO>_DB_USER`, `<BANCO>_DB_PASSWORD` (a senha no cofre) | `LOJA_DB_PASSWORD` |

As linhas de comentário do começo `-- name:`, `-- description:` e `-- param <nome>: <valor>` são o cabeçalho (o
valor é JSON quando é JSON: `"01001000"` fica texto); o resto é o SQL, com os comentários dele. Sem `-- name`, o
nome é o id. Na leitura, o arquivo vira o mesmo endpoint de `plugin` de uma consulta escrita no conector: o fluxo
(`plugin.query`), o `vvpost db query db.loja.pedidos-abertos`, o agente (MCP) e a política da organização que só
roda consultas salvas enxergam igual.

O catálogo avisa e deixa de fora o `.sql` com id já usado (no conector ou em outra pasta do mesmo banco), com nome
que não serve de id (letras, números, `-` e `_`, sem ponto) ou numa pasta que não é de um banco do projeto. O `.sql`
guarda só o nome, a descrição, o SQL e os parâmetros: consulta com cenários, exemplos ou `timeoutMs` fica no
conector, e o `edit_project` leva para lá, com aviso, a que ganha um deles. O `upsertEndpoint` aceita `folder` para a
subpasta; `moveEndpoint`, `deleteEndpoint`, `moveConnector` e `deleteConnector` movem e apagam os arquivos, e os nós
de fluxo que usam a consulta acompanham o id novo.

## Valores entram por parâmetro

Um valor é um parâmetro com nome (`:cliente`) e vai em `params`, que aceita `{{VAR}}` do ambiente e
`{{ $nodes... }}` de um fluxo. O driver manda ao banco como parâmetro, e o valor nunca vira parte do comando.
Parâmetro usado e não informado, ou informado e não usado, é erro. Uma lista em `params` passa como está, para SQL
que já usa o marcador do banco (`$1`, `$2`).

`{{VAR}}` e `{{ $nodes... }}` também podem ficar no próprio SQL: o VVPost **compila** cada um num parâmetro antes
de o driver ver, então `where id = {{ $nodes.Pedido.data.id }}` roda como `where id = :nodes_Pedido_data_id`, com o valor
em `params`. A mesma expressão vira o mesmo parâmetro, e comentários ficam como estão. Um template dentro de aspas é
recusado, porque o valor grudaria no texto: escreva `'%' || {{BUSCA}} || '%'` em vez de `'%{{BUSCA}}%'`. Uma
variável nunca muda o comando, só o valor que ela leva.

## Só leitura por padrão

Antes de chamar o driver, o VVPost lê o SQL com as regras do dialeto do banco (strings, comentários, o dollar
quoting do Postgres, a barra invertida e o `/*! */` do MySQL e os `[colchetes]` do SQL Server não o enganam):

- **Um comando por consulta.** `select 1; delete from x` é recusado.
- **Escrita só onde o ambiente libera.** `INSERT`, `UPDATE`, `DELETE`, DDL, `SELECT INTO`, `FOR UPDATE`,
  `EXPLAIN ANALYZE`, `SET`, `CALL` e afins pedem `database.allowWrite: true` no ambiente, e um **ambiente
  protegido** (produção, [a mesma regra da API](security-model.pt-BR.md)) nunca escreve fora do app.
- **O banco é a segunda camada.** A leitura roda dentro de `BEGIN READ ONLY`, com
  `default_transaction_read_only=on` na sessão, e termina em `ROLLBACK`: uma função que escreve, chamada num
  `select`, falha no próprio banco (SQLSTATE 25006). Prefira também um usuário do banco que só lê.
- **Limites.** No máximo `database.rowLimit` linhas (padrão 200, teto 5000; o resultado diz `truncated`) e
  `database.timeoutMs` por comando (padrão 10 s, o `statement_timeout` do banco).

```json
{ "id": "env.dev", "name": "Dev", "variables": { "...": "..." }, "database": { "allowWrite": true, "rowLimit": 500 } }
```

No app, esses campos e a proteção ficam em **Secrets › Configurações do ambiente**. A consulta recusada por
eles mostra o botão que leva até lá, no campo certo: **Liberar escrita no ambiente** (sem `allowWrite`),
**Abrir a proteção do ambiente** (ambiente protegido) ou **Ver a política da organização** (política central).
Liberar a escrita ou tirar a proteção pede confirmação, e o agente pelo MCP não muda nenhum dos dois.

## Dados pessoais

Colunas cujo nome diz que guardam dado pessoal (`cpf`, `cnpj`, `email`, `telefone`, `celular`, `rg`,
`data_nascimento`, `endereco`, `cep`, `cartao`, `documento` e os equivalentes em inglês, também como prefixo ou
sufixo: `email_contato`) e os campos marcados com `x-sensitive` nos schemas do projeto saem como
`[REDACTED_PII:<tipo>]`. Vale também para uma chave dentro de um valor aninhado (documento do MongoDB, `json` do
Postgres): `contato.email` sai mascarado em qualquer nível. O resultado lista essas colunas em `masked`.

## O resultado

No fluxo, a saída do driver é `$nodes.<nó>.data`:

```json
{ "rows": [{ "id": 7, "total": "120.50" }], "fields": [{ "name": "id", "type": "int4" }, { "name": "total", "type": "numeric" }],
  "rowCount": 1, "truncated": false, "command": "SELECT", "masked": [] }
```

Números, booleanos e `json`/`jsonb` vêm com o tipo; `numeric`, datas e o resto vêm como texto, do jeito que o
banco escreve.

## Nos fluxos e nos cenários

O nó de consulta é um nó de plugin com o adapter e o conector do banco. Ele leva o SQL, ou uma consulta salva do
conector por `query` (o SQL vem dela, e o `config.params` soma ou troca os parâmetros dela):

```json
{ "id": "conta", "name": "Conta", "type": "plugin",
  "plugin": { "adapter": "postgres", "connector": "db.loja", "query": "pedidos-abertos", "config": { "params": { "cliente": "{{ $nodes.Cadastro.data.id }}" } } } }
```

No Flow Studio, **+ Consulta** cria o nó no primeiro banco do catálogo, e uma consulta salva arrastada da lista de
endpoints (marcada com `SQL`) vira um nó de consulta que usa ela. O inspector tem o banco, a consulta (o SQL escrito
no nó ou uma salva, agrupadas pelas pastas dos `.sql`), um campo para cada `:nome` com o autocomplete de
`{{ $nodes... }}` e o limite de linhas. **Salvar como consulta…** transforma o SQL do nó num `.sql` novo do banco
(`pasta/Nome` guarda numa pasta) e o nó passa a usar a consulta; **Abrir no editor de consultas** abre a salva; depois
da execução, o resultado do nó aparece na mesma grade do editor de consultas. Sem nó selecionado, **Transação de
teste** liga a transação de teste do fluxo. Rodar o fluxo baixa o driver oficial que faltar, como no editor de
consultas.

Os cenários de uma consulta salva conferem as linhas como os de qualquer endpoint (`body.rows[0].status`,
`body.rowCount`, `body.truncated`), e o `overrides.config.params` troca os parâmetros de um cenário.

### Transação de teste

Com `"database": { "rollback": true }` no fluxo, os nós de consulta de cada conector de banco rodam numa transação
só, e o fluxo desfaz tudo no fim, mesmo quando um nó falha ou a execução é cancelada. O fluxo prepara a massa e
confere sem deixar nada no banco:

- Cada comando roda no seu savepoint: um nó que falha não derruba a transação, e os seguintes enxergam o que os
  anteriores gravaram.
- O que só lê continua só leitura. Escrever continua pedindo `database.allowWrite` no ambiente, e nunca em
  ambiente protegido.
- Se a conexão cai, o próprio banco desfaz a transação, e os nós seguintes falham em vez de seguir sem o que veio
  antes.
- O relatório da execução lista os conectores desfeitos em `database.rolledBack`.

Cada fluxo (e cada caso de um fluxo) tem a sua transação: um fluxo do `dependsOn` não enxerga a massa de outro.
Pede o driver 1.2.0 ou mais novo.

## No app

**Novo → Consulta** abre o editor de consultas, e o explorador tem a seção **Bancos de dados**: cada banco do
projeto, com as consultas salvas embaixo, nas pastas dos arquivos `.sql`. Clicar no banco abre uma consulta nova
nele; clicar numa consulta abre a dela, e **Executar** no menu dela abre e já roda. O menu de uma pasta tem **Nova
consulta nesta pasta**. **Nova conexão de banco** (no cabeçalho da seção ou no editor, quando o projeto não tem
banco) pede o nome e a URL e grava o conector em `databases/<id>/`, com o usuário e a senha em variáveis do
ambiente (`<BANCO>_DB_USER` e `<BANCO>_DB_PASSWORD`, a senha no cofre pelo Secrets).

No editor:

- O banco e o ambiente ficam na barra de cima; o ambiente é o mesmo escolhido nos outros módulos. Ambiente
  protegido aparece marcado e só lê.
- Os `:nome` do SQL viram campos ao lado do editor. O valor vai como texto (o banco converte pelo tipo da coluna,
  sem perder o zero de um CEP), `null` sozinho é NULL e `{{VAR}}` vem do ambiente.
- **Ctrl+Enter** executa. Abaixo do SQL, o editor diz se o comando só lê ou escreve; um comando que escreve pede
  confirmação antes, e o motor continua recusando onde o ambiente não libera.
- Sem o driver instalado, o erro oferece **Instalar o driver e executar**: o app baixa o pacote oficial, confere o
  SHA-256 e roda de novo.
- A grade mostra o número da linha, o nome e o tipo de cada coluna, NULL distinto do texto vazio e o escudo nas
  colunas mascaradas. Clique no cabeçalho ordena (de novo inverte, a terceira volta à ordem do banco), arrastar a
  borda muda a largura (duplo clique volta), o filtro procura em todas as colunas, as setas andam pelas células,
  **Ctrl+C** copia a célula, **Ctrl+Shift+C** e o duplo clique no número copiam a linha em JSON, o botão de cópia
  leva a grade em TSV (cola numa planilha) e o painel do valor mostra a célula inteira. O rodapé diz quantas
  linhas, o tempo, se cortou no limite e quais colunas saíram mascaradas.
- **Ctrl+S** salva como consulta com nome: a nova vira `databases/<banco>/<nome>.sql` (`pasta/Nome` no nome guarda
  numa pasta), e a que já está no conector continua lá. O fluxo e o `vvpost db query banco.consulta` usam ela.

O banco fica no formato do conector (`.connector.obk`): não entra na conversão para fluxos nem conta como
conector antigo.

## Pelo terminal

```bash
vvpost db query db.loja "select id, status from pedidos where cliente_id = :c" --env hml -p c=42
vvpost db query db.loja.pedidos-abertos --env hml -p cliente=7 --json
vvpost db export db.loja.pedidos-abertos --env hml -p cliente=7 --format xlsx --out pedidos.xlsx
vvpost db export db.loja "select * from pedidos" --env hml --format jsonl > pedidos.jsonl
vvpost db schema db.loja --env hml     # tabelas, colunas e chaves em databases/db.loja.schema.json
vvpost db drivers                     # os drivers oficiais e quais estão instalados
vvpost db drivers --install postgres  # baixa antes (CI)
vvpost db drivers --install postgres --from ./drivers-offline  # sem rede: o pacote oficial numa pasta
```

| Opção | Efeito |
| --- | --- |
| `--env <id>` | O ambiente. Sem ela, o único que não é protegido. |
| `-p k=v` | Valor de um `:nome` (repetível); JSON quando é JSON (`42`, `true`, `null`). |
| `--limit <n>` | Menos linhas que o limite do ambiente. |
| `--json` | O resultado inteiro. |
| `--no-install` | Falha em vez de baixar o driver que faltar. |
| `--format <f>` | `export`: csv, tsv, json, jsonl, xlsx, sql ou markdown. |
| `--out <arquivo>` | `export`: o arquivo (padrão: a saída padrão; xlsx pede arquivo). |
| `--table`, `--delimiter`, `--bom` | `export`: a tabela do INSERT, o separador do CSV e o BOM do UTF-8. |

Sai com 0 quando dá certo, 1 quando o banco recusa, 2 em erro de uso e 3 quando a escrita é recusada.

## Exportar o resultado

O botão **Exportar** do editor de consultas e o `vvpost db export` gravam o resultado inteiro num arquivo, sem o
limite de linhas da grade. O VVPost lê o banco em lotes de 2.000 linhas numa transação só leitura (um portal do
Postgres) e grava cada lote antes de pedir o próximo, então um resultado de milhões de linhas usa a memória de um
lote. O `timeoutMs` do ambiente vale para cada lote, não para a exportação inteira. Só consulta que lê pode ser
exportada.

| Formato | Arquivo |
| --- | --- |
| CSV | `.csv`, com vírgula; **CSV para o Excel** usa ponto e vírgula e o BOM do UTF-8, como o Excel em português abre |
| Excel | `.xlsx`, uma planilha nova a cada 1.048.575 linhas, com o cabeçalho congelado |
| TSV | `.tsv` |
| JSON | `.json`, uma lista de objetos |
| JSON Lines | `.jsonl`, um objeto por linha |
| INSERT do SQL | `.sql`, um `INSERT INTO resultado (...) VALUES (...)` por linha (`--table` troca a tabela) |
| Markdown | `.md`, uma tabela |

As colunas de dado pessoal vão mascaradas para o arquivo, como na grade. Um erro do banco no meio para a
exportação e diz quantas linhas já foram gravadas. O driver oficial anterior à versão 1.1.0 não exporta aos
poucos: o app atualiza na primeira exportação.

## Na documentação

`{{> query db.loja/pedidosAbertos}}` numa página cita a consulta salva: o título `SQL · <nome>`, a descrição, o
banco, se lê ou escreve, o SQL como está no arquivo, os parâmetros com o valor salvo e as variáveis `{{VAR}}`. Na
tela da documentação, o **Testar** ao lado do título abre a consulta no editor, pronta para rodar. O menu
**Inserir** do editor de documentos e o autocomplete depois de `{{> query` listam as consultas do projeto.

### O schema

**Atualizar o schema**, no editor de consultas, ou `vvpost db schema db.loja --env hml` lê as tabelas, visões,
colunas (tipo, nulo, padrão, comentário) e chaves (primária, única e estrangeira) do banco e guarda em
`databases/db.loja.schema.json`, no Git: a mudança de schema aparece no diff, e a documentação não abre conexão.
Só a estrutura vai para o arquivo, nunca uma linha de dado. Sem mudança, o arquivo fica como está.

| Diretiva | O que monta |
| --- | --- |
| `{{> schema db.loja}}` | O diagrama ER (Mermaid) do banco inteiro, com as chaves estrangeiras, e a lista das tabelas. Passou de 12 tabelas (ou 90 colunas), um diagrama só não caberia na página: as tabelas se dividem em grupos de até 8 pelas chaves estrangeiras, com um mapa dos grupos (quantas chaves ligam um ao outro) e, por grupo, um diagrama com as chaves e as 6 primeiras colunas, as 2 tabelas de outros grupos mais ligadas a ele e a lista das tabelas. As tabelas citadas por muitas (como `usuarios`) ficam num grupo só delas. |
| `{{> schema db.loja/relatorios}}` | O mesmo, só com as tabelas de um esquema. |
| `{{> schema db.loja/pedidos}}` | A tabela (ou `relatorios.vendas`, com o esquema): as colunas, as chaves e o diagrama com as tabelas ligadas a ela. |

No diagrama, a chave estrangeira que aceita nulo aparece como opcional (`|o--o{`). Uma coluna de dado pessoal pelo nome
(`cpf`, `email`, `telefone`...) fica marcada com `pii` no schema guardado e na tabela, e o valor sai mascarado em todo resultado.

O schema guardado também vira fato citável: `` `table:pedidos` ``, `` `view:relatorios.vendas` `` e
`` `column:pedidos.status` `` numa página são conferidos contra ele, e `{{> facts column pedidos.}}` lista as colunas.
A fonte é o código: a tabela que o código declara (migration, entidade, DbContext) leva ao arquivo dele, no "Onde" dos
fatos e na coluna "Código" do `{{> schema}}`; o que só o banco tem aparece como "snapshot do banco `db.loja`", nunca
com o caminho do JSON. O `{{> schema}}` abre dizendo que é um snapshot do banco, com a data e o ambiente.
O lint cruza código e banco: `db-table-missing` quando o modelo do código mapeia uma tabela que o banco não tem, e
`db-table-unmapped` (info) quando o banco tem uma tabela sem entidade no código. Com EF Core, o snapshot do modelo das
migrations (`*ModelSnapshot.cs`) é comparado coluna a coluna: `db-column-drift` quando uma coluna do modelo falta no
banco ou tem outro tipo. Ler o schema também guarda a última migration que o banco aplicou (pela
`__EFMigrationsHistory`, `knex_migrations`, `schema_migrations`, `_prisma_migrations` ou `alembic_version`), e
`db-snapshot-stale` avisa quando o código já tem uma migration mais nova que o schema guardado: aplique e atualize o
schema.

No `{{> c4}}`, um conector de banco aparece como o banco do sistema (`SystemDb`), com o número de tabelas do schema
guardado, no lugar do banco achado no código para o mesmo motor.

## Pelo agente (MCP)

`query_database` roda uma consulta salva (`queryId`, ou `connectorId: "db.loja.pedidosAbertos"`) ou um comando
SQL no banco do conector, com a senha do cofre e pelas mesmas regras do app. O agente nunca vê a senha, e um
segredo em `sql` ou `params` é recusado.

- **Só lê por padrão.** Colunas e linhas voltam em listas (`columns: ["id:int4", ...]`, `rows: [[1, ...]]`), com o
  dado pessoal mascarado e `truncated` quando o limite cortou o resultado.
- **Escrever pede um plano.** `plan: true` devolve o SQL compilado, os parâmetros e um `confirmWrite`. Só a mesma
  chamada com esse token escreve, e só num ambiente com `database.allowWrite`. Mudar o SQL, um parâmetro ou o
  ambiente pede outro plano.
- **Produção só monta.** Num ambiente protegido o agente monta o plano, nunca roda.
- **Só drivers oficiais.** O agente usa os drivers desta página, baixados e conferidos pelo SHA-256 se faltarem; um
  plugin de terceiros nunca recebe a consulta dele.
- O `get_api_catalog` mostra o conector de banco com `database` e as consultas salvas, uma linha cada
  (`id: SQL (:params)`). Cada consulta do agente entra no Histórico do app, marcada como dele.

## Política da organização (módulo Enterprise)

Com o módulo VVPost Enterprise e o Control Plane da organização, três coisas se somam às regras acima. Elas só
restringem: o ambiente e as conferências desta página continuam valendo, e a mais restrita vence.

- **Política central.** A organização pode desligar a escrita (`allowWrite: false`), o SQL livre (`adHoc: false`:
  só rodam as consultas salvas no projeto, no editor, no CLI e no agente), limitar as linhas abaixo do limite do
  ambiente (`maxRows`), escolher os bancos liberados (`allowedEngines`: `postgres`, `mysql`, `sqlserver`, `oracle`,
  `mongodb`) e os papéis que usam cada conector. A recusa vem antes do banco, com o código `POLICY_DENIED` e a
  política que decidiu. O recurso `databases` desliga os conectores de banco de vez
  ([recursos desligados](security-model.pt-BR.md#recursos-desligados)).
- **Credencial dinâmica.** No lugar do usuário e da senha do conector, o ambiente aponta, por conector, uma
  referência que o módulo troca por um usuário temporário (por exemplo, o database engine do Vault). A senha nunca
  fica escrita no projeto, e o módulo pede outra um minuto antes de ela vencer:

  ```json
  { "id": "env.hml", "name": "HML", "variables": {}, "database": { "credentials": { "db.loja": "vault:database/creds/leitura" } } }
  ```

  Sem o módulo, o conector com referência falha com `AUTH_FAILED`, dizendo de onde a credencial vem.
- **Trilha central.** Cada consulta (no app, no CLI e no agente) vai para a trilha do Control Plane: quem, onde
  (conector, ambiente, consulta salva), o verbo, se lê ou escreve, quantas linhas, exportação ou transação de teste,
  o resultado e o tempo. O comando vai com textos e números trocados por `?` e sem comentários; os valores dos
  parâmetros e as linhas nunca saem da máquina.

## Drivers sob demanda

| Banco | Driver | Licença | Estado |
| --- | --- | --- | --- |
| Postgres 9.6+ | `vvpost-driver-postgres` (protocolo escrito pelo VVPost, sem dependências; SCRAM-SHA-256, MD5, TLS) | Apache-2.0 | disponível |
| MySQL 5.7+ e MariaDB 10.3+ | `vvpost-driver-mysql` (protocolo escrito pelo VVPost, sem dependências; caching_sha2_password, mysql_native_password, sha256_password, TLS) | Apache-2.0 | disponível |
| SQL Server 2012+ e Azure SQL | `vvpost-driver-sqlserver` (TDS 7.4 escrito pelo VVPost, sem dependências; login do SQL Server, TLS) | Apache-2.0 | disponível |
| Oracle 12.1+ | `vvpost-driver-oracle` (node-oracledb no modo thin, empacotado no driver; sem Instant Client; TCPS) | Apache-2.0 (node-oracledb: Apache-2.0 ou UPL-1.0) | disponível |
| MongoDB 4.4+ e Atlas | `vvpost-driver-mongodb` (o driver oficial do MongoDB para Node.js, empacotado no driver; SCRAM, TLS, `mongodb+srv`) | Apache-2.0 | disponível |
| SQLite | | | próximo |

O VVPost conhece cada versão oficial pelo SHA-256 do pacote, fixado no código
(`packages/core/src/database/drivers.ts`). Na primeira consulta (ou no `vvpost db drivers --install`) ele baixa o
`.zip` de `drivers/pacotes/` do repositório, confere o hash e instala pela mesma prévia de qualquer plugin: um
pacote que não confere não é instalado, venha de onde vier. `VVPOST_DRIVERS_URL` aponta para o espelho de uma
empresa. O driver roda num processo de plugin que só alcança o host do conector e recebe a conexão já resolvida,
nunca o cofre.

**Sem rede (ou com o download bloqueado).** Quando o download falha, o VVPost procura o mesmo pacote nas pastas de
`VVPOST_DRIVERS_DIR` (separadas como o `PATH`) e nas que a pessoa já escolheu. No app, o aviso da consulta ganha o
botão **Escolher pasta com o driver**; no terminal, `vvpost db drivers --install <banco> --from <pasta>`. Vale a
pasta com o `.zip` oficial (`vvpost-driver-postgres-1.2.0.zip`), um `.zip` renomeado, a pasta do driver extraída ou
um clone do repositório (`drivers/pacotes/`). O pacote local passa pelo mesmo SHA-256 do download: outra versão não
é instalada, e a mensagem diz qual arquivo achou. A pasta escolhida fica em `driver-folders.json`, no diretório de
dados do VVPost, para as próximas instalações e atualizações.

**Ponte JDBC (o driver que o DBeaver já baixou).** Sem o driver oficial e sem o pacote numa pasta, a consulta roda
pelo driver JDBC que já está na máquina: o `.jar` que o DBeaver baixou (`%APPDATA%\DBeaverData\drivers` no Windows,
`~/Library/DBeaverData/drivers` no macOS, `~/.local/share/DBeaverData/drivers` no Linux) ou um `.jar` numa pasta
escolhida. O Java é o que vem com o DBeaver, o do `JAVA_HOME` ou o do `PATH` (`VVPOST_JAVA` escolhe outro). Vale para
Postgres (`postgresql-*.jar`), MySQL e MariaDB (`mysql-connector-j`, `mariadb-java-client`), SQL Server (`mssql-jdbc`) e
Oracle (`ojdbc*`). O SQL chega à ponte já conferido pelo VVPost, como nos drivers oficiais: transação só leitura,
limite de linhas, tempo, máscara de dados pessoais, exportação em lotes e transação de teste do fluxo. A ponte roda
fora do processo isolado dos plugins (o Java não cabe nele): ela só sobe com um `.jar` dessas pastas, não recebe as
variáveis do app e recebe a senha pela entrada padrão, nunca na linha de comando. Usar a ponte uma vez lembra o banco
(`driver-folders.json`): enquanto o driver oficial não estiver instalado, as próximas consultas vão direto a ela.
`VVPOST_JDBC=off` desliga. `vvpost db drivers` mostra, para cada banco sem o driver oficial, o `.jar` que a ponte usaria.

### MySQL e MariaDB

A `baseUrl` do conector é `mysql://host:3306/banco` ou `mariadb://host:3306/banco` (os dois usam o mesmo driver,
com o adapter `mysql`). O `ssl-mode` na query escolhe o TLS: `disabled`, `preferred` (padrão), `required`,
`verify_ca` ou `verify_identity`. Sem TLS, o `caching_sha2_password` cifra a senha com a chave RSA do servidor.
Onde muda em relação ao Postgres:

- **A conferência do SQL usa as regras do MySQL:** a barra invertida escapa dentro das aspas, `#` e `-- `
  comentam, `/*! ... */` é código (o banco roda) e comentário de bloco não aninha. O driver desliga `ANSI_QUOTES` e
  `NO_BACKSLASH_ESCAPES` na sessão, para o banco ler o comando como a conferência leu.
- **A leitura** roda em `START TRANSACTION READ ONLY`, com a sessão em `TRANSACTION READ ONLY`. O limite de tempo é
  o `max_execution_time` (MySQL, que só para um `SELECT`) ou o `max_statement_time` (MariaDB); a própria conexão
  também para no `timeoutMs` do ambiente.
- **Os parâmetros** vão por comando preparado (`?`), e o resultado é lido por um cursor no servidor, só até o
  limite; a exportação lê em lotes pelo mesmo cursor.
- **Transação de teste:** o MySQL confirma sozinho em DDL (`CREATE`, `ALTER`, `DROP`, `TRUNCATE`, `RENAME`...), então
  eles são recusados dentro dela, e o `CALL` também (o procedimento pode confirmar): crie a estrutura fora do fluxo.
  Se um comando ainda assim confirmar, o nó falha e diz.
- **O schema** vem do `information_schema` do banco da URL; a largura de exibição dos inteiros (`int(11)`) sai, para
  o MySQL e o MariaDB darem o mesmo arquivo.

### SQL Server

A `baseUrl` do conector é `sqlserver://host:1433/banco` (ou `mssql://`), com o usuário e a senha de um login do SQL
Server na auth `basic`. A conexão vai cifrada por padrão (`encrypt=true`, TLS dentro do TDS); servidor com
certificado próprio pede `trustServerCertificate=true` na URL ou o CA no TLS do conector. `encrypt=false` só funciona
quando o servidor não exige TLS, e aí a senha vai sem cifra. Onde muda:

- **O SQL Server não tem transação só leitura.** A leitura roda dentro de `BEGIN TRANSACTION` e termina em
  `ROLLBACK`, então o que ela mudasse volta; prefira também um login que só lê.
- **A conferência do SQL usa as regras do T-SQL:** `[colchetes]` são identificadores, `@variavel` e `#temporaria`
  são nomes. No T-SQL um comando novo começa sem ponto e vírgula (`select 1 shutdown` são dois), então `SHUTDOWN`,
  `SET`, `USE`, `DBCC`, `BACKUP`, `OPENQUERY` e afins em qualquer ponto de uma leitura fazem dela uma escrita.
- **Os parâmetros** vão como `@p1, @p2` pelo `sp_executesql` (inteiro como `bigint`, outro número como `float`,
  texto como `nvarchar`). Passado o limite de linhas, o driver manda o attention do TDS e o servidor para de mandar
  linhas; o limite de tempo funciona do mesmo jeito, e o `LOCK_TIMEOUT` segue o `timeoutMs` do ambiente.
- **Transação de teste:** cada comando roda depois de um `SAVE TRANSACTION`. DDL é transacional no SQL Server e cabe
  nela; `BEGIN`, `COMMIT`, `ROLLBACK` e `SAVE` no comando são recusados. Um erro que condena a transação (de
  conversão, por exemplo) a desfaz na hora, e os próximos nós falham e dizem.
- **O schema** vem do `sys` (tabelas e visões do banco da URL, com o `MS_Description` como comentário), com o tipo
  como o servidor escreve (`nvarchar(80)`, `decimal(10,2)`).

### Oracle

A `baseUrl` do conector é `oracle://host:1521/servico` (o nome do serviço, como `FREEPDB1` ou `ORCLPDB1`), com o
usuário e a senha do banco na auth `basic`. `?protocol=tcps` (porta 2484 por padrão) cifra a conexão com TLS: o
certificado do servidor é conferido pelos CAs do sistema, ou pelo CA no TLS do conector (com o certificado e a
chave, no TLS mútuo). A criptografia nativa do Oracle (NNE) não existe no modo thin; use TCPS. O driver leva o
node-oracledb dentro dele (montado por `scripts/build-driver.mjs` a partir das versões fixadas, com as licenças em
`THIRD_PARTY_LICENSES.txt`). Onde muda:

- **A leitura** roda em `SET TRANSACTION READ ONLY` e termina em `ROLLBACK`; o limite de linhas é lido pelo cursor
  e o de tempo é o `callTimeout` da conexão. A transação só leitura recusa a tabela criada ou alterada há poucos
  segundos (ORA-01466): o driver tenta de novo por alguns segundos antes de devolver o erro.
- **A conferência do SQL usa as regras do Oracle:** `q'[...]'` (e `nq'...'`, com qualquer delimitador) é texto, e
  o comentário de bloco não aninha. O `;` do fim sai (o Oracle o recusa), menos num bloco PL/SQL.
- **Os parâmetros** vão como `:1, :2` na ordem em que aparecem; booleano vai como `1`/`0`.
- **Os valores:** os nomes voltam como o Oracle escreve (`select id` dá `ID`); `NUMBER` que cabe num inteiro vem
  como número e o resto (com casas, muito grande) como texto exato; `DATE` e `TIMESTAMP` como
  `2026-12-01 10:20:30.456` (milissegundos), `TIMESTAMP WITH TIME ZONE` em ISO no UTC, `RAW` e `BLOB` como `\x...`.
- **Transação de teste:** cada comando roda depois de um `SAVEPOINT`. O Oracle confirma sozinho no DDL, então
  `CREATE`, `ALTER`, `DROP`, `TRUNCATE`, `COMMENT` e afins são recusados nela, como os blocos PL/SQL e o `CALL`
  (podem ter `COMMIT`): crie a estrutura fora do fluxo.
- **O schema** vem do `ALL_TAB_COLUMNS`, do `ALL_CONSTRAINTS` e dos comentários do schema corrente da sessão, com o
  tipo como o servidor escreve (`varchar2(80)`, `number(10,2)`).

### MongoDB

A `baseUrl` do conector é `mongodb://host:27017/banco` ou `mongodb+srv://cluster.exemplo.net/banco`, com o usuário e
a senha na auth `basic`; as opções da URL (`authSource=admin`, `tls=true`, `replicaSet`...) vão para o driver, e o CA
do TLS do conector vale para o `tls`. O driver só conecta ao host do conector e aos do campo **Outros hosts do
cluster**: replica set que anuncia outros nomes, ou o Atlas (`*.<id do projeto>.mongodb.net`), precisa deles ali.

O MongoDB não tem SQL. A consulta é um comando, escrito como o shell escreve ou como o documento do comando do banco:

```js
db.pedidos.find({ status: :status, criado: { $gte: ISODate("2026-01-01") } }, { _id: 0 }).sort({ criado: -1 }).limit(20)
db.pedidos.aggregate([{ $match: { cliente: ObjectId(:cliente) } }, { $group: { _id: "$status", n: { $sum: 1 } } }])
{ find: "pedidos", filter: { status: :status } }
```

A forma do shell aceita `find`/`findOne` (com `sort`, `limit`, `skip`, `projection`, `hint`, `collation`),
`aggregate`, `countDocuments`, `estimatedDocumentCount`, `distinct`, `insertOne`/`insertMany`,
`updateOne`/`updateMany`, `replaceOne`, `deleteOne`/`deleteMany`, `createIndex`, `drop`, `db.runCommand({...})` e
`db.getCollection("nome")` para nomes com símbolos. O JSON é o do shell: chave sem aspas, aspas simples, comentários,
`ObjectId()`, `ISODate()`, `NumberLong()`, `NumberDecimal()`, `UUID()` e `/regex/i`. Onde muda:

- **Os parâmetros** são `:nome` onde vai um valor; o valor entra no documento como valor (uma lista, um objeto,
  `{ "$oid": "..." }` para um ObjectId). `{{VAR}}` funciona do mesmo jeito, sozinho ou como um texto inteiro entre
  aspas.
- **Ler é uma lista, não uma transação:** o MongoDB não tem transação só leitura, então só leem `find`, `aggregate`
  sem `$out` nem `$merge` (em qualquer nível, conferido de novo com os valores dos parâmetros), `count`, `distinct`,
  `listCollections`, `listIndexes`, `collStats`, `dbStats`, o `explain` de uma leitura e algumas consultas ao
  servidor; qualquer outro comando escreve. Prefira também um usuário que só lê.
- **O resultado** tem um documento por linha, com as chaves de primeiro nível como colunas na ordem em que aparecem e
  o tipo BSON do primeiro valor (`objectId`, `date`, `decimal`...). ObjectId vem como o hexadecimal, datas em ISO,
  `Decimal128` e o `long` que não cabe num número como texto; documentos aninhados ficam objetos. Na exportação, as
  colunas vêm do primeiro lote. O limite de linhas é lido pelo cursor e o de tempo é o `maxTimeMS` do comando.
- **A transação de teste** precisa de replica set ou de cluster com shards (servidor standalone diz isso). O MongoDB
  não tem savepoint e um erro dentro da transação a aborta: um nó que falha desfaz tudo o que veio antes, e os
  próximos dizem que a transação caiu. `commitTransaction` e afins são recusados.
- **O schema** são as coleções e visões do banco, com os campos de primeiro nível de uma amostra de 50 documentos de
  cada (o tipo BSON, anulável quando falta ou é nulo em algum) e o `_id` como chave.

Um driver é um plugin cujo adapter declara `database` no manifesto
(`{ "engine": "postgres", "placeholder": "dollar" }`, `"question"` para o `?` do MySQL, `"at"` para o `@p1` do SQL
Server ou `"colon"` para o `:1` do Oracle); o resto está na [documentação de plugins](plugins.pt-BR.md).
