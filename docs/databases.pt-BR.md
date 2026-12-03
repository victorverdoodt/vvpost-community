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
chamar pelo nome. O `sslmode` aceita `disable`, `prefer` (padrão), `require`, `verify-ca` e `verify-full`; o
`tls` do conector (CA, certificado do cliente) vale para o banco também.

## Valores entram por parâmetro

O SQL nunca aceita `{{...}}`: um valor é um parâmetro com nome (`:cliente`) e vai em `params`, que aceita
`{{VAR}}` do ambiente e `{{ $nodes... }}` de um fluxo. O driver manda ao banco como parâmetro, e o valor nunca
vira parte do comando. Parâmetro usado e não informado, ou informado e não usado, é erro. Uma lista em `params`
passa como está, para SQL que já usa o marcador do banco (`$1`, `$2`).

## Só leitura por padrão

Antes de chamar o driver, o VVPost lê o SQL (strings, comentários e o dollar quoting do Postgres não o enganam):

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

## Dados pessoais

Colunas cujo nome diz que guardam dado pessoal (`cpf`, `cnpj`, `email`, `telefone`, `celular`, `rg`,
`data_nascimento`, `endereco`, `cep`, `cartao`, `documento` e os equivalentes em inglês, também como prefixo ou
sufixo: `email_contato`) e os campos marcados com `x-sensitive` nos schemas do projeto saem como
`[REDACTED_PII:<tipo>]`. O resultado lista essas colunas em `masked`.

## O resultado

No fluxo, a saída do driver é `$nodes.<nó>.data`:

```json
{ "rows": [{ "id": 7, "total": "120.50" }], "fields": [{ "name": "id", "type": "int4" }, { "name": "total", "type": "numeric" }],
  "rowCount": 1, "truncated": false, "command": "SELECT", "masked": [] }
```

Números, booleanos e `json`/`jsonb` vêm com o tipo; `numeric`, datas e o resto vêm como texto, do jeito que o
banco escreve.

## Pelo terminal

```bash
vvpost db query db.loja "select id, status from pedidos where cliente_id = :c" --env hml -p c=42
vvpost db query db.loja.pedidosAbertos --env hml -p cliente=7 --json
vvpost db drivers                     # os drivers oficiais e quais estão instalados
vvpost db drivers --install postgres  # baixa antes (CI)
```

| Opção | Efeito |
| --- | --- |
| `--env <id>` | O ambiente. Sem ela, o único que não é protegido. |
| `-p k=v` | Valor de um `:nome` (repetível); JSON quando é JSON (`42`, `true`, `null`). |
| `--limit <n>` | Menos linhas que o limite do ambiente. |
| `--json` | O resultado inteiro. |
| `--no-install` | Falha em vez de baixar o driver que faltar. |

Sai com 0 quando dá certo, 1 quando o banco recusa, 2 em erro de uso e 3 quando a escrita é recusada.

## Drivers sob demanda

| Banco | Driver | Licença | Estado |
| --- | --- | --- | --- |
| Postgres 9.6+ | `vvpost-driver-postgres` (protocolo escrito pelo VVPost, sem dependências; SCRAM-SHA-256, MD5, TLS) | Apache-2.0 | disponível |
| SQLite, MySQL/MariaDB, SQL Server, Oracle, MongoDB | | | próximos |

O VVPost conhece cada versão oficial pelo SHA-256 do pacote, fixado no código
(`packages/core/src/database/drivers.ts`). Na primeira consulta (ou no `vvpost db drivers --install`) ele baixa o
`.zip` de `drivers/pacotes/` do repositório, confere o hash e instala pela mesma prévia de qualquer plugin: um
pacote que não confere não é instalado, venha de onde vier. `VVPOST_DRIVERS_URL` aponta para o espelho de uma
empresa. O driver roda num processo de plugin que só alcança o host do conector e recebe a conexão já resolvida,
nunca o cofre.

Um driver é um plugin cujo adapter declara `database` no manifesto
(`{ "engine": "postgres", "placeholder": "dollar" }`); o resto está na [documentação de plugins](plugins.pt-BR.md).
