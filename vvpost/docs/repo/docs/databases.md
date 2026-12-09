**English** · [Português](databases.pt-BR.md)

# Databases

A database is a connector in the catalog, like an API: same file, same inheritance, same environments and the
password in the vault. Queries run through a **driver**, a signed plugin that VVPost downloads the first time it
is needed, so no driver ships in the installer. The same guards as an HTTP call apply: read-only by default,
production never writes outside the app, personal data comes out masked and the credential never shows up.

## The connector

The `baseUrl` uses the database scheme and the `basic` auth carries the user and the password (a vault secret):

```json
{
  "id": "db.loja",
  "name": "Store database",
  "version": "1.0.0",
  "config": {
    "baseUrl": "postgres://{{DB_HOST}}:5432/loja?sslmode=require",
    "auth": { "type": "basic", "username": "{{DB_USER}}", "password": "{{DB_PASSWORD}}" }
  },
  "endpoints": [
    {
      "id": "pedidosAbertos",
      "name": "Open orders of a customer",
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

A **named query** is an endpoint whose `plugin.adapter` is the driver: it can be cited, tested by a scenario and
called by name. A new saved query goes to its own `.sql` file (next section); the endpoint in the connector is
still read, and it is where a query with scenarios lives. `sslmode` accepts `disable`, `prefer` (default), `require`, `verify-ca` and `verify-full`; the
connector's `tls` (CA, client certificate) applies to the database too.

## Queries in .sql files

A database keeps everything in one folder, like the requests of a base flow (`flows/<id>/`): the connector and its
queries, one `.sql` per query, in subfolders if you want:

```
databases/db.loja/
  db.loja.connector.obk
  pedidos-abertos.sql
  relatorios/
    vendas-do-mes.sql
databases/db.loja.schema.json      # vvpost db schema
```

```sql
-- name: Open orders of a customer
-- description: The open ones, newest first
-- param cliente: 42
-- param cep: "01001000"
select id, total from pedidos where cliente_id = :cliente and cep = :cep and status = 'aberto'
```

The naming pattern:

| Item | Pattern | Example |
| --- | --- | --- |
| Database | `db.<name>`, lowercase with hyphens | `db.loja`, `db.app-financeiro` |
| Folder | `databases/<database id>/`, with the connector `<id>.connector.obk` | `databases/db.loja/` |
| Query | `<name-in-kebab-case>.sql`; the file name is the id | `pedidos-abertos.sql` → `db.loja.pedidos-abertos` |
| Subfolder | groups queries in the explorer; doesn't change the id | `relatorios/vendas-do-mes.sql` → `db.loja.vendas-do-mes` |
| Variables | `<DATABASE>_DB_HOST`, `<DATABASE>_DB_USER`, `<DATABASE>_DB_PASSWORD` (the password in the vault) | `LOJA_DB_PASSWORD` |

The leading comment lines `-- name:`, `-- description:` and `-- param <name>: <value>` are the header (the value is
JSON when it is JSON: `"01001000"` stays text); everything after it is the SQL, with its own comments. Without
`-- name`, the name is the id. When read, the file becomes the same `plugin` endpoint as a query written in the
connector, so a flow (`plugin.query`), `vvpost db query db.loja.pedidos-abertos`, the agent (MCP) and the
organization policy that only runs saved queries see it the same way.

The catalog warns and skips a `.sql` whose id is already used (in the connector or in another folder of the same
database), whose name is not a valid id (letters, digits, `-` and `_`, no dot) or whose folder is not a database of
the project. A `.sql` only holds the name, description, SQL and parameters: a query with scenarios, examples or a
`timeoutMs` lives in the connector, and `edit_project` moves it there with a warning when it gains one of those.
`upsertEndpoint` takes `folder` for the subfolder; `moveEndpoint`, `deleteEndpoint`, `moveConnector` and
`deleteConnector` move and delete the files, and the flow nodes that use the query follow the new id.

## Values go in as parameters

A value is a named parameter (`:cliente`) and goes in `params`, which accepts `{{VAR}}` from the environment and
`{{ $nodes... }}` from a flow. The driver sends it to the database as a parameter, so a value never becomes part
of the command. A parameter used and not given, or given and not used, is an error. A list in `params` is passed
as is for SQL that already uses the database marker (`$1`, `$2`).

`{{VAR}}` and `{{ $nodes... }}` can also sit in the SQL itself: VVPost **compiles** each one into a parameter
before the driver sees it, so `where id = {{ $nodes.Pedido.data.id }}` runs as `where id = :nodes_Pedido_data_id` with
the value in `params`. The same expression becomes the same parameter, and comments are left alone. A template
inside quotes is refused, because the value would be glued to the text: write `'%' || {{BUSCA}} || '%'` instead
of `'%{{BUSCA}}%'`. A variable never changes the command, only the value it carries.

## Read-only by default

Before calling the driver, VVPost reads the SQL with the rules of the database's dialect (strings, comments,
Postgres dollar quoting, MySQL backslash escapes and `/*! */`, SQL Server `[brackets]` don't fool it):

- **One command per query.** `select 1; delete from x` is refused.
- **Writes only where the environment allows.** `INSERT`, `UPDATE`, `DELETE`, DDL, `SELECT INTO`, `FOR UPDATE`,
  `EXPLAIN ANALYZE`, `SET`, `CALL` and the like need `database.allowWrite: true` in the environment, and a
  **protected environment** (production, [same rule as the API](security-model.md)) never writes outside the app.
- **The database is the second layer.** A read runs inside `BEGIN READ ONLY` with
  `default_transaction_read_only=on` for the session and ends with `ROLLBACK`, so a function that writes, called
  from a `select`, fails in the database (SQLSTATE 25006). Prefer a database user that can only read, too.
- **Limits.** At most `database.rowLimit` rows (default 200, ceiling 5000; the result says `truncated`) and
  `database.timeoutMs` per command (default 10 s, the database's `statement_timeout`).

```json
{ "id": "env.dev", "name": "Dev", "variables": { "...": "..." }, "database": { "allowWrite": true, "rowLimit": 500 } }
```

In the app, these fields and the protection live in **Secrets › Environment settings**. A query refused by
them shows the button that takes you there, at the right field: **Allow writes in the environment** (no
`allowWrite`), **Open the environment protection** (protected environment) or **View the organization policy**
(central policy). Allowing writes or removing protection asks for confirmation, and the MCP agent changes neither.

## Personal data

Columns whose name says they hold personal data (`cpf`, `cnpj`, `email`, `telefone`, `celular`, `rg`,
`data_nascimento`, `endereco`, `cep`, `cartao`, `documento` and English equivalents, also as a prefix or suffix:
`email_contato`) and the fields marked with `x-sensitive` in the project's schemas come out as
`[REDACTED_PII:<type>]`. The same goes for a key inside a nested value (a MongoDB document, a Postgres `json`):
`contato.email` is masked at any depth. The result lists them in `masked`.

## The result

In a flow the driver's output is `$nodes.<node>.data`:

```json
{ "rows": [{ "id": 7, "total": "120.50" }], "fields": [{ "name": "id", "type": "int4" }, { "name": "total", "type": "numeric" }],
  "rowCount": 1, "truncated": false, "command": "SELECT", "masked": [] }
```

Numbers, booleans and `json`/`jsonb` come typed; `numeric`, dates and the rest come as text, exactly as the
database writes them.

## In flows and scenarios

A query node is a plugin node with the database adapter and connector. It takes the SQL, or a saved query of
the connector by `query` (the SQL comes from it, and `config.params` adds to or replaces its parameters):

```json
{ "id": "conta", "name": "Conta", "type": "plugin",
  "plugin": { "adapter": "postgres", "connector": "db.loja", "query": "pedidos-abertos", "config": { "params": { "cliente": "{{ $nodes.Cadastro.data.id }}" } } } }
```

In the Flow Studio, **+ Consulta** creates the node in the first database of the catalog, and a saved query
dragged from the endpoint list (marked `SQL`) becomes a query node that uses it. The inspector has the database,
the query (the SQL written in the node or a saved one, grouped by the `.sql` folders), a field for each `:name`
with the `{{ $nodes... }}` autocomplete, and the row limit. **Save as query…** turns the node's SQL into a new
`.sql` of the database (`folder/Name` puts it in a folder) and the node starts using it; **Open in the query
editor** opens the saved query; after the run, the node's result shows in the same grid as the query editor.
With no node selected, **Transação de teste** turns on the flow's test transaction. Running a flow downloads the
official driver that is missing, as the query editor does.

A saved query's scenarios assert on the rows like any endpoint's (`body.rows[0].status`, `body.rowCount`,
`body.truncated`), and `overrides.config.params` changes the parameters of one scenario.

### Test transaction

With `"database": { "rollback": true }` in the flow, the query nodes of each database connector run in a single
transaction, and the flow undoes it at the end, even when a node fails or the run is canceled. The flow prepares
test data and checks it without leaving anything in the database:

- Each command runs in its own savepoint: a node that fails doesn't break the transaction, and the next ones see
  what the earlier ones wrote.
- What only reads still runs read-only. Writing still needs `database.allowWrite` in the environment, and never
  in a protected one.
- If the connection drops, the database itself undoes the transaction, and the next nodes fail instead of going
  on without what came before.
- The run report lists the connectors undone in `database.rolledBack`.

Each flow (and each case of a flow) has its own transaction: a flow in `dependsOn` doesn't see the data of another
one. It needs driver 1.2.0 or newer.

## In the app

**New → Query** opens the query editor, and the explorer has a **Databases** section: every database in the
project, with its saved queries underneath, in the folders of the `.sql` files. Clicking a database opens a new
query on it; clicking a query opens that query, and **Run** in its menu opens it and runs it. A folder's menu has
**New query in this folder**. **New database connection** (in the section header, or in the editor when the
project has no database) asks for the name and URL and writes the connector in `databases/<id>/`, with the user and
password in environment variables (`<DATABASE>_DB_USER` and `<DATABASE>_DB_PASSWORD`, the password in the vault
through Secrets).

In the editor:

- The database and the environment sit in the top bar; the environment is the same one picked in the other
  modules. A protected environment is flagged and only reads.
- The SQL's `:name` parameters become fields next to the editor. The value goes as text (the database converts it
  by the column type, keeping a postal code's leading zero), a bare `null` is NULL and `{{VAR}}` comes from the
  environment.
- **Ctrl+Enter** runs. Below the SQL, the editor says whether the statement only reads or writes; a statement that
  writes asks for confirmation first, and the engine still refuses it where the environment does not allow it.
- Without the driver installed, the error offers **Install the driver and run**: the app downloads the official
  package, checks the SHA-256 and runs again.
- The grid shows the row number, each column's name and type, NULL apart from empty text and a shield on masked
  columns. Clicking a header sorts (again reverses, a third time goes back to the database order), dragging its
  edge resizes (double-click resets), the filter searches every column, the arrow keys move between cells,
  **Ctrl+C** copies the cell, **Ctrl+Shift+C** and a double-click on the row number copy the row as JSON, the copy
  button takes the grid as TSV (pastes into a spreadsheet) and the value panel shows the whole cell. The footer
  says how many rows, the time, whether the row limit cut it and which columns were masked.
- **Ctrl+S** saves it as a named query: a new one becomes `databases/<database>/<name>.sql` (`folder/Name` in the
  name puts it in a folder), and a query already in the connector stays there. Flows and
  `vvpost db query database.query` use it.

A database stays in the connector format (`.connector.obk`): it is not converted to flows and does not
count as a legacy connector.

## From the terminal

```bash
vvpost db query db.loja "select id, status from pedidos where cliente_id = :c" --env hml -p c=42
vvpost db query db.loja.pedidos-abertos --env hml -p cliente=7 --json
vvpost db export db.loja.pedidos-abertos --env hml -p cliente=7 --format xlsx --out pedidos.xlsx
vvpost db export db.loja "select * from pedidos" --env hml --format jsonl > pedidos.jsonl
vvpost db schema db.loja --env hml     # tables, columns and keys in databases/db.loja.schema.json
vvpost db drivers                     # official drivers and which are installed
vvpost db drivers --install postgres  # download ahead of time (CI)
vvpost db drivers --install postgres --from ./drivers-offline  # offline: the official package in a folder
```

| Option | Effect |
| --- | --- |
| `--env <id>` | The environment. Without it, the only one that is not protected. |
| `-p k=v` | A `:name` value (repeatable); JSON when it is JSON (`42`, `true`, `null`). |
| `--limit <n>` | Fewer rows than the environment's limit. |
| `--json` | The whole result. |
| `--no-install` | Fail instead of downloading a missing driver. |
| `--format <f>` | `export`: csv, tsv, json, jsonl, xlsx, sql or markdown. |
| `--out <file>` | `export`: the file (default: standard output; xlsx needs a file). |
| `--table`, `--delimiter`, `--bom` | `export`: the INSERT table, the CSV separator and the UTF-8 BOM. |

Exits 0 on success, 1 when the database refuses, 2 on a usage error and 3 when a write is refused.

## Export the result

The query editor's **Export** button and `vvpost db export` write the whole result to a file, without the grid's
row limit. VVPost reads the database in batches of 2,000 rows inside a read-only transaction (a Postgres portal)
and writes each batch before asking for the next, so a result of millions of rows uses the memory of one batch.
The environment's `timeoutMs` applies to each batch, not to the whole export. Only a query that reads can be
exported.

| Format | File |
| --- | --- |
| CSV | `.csv`, comma; **CSV for Excel** uses a semicolon and a UTF-8 BOM, as Excel in Portuguese opens it |
| Excel | `.xlsx`, a new sheet every 1,048,575 rows, header row frozen |
| TSV | `.tsv` |
| JSON | `.json`, a list of objects |
| JSON Lines | `.jsonl`, one object per line |
| SQL INSERT | `.sql`, one `INSERT INTO resultado (...) VALUES (...)` per row (`--table` changes the table) |
| Markdown | `.md`, a table |

Personal data columns go to the file masked, as in the grid. A database error in the middle stops the export
and says how many rows were already written. The official driver from before version 1.1.0 doesn't export in
batches: the app updates it on the first export.

## In the documentation

`{{> query db.loja/pedidosAbertos}}` on a page cites the saved query: the heading `SQL · <name>`, the description,
the database, whether it reads or writes, the SQL as stored in the file, the parameters with their saved values and
the `{{VAR}}` variables. In the documentation view, **Try it** next to the heading opens the query in the editor, ready
to run. The document editor's **Insert** menu and the autocomplete after `{{> query` list the project's queries.

### The schema

**Refresh the schema**, in the query editor, or `vvpost db schema db.loja --env hml` reads the database's tables,
views, columns (type, null, default, comment) and keys (primary, unique and foreign) and keeps them in
`databases/db.loja.schema.json`, in Git: a schema change shows up in the diff, and the documentation opens no
connection. Only the structure goes into the file, never a data row. With no change, the file stays as it is.

| Directive | What it builds |
| --- | --- |
| `{{> schema db.loja}}` | The ER diagram (Mermaid) of the whole database, with the foreign keys, and the list of tables. Past 12 tables (or 90 columns), one diagram would no longer fit on the page: the tables are split into groups of up to 8 by foreign key, with a map of the groups (how many keys link one to another) and, per group, a diagram with the keys and the first 6 columns, the 2 most linked tables of other groups and the list of tables. The tables referenced by many (such as `users`) get a group of their own. |
| `{{> schema db.loja/relatorios}}` | The same, only with the tables of one schema. |
| `{{> schema db.loja/pedidos}}` | The table (or `relatorios.vendas`, with the schema): the columns, the keys and the diagram with the tables linked to it. |

In the diagram, a nullable foreign key shows as optional (`|o--o{`). A column with personal data by its name (`cpf`,
`email`, `telefone`...) is marked `pii` in the saved schema and in the table, and its values are masked in every result.

The saved schema also becomes citable facts: `` `table:pedidos` ``, `` `view:relatorios.vendas` `` and
`` `column:pedidos.status` `` on a page are checked against it, and `{{> facts column pedidos.}}` lists the columns.
The code is the source: a table the code declares (migration, entity, DbContext) points to its file, in the facts'
"Where" and in the "Code" column of `{{> schema}}`; what only the database has shows as "database snapshot `db.loja`",
never with the JSON path. `{{> schema}}` opens saying it is a snapshot of the database, with the date and environment.
The lint crosses code and database: `db-table-missing` when the code model maps a table the database doesn't have,
and `db-table-unmapped` (info) when the database has a table with no entity in the code. With EF Core, the
migrations' model snapshot (`*ModelSnapshot.cs`) is compared column by column: `db-column-drift` when a column of
the model is missing in the database or has another type. Reading the schema also records the last migration the
database applied (from `__EFMigrationsHistory`, `knex_migrations`, `schema_migrations`, `_prisma_migrations` or
`alembic_version`), and `db-snapshot-stale` warns when the code already has a newer migration than the saved schema:
apply it and refresh the schema.

In `{{> c4}}`, a database connector shows as the system's database (`SystemDb`), with the number of tables of the
saved schema, in place of the database found in the code for the same engine.

## From the agent (MCP)

`query_database` runs a saved query (`queryId`, or `connectorId: "db.loja.pedidosAbertos"`) or a single SQL
statement against the connector's database, with the password from the vault and through the same rules as the
app. The agent never sees the password, and a secret in `sql` or `params` is refused.

- **Reads by default.** Columns and rows come back as lists (`columns: ["id:int4", ...]`, `rows: [[1, ...]]`), with
  personal data masked and `truncated` when the limit cut the result.
- **A write needs a plan.** `plan: true` returns the compiled SQL, the parameters and a `confirmWrite`. Only the
  same call with that token writes, and only in an environment with `database.allowWrite`. Changing the SQL, a
  parameter or the environment needs a new plan.
- **Production only plans.** In a protected environment the agent can plan, never run.
- **Official drivers only.** The agent uses the drivers in this page, downloaded and checked by SHA-256 when
  missing; a third-party plugin never receives its query.
- `get_api_catalog` shows a database connector with `database` and its saved queries one line each
  (`id: SQL (:params)`). Each query the agent runs goes to the app's History, marked as the agent's.

## Organization policy (Enterprise module)

With the VVPost Enterprise module and the organization's Control Plane, three things are added to the rules above.
They only restrict: the environment and the checks in this page still apply, and the stricter one wins.

- **Central policy.** The organization can turn off writes (`allowWrite: false`), free SQL (`adHoc: false`: only
  the queries saved in the project run, in the editor, the CLI and the agent), cap the rows below the environment's
  limit (`maxRows`), choose which databases are allowed (`allowedEngines`: `postgres`, `mysql`, `sqlserver`,
  `oracle`, `mongodb`) and which roles use each connector. The refusal comes before the database, with the code
  `POLICY_DENIED` and the policy that decided. The `databases` feature turns the database connectors off
  altogether ([disabled features](security-model.md#disabled-features)).
- **Dynamic credentials.** Instead of the connector's user and password, the environment points each connector to
  a reference that the module exchanges for a temporary user (for example Vault's database engine). The password
  is never written anywhere in the project, and the module asks for a new one a minute before it expires:

  ```json
  { "id": "env.hml", "name": "HML", "variables": {}, "database": { "credentials": { "db.loja": "vault:database/creds/leitura" } } }
  ```

  Without the module, a connector with a reference fails with `AUTH_FAILED`, saying where the credential comes from.
- **Central audit trail.** Every query (in the app, the CLI and the agent) goes to the Control Plane's trail: who,
  where (connector, environment, saved query), the verb, whether it reads or writes, the number of rows, export or
  test transaction, the outcome and the time. The statement goes with texts and numbers replaced by `?` and without
  comments; parameter values and rows never leave the machine.

## Drivers on demand

| Database | Driver | License | Status |
| --- | --- | --- | --- |
| Postgres 9.6+ | `vvpost-driver-postgres` (protocol written by VVPost, no dependencies; SCRAM-SHA-256, MD5, TLS) | Apache-2.0 | available |
| MySQL 5.7+ and MariaDB 10.3+ | `vvpost-driver-mysql` (protocol written by VVPost, no dependencies; caching_sha2_password, mysql_native_password, sha256_password, TLS) | Apache-2.0 | available |
| SQL Server 2012+ and Azure SQL | `vvpost-driver-sqlserver` (TDS 7.4 written by VVPost, no dependencies; SQL Server login, TLS) | Apache-2.0 | available |
| Oracle 12.1+ | `vvpost-driver-oracle` (node-oracledb in thin mode, bundled in the driver; no Instant Client; TCPS) | Apache-2.0 (node-oracledb: Apache-2.0 or UPL-1.0) | available |
| MongoDB 4.4+ and Atlas | `vvpost-driver-mongodb` (the official MongoDB Node.js driver, bundled in the driver; SCRAM, TLS, `mongodb+srv`) | Apache-2.0 | available |
| SQLite | | | next |

VVPost knows each official version by the SHA-256 of its package, pinned in its code
(`packages/core/src/database/drivers.ts`). On the first query (or `vvpost db drivers --install`) it downloads the
`.zip` from `drivers/pacotes/` in the repository, checks the hash and installs it through the same preview as any
plugin: a package that doesn't match is not installed, wherever it came from. `VVPOST_DRIVERS_URL` points to a
company mirror. The driver runs in a plugin process that can only reach the connector's host and receives the
connection already resolved, never the vault.

**Official source.** The drivers are also official plugins of the Community index (`official/<id>` in
[vvpost-plugins](https://github.com/victorverdoodt/vvpost-plugins)): they show up in **Extensions and Plugins** with
the official mark, go through the nightly compatibility matrix and get updates there. The index builds each version
from the same files, so its package has the same SHA-256 pinned in VVPost. A newer version installed from the index
(signed by the curator key) keeps serving queries; an older one, or a newer one from a folder or an unsigned `.zip`,
is replaced by the pinned version on the next query. A driver change goes in the same pull request in both places:
the folder in `drivers/` here, with the new `.zip` in `drivers/pacotes/` and the hash in `drivers.ts`, and
`official/<id>` in vvpost-plugins with the same files.

**Offline (or with the download blocked).** When the download fails, VVPost looks for the same package in the
folders of `VVPOST_DRIVERS_DIR` (separated like `PATH`) and in the ones already chosen. In the app, the query notice
gets a **Choose the driver folder** button; in the terminal, `vvpost db drivers --install <database> --from
<folder>`. It accepts the folder with the official `.zip` (`vvpost-driver-postgres-1.2.1.zip`), a renamed `.zip`,
the extracted driver folder or a clone of the repository (`drivers/pacotes/`). The local package goes through the
same SHA-256 as the download: another version is not installed, and the message says which file it found. The
chosen folder is kept in `driver-folders.json`, in VVPost's data directory, for the next installs and updates.

**JDBC bridge (the driver DBeaver already downloaded).** Without the official driver and without the package in a
folder, the query runs through the JDBC driver already on the machine: the `.jar` DBeaver downloaded
(`%APPDATA%\DBeaverData\drivers` on Windows, `~/Library/DBeaverData/drivers` on macOS,
`~/.local/share/DBeaverData/drivers` on Linux) or a `.jar` in a chosen folder. Java is the one bundled with DBeaver,
the one in `JAVA_HOME` or the one in `PATH` (`VVPOST_JAVA` picks another). It covers Postgres (`postgresql-*.jar`),
MySQL and MariaDB (`mysql-connector-j`, `mariadb-java-client`), SQL Server (`mssql-jdbc`) and Oracle (`ojdbc*`). The
SQL reaches the bridge already checked by VVPost, as with the official drivers: read-only transaction, row limit,
timeout, personal data masking, export in batches and the flow's test transaction. The bridge runs outside the plugins'
isolated process (Java doesn't fit in it): it only starts with a `.jar` from those folders, gets none of the app's
variables and receives the password through standard input, never on the command line. Using the bridge once remembers
the database (`driver-folders.json`): while the official driver is not installed, the next queries go straight to it.
`VVPOST_JDBC=off` turns it off. `vvpost db drivers` shows, for each database without the official driver, the `.jar`
the bridge would use.

### MySQL and MariaDB

The connector's `baseUrl` is `mysql://host:3306/database` or `mariadb://host:3306/database` (both use the same
driver, with the `mysql` adapter). `ssl-mode` in the query picks TLS: `disabled`, `preferred` (default),
`required`, `verify_ca` or `verify_identity`. Without TLS, `caching_sha2_password` encrypts the password with the
server's RSA key. Where it differs from Postgres:

- **The SQL check uses the MySQL rules:** a backslash escapes inside quotes, `#` and `-- ` comment, `/*! ... */`
  is code (the database runs it), and block comments don't nest. The driver turns off `ANSI_QUOTES` and
  `NO_BACKSLASH_ESCAPES` in the session, so the database reads the command the way the check did.
- **A read** runs in `START TRANSACTION READ ONLY` with the session in `TRANSACTION READ ONLY`. The time limit is
  `max_execution_time` (MySQL, which only stops a `SELECT`) or `max_statement_time` (MariaDB); the connection
  itself also stops at the environment's `timeoutMs`.
- **Parameters** go through a prepared statement (`?`), and the result is read through a server cursor, only up to
  the limit; the export reads it in batches through the same cursor.
- **Test transaction:** MySQL commits by itself on DDL (`CREATE`, `ALTER`, `DROP`, `TRUNCATE`, `RENAME`...), so
  these are refused inside it, and so is `CALL` (a procedure may commit): create the structure outside the flow.
  If a command still commits, the node fails and says so.
- **The schema** comes from the `information_schema` of the database in the URL; the display width of integers
  (`int(11)`) is left out, so MySQL and MariaDB give the same file.

### SQL Server

The connector's `baseUrl` is `sqlserver://host:1433/database` (or `mssql://`), with the user and the password of a
SQL Server login in the `basic` auth. The connection is encrypted by default (`encrypt=true`, TLS inside TDS); a
server with its own certificate needs `trustServerCertificate=true` in the URL or the CA in the connector's TLS.
`encrypt=false` only works when the server doesn't require TLS, and then the password travels in the clear.
Where it differs:

- **SQL Server has no read-only transaction.** A read runs inside `BEGIN TRANSACTION` and ends with `ROLLBACK`,
  so whatever it changed is undone; prefer a login that can only read, too.
- **The SQL check uses the T-SQL rules:** `[brackets]` are identifiers, `@variable` and `#temp` are names. A new
  command starts without a semicolon in T-SQL (`select 1 shutdown` is two), so `SHUTDOWN`, `SET`, `USE`, `DBCC`,
  `BACKUP`, `OPENQUERY` and the like anywhere in a read make it a write.
- **Parameters** go as `@p1, @p2` through `sp_executesql` (integers as `bigint`, other numbers as `float`, text as
  `nvarchar`). Past the row limit the driver sends TDS's attention and the server stops sending rows; the time
  limit works the same way, and `LOCK_TIMEOUT` follows the environment's `timeoutMs`.
- **Test transaction:** each command runs after a `SAVE TRANSACTION`. DDL is transactional in SQL Server and fits
  inside it; `BEGIN`, `COMMIT`, `ROLLBACK` and `SAVE` in the command are refused. An error that dooms the
  transaction (a conversion error, for instance) undoes it on the spot, and the next nodes fail and say so.
- **The schema** comes from `sys` (tables and views of the database in the URL, with `MS_Description` as the
  comment), with the type as the server writes it (`nvarchar(80)`, `decimal(10,2)`).

### Oracle

The connector's `baseUrl` is `oracle://host:1521/service` (the service name, such as `FREEPDB1` or `ORCLPDB1`), with
the database user and password in the `basic` auth. `?protocol=tcps` (port 2484 by default) encrypts the connection
with TLS: the server's certificate is checked against the system CAs, or against the CA in the connector's TLS (with
the certificate and key, for mutual TLS). Oracle's native network encryption (NNE) is not available in thin mode;
use TCPS. The driver carries node-oracledb inside it (built by `scripts/build-driver.mjs` from the pinned versions,
with the licenses in `THIRD_PARTY_LICENSES.txt`). Where it differs:

- **A read** runs in `SET TRANSACTION READ ONLY` and ends with `ROLLBACK`; the row limit is read through the cursor
  and the time limit is the connection's `callTimeout`. A read-only transaction refuses a table created or changed
  a few seconds before (ORA-01466): the driver tries again for a few seconds before returning the error.
- **The SQL check uses the Oracle rules:** `q'[...]'` (and `nq'...'`, with any delimiter) is text, and block
  comments don't nest. A trailing `;` is removed (Oracle refuses it), except in a PL/SQL block.
- **Parameters** go as `:1, :2` in the order they appear; a boolean goes as `1`/`0`.
- **Values:** names come back as Oracle writes them (`select id` gives `ID`); `NUMBER` that fits in an integer
  comes as a number and the rest (decimals, very large) as exact text; `DATE` and `TIMESTAMP` as
  `2026-12-01 10:20:30.456` (milliseconds), `TIMESTAMP WITH TIME ZONE` in UTC ISO, `RAW` and `BLOB` as `\x...`.
- **Test transaction:** each command runs after a `SAVEPOINT`. Oracle commits by itself on DDL, so `CREATE`,
  `ALTER`, `DROP`, `TRUNCATE`, `COMMENT` and the like are refused inside it, and so are PL/SQL blocks and `CALL`
  (they may commit): create the structure outside the flow.
- **The schema** comes from `ALL_TAB_COLUMNS`, `ALL_CONSTRAINTS` and the comments of the session's current schema,
  with the type as the server writes it (`varchar2(80)`, `number(10,2)`).

### MongoDB

The connector's `baseUrl` is `mongodb://host:27017/database` or `mongodb+srv://cluster.example.net/database`, with
the user and password in the `basic` auth; the URL options (`authSource=admin`, `tls=true`, `replicaSet`...) are
passed to the driver, and the CA in the connector's TLS is used for `tls`. The driver only connects to the
connector's host and to the **Other cluster hosts** field: a replica set that announces other names, or Atlas
(`*.<project id>.mongodb.net`), needs them there.

MongoDB has no SQL. The query is one command, written the way the shell writes it or as the database command
document:

```js
db.pedidos.find({ status: :status, criado: { $gte: ISODate("2026-01-01") } }, { _id: 0 }).sort({ criado: -1 }).limit(20)
db.pedidos.aggregate([{ $match: { cliente: ObjectId(:cliente) } }, { $group: { _id: "$status", n: { $sum: 1 } } }])
{ find: "pedidos", filter: { status: :status } }
```

The shell form takes `find`/`findOne` (with `sort`, `limit`, `skip`, `projection`, `hint`, `collation`), `aggregate`,
`countDocuments`, `estimatedDocumentCount`, `distinct`, `insertOne`/`insertMany`, `updateOne`/`updateMany`,
`replaceOne`, `deleteOne`/`deleteMany`, `createIndex`, `drop`, `db.runCommand({...})` and `db.getCollection("name")`
for names with symbols. The JSON is the shell's: unquoted keys, single quotes, comments, `ObjectId()`, `ISODate()`,
`NumberLong()`, `NumberDecimal()`, `UUID()` and `/regex/i`. Where it differs:

- **Parameters** are `:name` where a value goes; the value goes into the document as a value (an array, an object,
  `{ "$oid": "..." }` for an ObjectId). `{{VAR}}` works the same way, alone or as a whole quoted string.
- **Reading is a list, not a transaction:** MongoDB has no read-only transaction, so only `find`, `aggregate`
  without `$out` or `$merge` (at any level, and checked again with the parameter values), `count`, `distinct`,
  `listCollections`, `listIndexes`, `collStats`, `dbStats`, `explain` of a read and a few server queries read;
  any other command writes. Prefer a user that can only read, too.
- **The result** has one document per row, with the first-level keys as columns in the order they appear and the
  BSON type of the first value (`objectId`, `date`, `decimal`...). ObjectId comes as its hex, dates in ISO,
  `Decimal128` and a `long` that doesn't fit a number as text; nested documents stay objects. In the export, the
  columns come from the first batch. The row limit is read through the cursor and the time limit is the command's
  `maxTimeMS`.
- **Test transaction** needs a replica set or a sharded cluster (a standalone server says so). There are no
  savepoints in MongoDB and an error inside the transaction aborts it, so a failing node undoes everything before
  it and the next ones say the transaction is gone. `commitTransaction` and the like are refused.
- **The schema** is the collections and views of the database, with the first-level fields of a sample of 50
  documents of each (their BSON type, nullable when missing or null in some of them) and `_id` as the key.

A driver is a plugin whose adapter declares `database` in the manifest
(`{ "engine": "postgres", "placeholder": "dollar" }`, `"question"` for the `?` of MySQL, `"at"` for the `@p1` of SQL
Server or `"colon"` for the `:1` of Oracle); the [plugin docs](plugins.md) cover the rest.
