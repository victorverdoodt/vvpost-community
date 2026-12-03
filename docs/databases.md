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
called by name. `sslmode` accepts `disable`, `prefer` (default), `require`, `verify-ca` and `verify-full`; the
connector's `tls` (CA, client certificate) applies to the database too.

## Values go in as parameters

The SQL never takes `{{...}}`: a value is a named parameter (`:cliente`) and goes in `params`, which accepts
`{{VAR}}` from the environment and `{{ $nodes... }}` from a flow. The driver sends it to the database as a
parameter, so a value never becomes part of the command. A parameter used and not given, or given and not used,
is an error. A list in `params` is passed as is for SQL that already uses the database marker (`$1`, `$2`).

## Read-only by default

Before calling the driver, VVPost reads the SQL (strings, comments and Postgres dollar quoting don't fool it):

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

## Personal data

Columns whose name says they hold personal data (`cpf`, `cnpj`, `email`, `telefone`, `celular`, `rg`,
`data_nascimento`, `endereco`, `cep`, `cartao`, `documento` and English equivalents, also as a prefix or suffix:
`email_contato`) and the fields marked with `x-sensitive` in the project's schemas come out as
`[REDACTED_PII:<type>]`. The result lists them in `masked`.

## The result

In a flow the driver's output is `$nodes.<node>.data`:

```json
{ "rows": [{ "id": 7, "total": "120.50" }], "fields": [{ "name": "id", "type": "int4" }, { "name": "total", "type": "numeric" }],
  "rowCount": 1, "truncated": false, "command": "SELECT", "masked": [] }
```

Numbers, booleans and `json`/`jsonb` come typed; `numeric`, dates and the rest come as text, exactly as the
database writes them.

## From the terminal

```bash
vvpost db query db.loja "select id, status from pedidos where cliente_id = :c" --env hml -p c=42
vvpost db query db.loja.pedidosAbertos --env hml -p cliente=7 --json
vvpost db drivers                     # official drivers and which are installed
vvpost db drivers --install postgres  # download ahead of time (CI)
```

| Option | Effect |
| --- | --- |
| `--env <id>` | The environment. Without it, the only one that is not protected. |
| `-p k=v` | A `:name` value (repeatable); JSON when it is JSON (`42`, `true`, `null`). |
| `--limit <n>` | Fewer rows than the environment's limit. |
| `--json` | The whole result. |
| `--no-install` | Fail instead of downloading a missing driver. |

Exits 0 on success, 1 when the database refuses, 2 on a usage error and 3 when a write is refused.

## Drivers on demand

| Database | Driver | License | Status |
| --- | --- | --- | --- |
| Postgres 9.6+ | `vvpost-driver-postgres` (protocol written by VVPost, no dependencies; SCRAM-SHA-256, MD5, TLS) | Apache-2.0 | available |
| SQLite, MySQL/MariaDB, SQL Server, Oracle, MongoDB | | | next |

VVPost knows each official version by the SHA-256 of its package, pinned in its code
(`packages/core/src/database/drivers.ts`). On the first query (or `vvpost db drivers --install`) it downloads the
`.zip` from `drivers/pacotes/` in the repository, checks the hash and installs it through the same preview as any
plugin: a package that doesn't match is not installed, wherever it came from. `VVPOST_DRIVERS_URL` points to a
company mirror. The driver runs in a plugin process that can only reach the connector's host and receives the
connection already resolved, never the vault.

A driver is a plugin whose adapter declares `database` in the manifest
(`{ "engine": "postgres", "placeholder": "dollar" }`); the [plugin docs](plugins.md) cover the rest.
