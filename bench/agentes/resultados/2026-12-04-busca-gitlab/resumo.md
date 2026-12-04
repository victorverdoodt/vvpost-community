# Busca na documentação

Gerado por `busca.mjs --resumir`.

## Sem modelo, no GitLab

| Pergunta | grep (palavras da pergunta) | search_docs sem os fatos | search_docs com os fatos | 1º resultado |
| --- | --- | --- | --- | --- |
| `tabela-builds` | 59998,0 mil car. ✓ | 1º | 2º | `development/cicd/cicd_tables.md` |
| `worker-build` | 32722,0 mil car. ✓ | ✗ | ✗ | `development/sidekiq/idempotent_jobs.md` |
| `worker-nota` | 34394,1 mil car. ✓ | ✗ | ✗ | `development/database/batched_background_migrations.md#enqueue-a-batched-background-migration` |
| `watchdog` | 37165,3 mil car. ✓ | 1º | 1º | `config:GITLAB_MEMORY_WATCHDOG_ENABLED` |
| `migration` | 74086,8 mil car. ✓ | ✗ | 1º | `migration:20260403120000_create_ci_project_metrics` |
| `sidekiq-grupos` | 71889,6 mil car. ✓ | 1º | 1º | `administration/sidekiq/extra_sidekiq_processes.md#start-multiple-processes` |
| `artefatos-prazo` | 48007,1 mil car. ✓ | 2º | 2º | `ci/yaml/_index.md#artifactsexpire_in` |
| `uploads-check` | 24866,4 mil car. ✓ | 1º | 1º | `administration/raketasks/check.md#uploaded-files-integrity` |
| `indice-concorrente` | 48777,7 mil car. ✓ | ✗ | ✗ | `development/database/deduplicate_database_records.md#deduplicate-strategy-for-large-tables` |

Média de caracteres: grep 47989,7 mil (acha 9/9), search_docs 2,8 mil. Resposta em 1º: 4/9 sem os fatos, 4/9 com eles; entre as 3 primeiras: 5 e 6. Tempo: 538 ms em média.

Primeira busca (o índice montado ao conectar): 14,3 s.

## Agentes

| Pergunta | Sem o VVPost (grep) | VVPost sem o search_docs | VVPost com o search_docs |
| --- | --- | --- | --- |
| `tabela-builds` | US$ 0,026 · 2,5 passos · 48 mil tokens · 2/2 | US$ 0,029 · 2,5 passos · 61 mil tokens · 2/2 | US$ 0,025 · 1,5 passos · 51 mil tokens · 2/2 |
| `worker-build` | US$ 0,026 · 2,5 passos · 57 mil tokens · 2/2 | US$ 0,020 · 1,0 passos · 40 mil tokens · 2/2 | US$ 0,028 · 2,5 passos · 62 mil tokens · 2/2 |
| `worker-nota` | US$ 0,026 · 3,0 passos · 57 mil tokens · 2/2 | US$ 0,028 · 3,0 passos · 61 mil tokens · 2/2 | US$ 0,029 · 4,0 passos · 62 mil tokens · 2/2 |
| `watchdog` | US$ 0,024 · 1,0 passos · 39 mil tokens · 2/2 | US$ 0,021 · 1,0 passos · 40 mil tokens · 2/2 | US$ 0,021 · 1,0 passos · 40 mil tokens · 2/2 |
| `migration` | US$ 0,023 · 2,0 passos · 57 mil tokens · 2/2 | US$ 0,023 · 1,5 passos · 50 mil tokens · 2/2 | US$ 0,024 · 2,0 passos · 61 mil tokens · 2/2 |
| `sidekiq-grupos` | US$ 0,026 · 2,0 passos · 58 mil tokens · 2/2 | US$ 0,027 · 2,0 passos · 61 mil tokens · 2/2 | US$ 0,027 · 2,0 passos · 62 mil tokens · 2/2 |
| `artefatos-prazo` | US$ 0,028 · 2,5 passos · 67 mil tokens · 2/2 | US$ 0,028 · 2,0 passos · 61 mil tokens · 2/2 | US$ 0,033 · 3,0 passos · 73 mil tokens · 2/2 |
| `uploads-check` | US$ 0,022 · 1,0 passos · 38 mil tokens · 2/2 | US$ 0,028 · 2,0 passos · 60 mil tokens · 2/2 | US$ 0,027 · 1,5 passos · 52 mil tokens · 2/2 |
| `indice-concorrente` | US$ 0,025 · 2,0 passos · 48 mil tokens · 2/2 | US$ 0,025 · 1,5 passos · 50 mil tokens · 2/2 | US$ 0,026 · 1,5 passos · 51 mil tokens · 2/2 |
| **Todas** | US$ 0,025 · 2,1 passos · 52 mil tokens · 18/18 | US$ 0,026 · 1,8 passos · 54 mil tokens · 18/18 | US$ 0,027 · 2,1 passos · 57 mil tokens · 18/18 |

Modelo `claude-sonnet-5-5`, 54 rodadas.
