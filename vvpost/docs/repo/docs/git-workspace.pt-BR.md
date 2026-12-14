<!-- vvpost:translation-of 3794fc2151cd -->
[English](git-workspace.md) · **Português**

# Git Workspace

O painel **Git Workspace** abre uma pasta (ou clona um repositório) e trata a pasta como o
workspace: fluxos, conectores, ambientes e schemas em [Open Backend](#os-arquivos-em-open-backend-obk) (`.obk`), versionados com o Git. As operações usam o executável
`git` do sistema, então valem a configuração, as credenciais e as chaves SSH que
você já tem; sem credencial salva, o push falha com a mensagem do Git em vez de travar pedindo senha.

- Status com as mudanças, commit só dos arquivos marcados, troca e criação de branches (escolher
  uma branch remota cria a local rastreando), fetch, pull (só fast-forward) e push (sem upstream,
  publica no `origin`).
- Diff lado a lado entre o `HEAD` e o que vai para o commit. JSON é comparado já formatado, então
  só mudanças de conteúdo aparecem. Cada arquivo aberto (diff ou conflito) fica numa aba, como no
  Flow Studio: setas trocam de aba, Delete ou o botão do meio fecha, e o botão direito fecha as
  outras ou todas. Um arquivo commitado ou descartado sai das abas sozinho.
- Redação automática no commit: se um ambiente (`environments/*.env.obk`) tem uma variável
  `isSecret: true` com valor em texto puro, o valor vai para o [cofre local](security-model.pt-BR.md#cofre-local) e o
  arquivo é reescrito com `__REQUIRED_SECRET__` antes do commit. O painel marca esses arquivos
  ("redige N") e o diff já mostra a versão redigida. O arquivo de segredos entra no `.gitignore`
  (que vai junto no commit quando muda) e nunca pode ser commitado; se ele já estiver versionado,
  o painel avisa.
- Commits fora do app: "Conferir segredos também nos commits fora do app", no menu do Git, instala
  um hook de pre-commit (o mesmo de `vvpost guard --install`, [CLI](cli.pt-BR.md)). Um commit do
  terminal ou da IDE passa pela mesma conferência do commit pelo app e é recusado se levar um
  valor do vault, uma credencial literal ou uma chave privada.
- Wizard de onboarding: logo depois do clone, os segredos que os ambientes esperam e ainda não têm
  valor nesta máquina são pedidos, um passo por ambiente, com a descrição e o placeholder do
  schema. Ao abrir um workspace com pendências, uma faixa no painel oferece o mesmo wizard. Os valores vão direto para o arquivo local e nunca voltam ao renderer.

O módulo do Git e o painel são carregados só quando a aba é aberta. A última pasta aberta fica
em `<userData>/workspace.json`.

## Os arquivos em Open Backend (.obk)

Cada arquivo do projeto tem dois formatos com o mesmo conteúdo, no mesmo lugar e com o mesmo nome:

| Arquivo | Open Backend | JSON (não abre mais: `vvpost migrate --obk`) |
|---|---|---|
| Fluxo (e fluxo-base) | `flows/<id>.flow.obk` | `flows/<id>.flow.vvpost.json` |
| Conector | `connectors/<id>.connector.obk` | `connectors/<id>.connector.vvpost.json` |
| Ambiente | `environments/<nome>.env.obk` | `environments/<nome>.env.json` |
| Schema compartilhado | `schemas/<Nome>.schema.obk` | `schemas/<Nome>.schema.json` |

O `.obk` é texto de uma linha por objeto, que um diff mostra linha a linha e que a IA lê com menos tokens:

```
openbackend 1 dev

environment env.dev "Desenvolvimento"
  variables
    BASE_URL type=string value=http://localhost:3000
    API_TOKEN type=string value=__REQUIRED_SECRET__ isSecret=true
```

O projeto fica em `.obk`. O VVPost não abre mais conectores, fluxos, ambientes e schemas em JSON: eles ficam fora do
catálogo, e o app (um aviso no explorador, **Converter para .obk**), o `vvpost validate` e o MCP mostram quais são.
`vvpost migrate --obk` ([CLI](cli.pt-BR.md)) troca cada JSON pelo `.obk` no mesmo lugar, conferindo que ele volta ao
mesmo valor antes de apagar o JSON; o que não volta fica em JSON, com o motivo. O que o app, o MCP e a CLI criam no
projeto nasce em `.obk`. JSON fica só na fronteira: `vvpost migrate --to-json` grava o par em JSON para uma ferramenta
que só lê o formato antigo, e a exportação (OpenAPI, Postman) continua igual. A documentação de um conector ou
fluxo-base continua no `.vvpost.md` ao lado. Um `.obk` com erro aponta a linha, e o resto do projeto continua
carregando.

## Projetos

Um workspace (a pasta aberta, em geral um repositório Git) pode ter vários projetos. Cada projeto
é uma subpasta direta do workspace com um `vvpost.project.json`:

```json
{ "$schema": "https://vvpost.dev/schemas/v1/project.json", "id": "estoque", "name": "Estoque", "description": "Consultas de produtos e de fornecedores" }
```

```
workspace/
  flows/auth.flow.obk        ← Compartilhado: a auth que os projetos usam
  environments/dev.env.obk          ← Compartilhado: ambientes de todos os projetos
  estoque/
    vvpost.project.json
    flows/cnpj.flow.obk      ← "extends": "auth"
    flows/veiculos.flow.obk  ← "extends": "auth"
    environments/dev.env.obk        ← complementa o dev do Compartilhado
  cobranca/
    vvpost.project.json
    flows/cnpj.validar.flow.obk  ← "extends": "estoque:cnpj"
```

- **Compartilhado.** O que fica fora de qualquer projeto vale em todos. Dentro de um projeto, os
  conectores e fluxos-base do Compartilhado são só leitura e não podem ser sobrepostos: um arquivo
  do projeto com o mesmo id fica de fora, com aviso. Para editar, abra a raiz do workspace.
- **Páginas comuns.** Uma página de um projeto herda uma página do Compartilhado com `herda: /docs/x.md` no
  cabeçalho, e o que o projeto não tem em `docs/` vem do Compartilhado (as páginas, ao contrário dos conectores, o
  projeto sobrepõe). Ver [herança entre projetos](documentation.pt-BR.md#herança-entre-projetos).
- **Ids por projeto.** Cada projeto tem os próprios ids, e o mesmo id pode existir em dois
  projetos. `"extends": "<projeto>:<id>"` herda a base de outro projeto, que entra só para leitura
  com a cadeia dela. O conector de um nó (`request.connector` ou `plugin.connector`) aceita o
  mesmo `<projeto>:<id>`. No Flow Studio, a escolha do conector do nó lista as bases dos outros
  projetos num grupo por projeto, e o fluxo roda com a base escolhida antes mesmo de ser gravado. Uma referência a um projeto que não existe, a uma base que não existe ou em
  ciclo entre projetos vira aviso no arquivo que a fez.
- **Ambientes e segredos.** Os ambientes do Compartilhado valem nos projetos. Um ambiente do
  projeto com o mesmo id acrescenta variáveis ou troca o valor delas, e o projeto vence. Os
  segredos locais da raiz valem nos projetos, e os do projeto (no [cofre local](security-model.pt-BR.md#cofre-local),
  um por pasta) complementam os da raiz. No módulo Secrets de um projeto aparecem também os
  ambientes, variáveis e segredos herdados, com a marca "Compartilhado": eles são editados na raiz,
  e o valor de um segredo herdado preenchido no projeto vai para o cofre da raiz, onde é declarado.
- **Workspace sem projetos.** Um workspace sem nenhum `vvpost.project.json` é um projeto só.

No CLI, uma pasta de dentro de um projeto vale o projeto, como o Git acha o repositório. Ali,
`--project <id>` ou `$VVPOST_PROJECT` escolhem outro projeto, e `vvpost projects` lista os
projetos ([cli.md](cli.pt-BR.md)). No MCP, `list_projects` lista os projetos, `list_projects { open: "<id>" }`
leva a sessão do agente para outro projeto (`"/"`: o Compartilhado), com o app trocando junto, e toda
ferramenta aceita `project` para uma chamada só ([mcp.md](mcp.pt-BR.md)).

No app, abrir a pasta de um projeto abre o workspace inteiro com aquele projeto escolhido: o Git e
o estado do repositório continuam os da raiz, e o explorador, as abas, o Quick Request e o Flow
Studio mostram o projeto. Num workspace com projetos, a barra superior ganha o seletor de projeto,
ao lado da pasta. Ele troca entre os projetos, abre o **Compartilhado (raiz)** para editar o que
todos herdam, e cria um projeto novo com **Novo projeto…** (a subpasta e o `vvpost.project.json`,
já aberta). A paleta (`Ctrl+K`) tem os mesmos comandos: "Trocar de projeto do workspace…" e "Novo
projeto no workspace…". O projeto escolhido fica lembrado para a próxima abertura. Ao trocar de
projeto, o módulo Documentação aberto passa a mostrar o projeto novo, e as abas de arquivo do
anterior (documentos, diagramas, conectores) fecham, menos as com mudanças não salvas. No explorador,
o que vem do Compartilhado ou de outro projeto aparece marcado como compartilhado e abre só para
leitura. Só aparecem as bases que algum conector do projeto herda; as outras ficam atrás de
"Mostrar N do Compartilhado sem uso aqui", no fim de Conectores (o filtro procura em todas). O
seletor mostra o nome inteiro do projeto, e a pasta do workspace cede espaço antes dele.

### Projeto de referência

O front e o app que consomem uma API de outro repositório consultam o catálogo dela pelo MCP com um
projeto de referência: um `vvpost.project.json` com `reference`, numa pasta sem mais nada.

```json
{
  "id": "loja",
  "name": "API da Loja",
  "reference": { "workspace": "../../../loja-backend/vvpost", "openapi": "../../api/loja.json" }
}
```

Os caminhos são relativos à pasta do projeto, e vale a primeira fonte que existir:

- **`workspace`:** a pasta do VVPost do repositório da API, quando ele está clonado ao lado. Entra o
  catálogo inteiro, com fluxos, cenários, ambientes e schemas.
- **`openapi`:** a spec da API (JSON ou YAML), em geral a cópia que o repositório já mantém para
  gerar o cliente. Ela vira o catálogo pelo [import do OpenAPI](import-export.pt-BR.md), com as rotas e os
  schemas, numa pasta temporária por conteúdo: a mesma spec não é convertida de novo. É o que vale
  numa máquina com um repositório só, como o job do VVBuilder.

No MCP, `project: "<id>"` lê de lá (`get_api_catalog`, `get_source`, `validate_body`), e toda escrita é
recusada com `BLOCKED`: a mudança vai no repositório da API.
`list_projects` e `vvpost projects` mostram a referência. Sem nenhuma fonte, a chamada responde
`UNKNOWN_PROJECT` dizendo o que foi procurado.

### Git de cada projeto

Cada projeto diz onde está o Git do código dele, no campo `git` do `vvpost.project.json`, e o VVBuilder
trabalha nesse Git:

```json
{ "id": "loja", "name": "Loja", "git": { "pasta": "codigo", "conector": "github", "repo": "acme/loja" } }
```

- **Sem `git`:** o projeto usa o Git da raiz do workspace, o mesmo do Compartilhado (como sempre foi).
- **`pasta`:** um Git próprio, nessa pasta relativa à do projeto (`.` é a própria pasta). O Git da raiz
  passa a ignorar essa pasta (uma linha no `.gitignore` da raiz). A pasta não sai da do projeto.
- **`conector` e `repo`:** o repositório veio do conector Git (clonado ou criado pelo VVPost), em `pasta`.

O topo do Explorador mostra a árvore **Workspace**: o Compartilhado e cada projeto, com o Git ao lado do
nome ("Git: o da raiz", "Git: loja (próprio)", "Git: acme/loja (conector)"). O nó que não está pronto
traz o próximo passo como botão: **Iniciar Git** (com o commit inicial do que já está na pasta),
**Escolher do conector**, **Criar no GitHub**, **Git próprio** (um projeto que usa o da raiz passa a ter
o dele) e **Ligar ao GitHub**. Clicar no projeto abre ele.

### Conector Git

O conector Git lista, cria e clona repositórios do GitHub, como a lista de repositórios do Claude Code.
A credencial é a conta do GitHub entrada no VVPost (abaixo) e, sem ela, a da máquina (`GH_TOKEN`, o
`gh auth login` ou a que o Git já guarda para github.com), lida a cada uso: nunca vai para o workspace, nem
para o VVBuilder. Criar faz um repositório privado (o "Privado" desmarcado faz público), liga ao projeto
como `origin` e deixa o push com a pessoa, pelo painel Git. GitLab e Azure DevOps entram depois, pela mesma
interface; `VVPOST_GITHUB_API` aponta para um GitHub Enterprise Server.

### Conta do GitHub no VVPost

Como no Visual Studio, dá para entrar no GitHub pelo próprio VVPost, sem `gh` nem Git Credential Manager:

- **No app**: o topo da árvore Workspace do Explorador (e a janela do conector Git) mostra a conta em uso.
  **Entrar com GitHub** mostra um código, abre o `github.com/login/device` e espera a autorização (o device
  flow do OAuth, com acesso aos repositórios e leitura das organizações). **Usar um token** aceita um token
  pessoal do GitHub. O botão de sair apaga o token.
- **Na CLI**: `vvpost git login` mostra o código e o endereço e espera; `vvpost git login --token` lê um
  token pessoal sem eco (ou do stdin). `vvpost git whoami` diz a conta em uso e `vvpost git logout` sai.
- **Pelo MCP**: `project_git { op: "account" }` diz a conta em uso. O agente usa a conta para listar, criar
  (privado por padrão) e clonar, mas nunca entra, nunca sai e nunca vê o token.

O token fica no cofre local da pasta de usuário (cifrado, com a chave no cofre do sistema), vale para
qualquer workspace e nunca vai para um projeto, um log ou o VVBuilder. Com a conta, o Git do app (clone,
fetch, pull e push) autentica no github.com por um cabeçalho passado só ao processo do Git: nada é gravado no
`.git/config` e o token não aparece na linha de comando. Sem conta, vale a credencial da máquina.

O login pelo GitHub dá um token que expira em 8 horas e um token de renovação de uso único. O VVPost renova
sozinho (no app e na CLI) alguns minutos antes de expirar, sem segredo, e guarda o par novo no cofre. Se o
GitHub recusar a renovação (token revogado ou seis meses sem uso), a conta sai e você entra de novo. Sem rede,
a conta fica e a próxima chamada tenta de novo.

### Formatos do workspace

O assistente de **Novo projeto** pergunta como organizar o workspace, e cada formato é só o Git da raiz
mais o campo `git` de cada projeto:

| Formato | Git da raiz | Git de cada projeto | Para quem |
| --- | --- | --- | --- |
| `unico`: um repositório só | docs, VVPost e código | o da raiz | monorepo: cada pasta de projeto com a doc dela |
| `central`: docs central | docs e VVPost de todos | próprio, em `codigo` | o repositório de docs separado do código |
| `hibrido`: base que os projetos estendem | o base (Compartilhado) | próprio, em `.` | doc da organização herdada (`extends`, `herda:`) |
| `separados`: vários repositórios | nenhum | próprio, em `.` | cada repositório com o VVPost dele, abertos juntos |

O assistente também começa de um **repositório do VVPost que já existe** (dono/nome): **Estender**
clona ele como o Compartilhado e cria os projetos no formato, herdando dele; **Editar** só clona, para
mudar a documentação dele. Um front ou app que só consulta o catálogo de outro repositório usa o
[projeto de referência](#projeto-de-referência).

### O mesmo setup pela tela, pela CLI e pelo MCP

| Passo | Explorador | CLI | MCP |
| --- | --- | --- | --- |
| Ver o estado | árvore Workspace | `vvpost git status`, `vvpost projects` | `project_git { op: "status" }`, `list_projects` (campo `git`) |
| Iniciar Git | Iniciar Git / Git próprio | `vvpost git init [--project id] [--pasta p]` | `project_git { op: "init", project, pasta }` |
| Commitar tudo o que mudou | Painel Git | `vvpost git commit -m <mensagem> [--project id]` | `project_git { op: "commit", message, project }` |
| Juntar uma branch na atual (a entrega do VVBuilder em `vvbuilder/principal`) | Painel Git, Juntar | `vvpost git merge <branch> [--project id]` | `project_git { op: "merge", branch, project }` |
| Repositório do conector | Escolher do conector / Criar no GitHub | `vvpost git repos`, `vvpost git create`, `vvpost git clone dono/nome --project id` | `project_git { op: "list" \| "create" \| "clone" }` |
| Ligar um Git que já está na pasta | Ligar ao GitHub | `vvpost git link [dono/nome] --project id --pasta p` | `project_git { op: "link" }` |
| Projeto novo | Criar projeto novo… | `vvpost projects new <nome> --git raiz\|novo\|dono/nome` | `create_project { name, git }` |
| Conta do GitHub | Entrar com GitHub (topo da árvore Workspace) | `vvpost git login [--token]`, `vvpost git whoami`, `vvpost git logout` | `project_git { op: "account" }` (só ler) |
| Montar um formato | assistente de Novo projeto | `vvpost git setup <formato> --projects a,b [--base dono/nome]` | `project_git { op: "setup", format, projects, base }` |

O `setup` monta o workspace inteiro numa chamada. As páginas de plugin com `repo` no manifesto têm o
mesmo pelo `vvpost.repo`: `projects()`, `init({ project, pasta })` e `{ project }` nas opções do `info`,
`send` e `receive`; a resposta do plugin pode pedir `sync` e `receive` com `project`, e o
`ctx.params.projects` traz o Git de cada projeto. O `projects()` diz também o projeto aberto (`open`) e a principal de
cada Git (`state.defaultBranch`), e o `newProject({ name, git: "raiz" | "novo", pasta })` cria um projeto sem trocar o
que está aberto. Clonar um repositório do conector fica no Explorador: a página não traz para a máquina um repositório
da conta da pessoa. É assim que o [VVBuilder](https://github.com/victorverdoodt/vvpost-plugins/tree/main/official/vvpost-vvbuilder)
escolhe o projeto que recebe uma execução e devolve a entrega ao Git dele.
