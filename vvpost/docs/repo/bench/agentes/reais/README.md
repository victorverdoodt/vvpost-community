# Benchmark de agentes em repositórios reais

O mesmo método de [`../rodar.mjs`](../rodar.mjs) (as duas variantes, Claude Code headless, transcrição e
correção automática), num repositório público de terceiros fixado num commit, em vez da Loja de exemplo.
Resultados e leitura em [docs/benchmark-agentes.md](../../../docs/benchmark-agentes.md), seção "Repositórios reais".

| Arquivo | O que é |
| --- | --- |
| `repos.mjs` | Os repositórios: URL, commit, licença, requirements e as trocas que o Python de hoje pede |
| `rodar.mjs` | Clona o repositório, instala as dependências num ambiente virtual (em cache), importa o catálogo do VVPost da spec que o código gera, sobe a homologação de cada rodada, roda o agente e corrige |
| `recorrigir.mjs` | Corrige de novo rodadas feitas, aplicando o `diff.patch` de cada uma no repositório da variante |
| `corrigir.mjs` | Os critérios: a suíte do repositório, o aceite oculto, os testes do agente e a descrição da API de cada variante |
| `<repo>/tarefas/` | O pedido de cada tarefa, igual nas duas variantes |
| `<repo>/aceite/` | Testes de aceite ocultos (pytest): o agente não os vê; rodam depois, no código que ele deixou |
| `<repo>/semear.py` | Semeia o banco da homologação da rodada com dados fixos e emite o token de acesso |
| `<repo>/exportar_spec.py` | Grava a spec OpenAPI que o código gera (nas duas variantes) |
| `<repo>/CLAUDE.*.md` | O CLAUDE.md de cada variante; o da variante com o VVPost ganha a mesma regra do benchmark da Loja |

As duas variantes partem do repositório no commit fixado, mais o `exportar_spec.py` e um CLAUDE.md:

- **sem o VVPost:** a spec que o código gera em `docs/openapi.json` e o token da homologação em `.env.homolog`;
- **com o VVPost:** a mesma spec importada pelo `vvpost import` num projeto em `vvpost/` (o conector fica ligado
  a `vvpost/openapi/microblog.json`, para o `sync_openapi`), o token no cofre do VVPost e as receitas em `.claude/skills`.

```bash
npm ci && npm run build
node bench/agentes/reais/rodar.mjs --repo microblog --rodadas 5 --paralelo 6
node bench/agentes/resumir.mjs bench/agentes/resultados/$(date +%F)-reais-microblog
```

Precisa de `git`, `python3` com `venv`, acesso ao GitHub e ao PyPI e do `claude` no `PATH`, com login feito.
