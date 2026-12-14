<!-- vvpost:translation-of f2b839b6f7d7 -->
[English](development.md) · **Português**

# Desenvolvimento

Como o código está organizado, como rodar, testar e medir. Para abrir um PR, veja também o
[guia de contribuição](../CONTRIBUTING.pt-BR.md).

## Stack

Electron {{> value package.json#devDependencies.electron major}}, Vite {{> value package.json#devDependencies.vite major}} (via electron-vite), React {{> value package.json#devDependencies.react major}}, TypeScript {{> value package.json#devDependencies.typescript major}} e Tailwind {{> value package.json#devDependencies.tailwindcss major}}.

```
src/
  main/         processo principal (janela, IPC, medição de memória, modo benchmark)
    cli/          CLI `vvpost` para CI/CD (out/main/cli.js)
    mcp/          servidor MCP (out/main/mcp.js) e o toggle dele no app
    webhooks/     servidor local de webhooks (Fastify): caixa de entrada, hooks, assinatura e disparos
    history/      histórico rico de execuções em SQLite (Kysely + node:sqlite, WAL)
    importers/    importadores do Postman, do pacote do VVPost e de OpenAPI/Swagger, com a revisão (planImport)
    bundle/       exportação do pacote do VVPost (.vvpost.bundle.json)
    project/      camada de escrita em lote do projeto (MCP, importador, menus) e a revisão das mudanças da IA
    docs/         PDF da documentação rica
    workspace/    Git Workspace (git do sistema), vault local de segredos e leak guard
    secret-engine/ mock de Secret Managers (porta 4460) e o contrato do módulo Enterprise
    enterprise/   pontos de extensão do módulo Enterprise: Control Plane, execução remota e identidade
    identity.ts   perfil local e registerIdentityProvider
    ux-study.ts   instrumentação local do teste com usuários (--ux-study)
  preload/      ponte contextBridge: a única API que o renderer enxerga (window.vvpost)
  renderer/     interface React; cada painel é um chunk carregado sob demanda
    app/          shell (barra superior, sidebar, status bar, Command Palette, busca no projeto)
    design-system/ tokens e componentes compartilhados
    modules/      um módulo por painel (quick-request, connectors, tests, flow-studio, history...)
  shared/       contrato IPC tipado, usado pelos três lados
packages/
  core/         motor em Node puro (@vvpost/core), usado pelo app, pelo CLI e pelo MCP:
    connectors/   workspace, herança de conectores, variáveis {{VAR}} e auth headless
    http/         dispatcher HTTP (undici, pool de sockets keep-alive)
    scenarios/    matriz de cenários e motor de asserções
    flows/        Context Engine do Flow Studio ($nodes, execução topológica), nó Python e nós de plugin
    plugins/      Plugin SDK: gerenciador de plugins e um processo com sandbox por plugin
    sandbox/      regras de rede de plugins e do nó Python, namespace de rede do Linux
    policy/       limites de disparo para quem dispara sem humano (IA, plugins)
    docs/         modelo e Markdown da documentação rica (app, `vvpost docs` e `generate_docs`)
    recorder.ts   gravador das requisições para o histórico
    session.ts    o motor fora do Electron (CLI e runners); sanitizer.ts, o Secret Sanitizer
  schemas/      JSON Schemas v1 (conector, ambiente, secrets engine, fluxo, plugin, pacote), tipos gerados e validadores
  plugin-sdk/   tipos da API de plugins (@vvpost/plugin-sdk)
plugins/        plugins oficiais: vvpost-plugin-javascript, -graphql, -grpc e -kafka
examples/
  demo-workspace/ projeto de demonstração (com scripts/demo-server.mjs)
bench/
  agentes/      benchmark de agentes com e sem o VVPost (docs/benchmark-agentes.md), com os dados brutos
scripts/
  bench-startup.mjs   mede cold start, RAM em repouso e overhead de disparo contra perf-budgets.json
  bench-modules.mjs   abertura e volta de cada módulo e a primeira execução (roda no fim do bench-startup)
  bench-memory-tour.mjs memória depois de passar por todos os módulos do projeto de demonstração
  e2e-*.mjs           um E2E por área no app real (build de produção em out/): Quick Request, importador
                      do Postman, import de OpenAPI, pacote, Git, auth headless, cenários, editores, Secret Engine, módulo
                      Secrets, Catálogo, documentação rica, Flow Studio, MCP, plugins, CLI, execução
                      remota, acessibilidade, identidade local e corporativa, teste com usuários,
                      primeiros passos, modos da resposta, menus de contexto e webhooks
  demo-server.mjs     API de mentira do projeto de demonstração (porta 4010)
  docs-screenshots.mjs as capturas de docs/assets/screenshots, tiradas do projeto de demonstração
  docs-gifs.mjs       os GIFs de docs/assets/gifs (agente pelo MCP, prévia, PDF e canvas), com ffmpeg
  site-video.mjs      o vídeo do tour do site em site/img (abrir, ler, enviar, testar, agente pelo MCP), com ffmpeg
  ui-mcp.mjs          MCP de UI: um agente dirige o app de verdade e os plugins sem tela (veja abaixo)
  ux-audit.mjs        auditoria visual em 100%, 125% e 150%
  ux-study-report.mjs resumo das sessões do teste com usuários (--ux-study)
  make-icons.mjs      gera os ícones do app a partir de resources/icon.svg
test/                 testes unitários (Vitest)
```

O renderer roda com `sandbox`, `contextIsolation` e sem `nodeIntegration`. Todo canal
IPC novo é declarado em `src/shared/ipc.ts` e exposto explicitamente no preload.

## Comandos

```bash
npm ci
npm run dev         # app com hot reload
npm run typecheck
npm test            # testes unitários (Vitest)
npm run check:changed  # só o que mudou: formato, guardas, tsc dos projetos afetados e os testes relacionados
npm run build       # gera out/
npm run test:e2e    # todos os scripts/e2e-*.mjs em sequência (precisa do build e do git)
node scripts/e2e-flows.mjs           # um E2E só
npm run vvpost -- run --workspace <pasta>  # CLI (precisa do build)
npm run mcp -- --workspace <pasta>   # servidor MCP por stdio (precisa do build)
npm run mcp:ui      # MCP de UI por stdio: dirige o app de verdade sem tela (precisa do build)
npm run bench       # roda o build 5 vezes e compara com as metas; depois mede os módulos
```

No Linux sem display (CI, containers), rode o benchmark e o E2E com `xvfb-run -a`.

### Só o que mudou: `npm run check:changed`

No meio do trabalho, `npm run check:changed` confere em segundos o que a suíte inteira levaria minutos. Ele lê os
arquivos alterados desde o merge-base com `origin/main` (ou `--base <ref>`), mais o working tree e os arquivos novos, e
roda, nesta ordem: o formato (`git diff --check`: espaço no fim da linha, marcador de conflito, linha em branco no fim;
o repositório não tem formatador), o `docs:check` quando a documentação mudou (precisa do build), o `tsc` só dos
projetos que contêm arquivos alterados (`node`, `web`, `core`, em paralelo) e o `vitest related` com os arquivos
alterados, que roda os testes que os importam, mais as guardas que leem o código pelo disco quando a área delas mudou
(tradução, fronteira do motor, tokens). Dependência, `tsconfig` ou a configuração do Vitest alterados rodam tudo.
`--dry-run` mostra o plano sem rodar e `--json` devolve o resultado numa linha. Não substitui o que o CI roda antes do
PR: o build, o E2E e o benchmark.

Um E2E espera o estado da tela, nunca um tempo fixo: no runner do Windows o workspace e o catálogo
chegam segundos depois da janela. Para mostrar ou esconder o explorador, use `setExplorer(win, open)`
de `scripts/e2e-helpers.mjs`, que lê o estado no botão da barra lateral. Olhar a árvore e apertar
`Ctrl+Shift+E` fecha o explorador que estava aberto esperando o catálogo.

O benchmark usa uma pasta de dados temporária por execução (`--user-data-dir`), então roda com o
VVPost aberto e sem o workspace do usuário. O overhead de disparo é medido depois da RAM: 200
requisições a um servidor em loopback pelo caminho do botão Enviar (IPC, herança do conector,
auth por API key, `{{VAR}}`, gravador, Secret Sanitizer e histórico) contra as mesmas pelo Undici
direto no main process; a meta vale para a diferença das medianas. Se o app sair sem reportar, a mensagem diz se foi o lock de
instância única ou se ele fechou antes do primeiro paint.

## Dirigir a interface por um agente: o MCP de UI

O `scripts/ui-mcp.mjs` é um servidor MCP (stdio) para um agente de IA testar a interface sozinho: abre o app de verdade
(o build de produção em `out/`), lê a tela, clica, digita e tira capturas. É ferramenta de desenvolvimento e não vai no
instalador. O `.mcp.json` do repositório o registra como `vvpost-ui` para o Claude Code; em outro cliente, o comando é
`node scripts/ui-mcp.mjs`, rodado no repositório depois de `npm ci && npm run build`.

- **Sem tela e sem o mouse do sistema.** Toda ação vai pelo protocolo de depuração do Chromium (Playwright): clique,
  tecla e rolagem são eventos sintéticos dentro da janela da sessão. No Linux sem `DISPLAY` o servidor sobe um Xvfb só
  dele, então roda em contêiner ou numa sessão na nuvem. No Windows e no macOS as janelas abrem na área de trabalho,
  mas o ponteiro e o teclado continuam com quem está usando a máquina.
- **Em paralelo.** Cada sessão é um VVPost inteiro, com pasta de dados, cofre (chave em arquivo, nunca o keychain) e
  projeto próprios, então várias rodam ao mesmo tempo sem se enxergar: `VVPOST_UI_MCP_MAX` é o teto (8 por padrão).
  As chamadas de uma sessão andam em ordem; sessões diferentes andam juntas.
- **Plugins.** O `ui_open` instala na sessão as pastas de plugin que receber (por exemplo de
  `vvpost-plugins/official`), e o snapshot entra nos iframes das páginas de plugin.

| Ferramenta | O que faz |
| --- | --- |
| `ui_open`, `ui_sessions`, `ui_close` | Abre uma sessão (`workspace`: `"demo"`, um caminho ou nenhum; `plugins`, `locale`, `width`, `height`, `env`, `userDataDir`; `demoApi` sobe a API de mentira do projeto de demonstração para a sessão), lista e fecha |
| `ui_snapshot` | A tela como árvore de acessibilidade, com um `ref` por elemento: a forma barata de ler o estado |
| `ui_click`, `ui_fill`, `ui_press`, `ui_hover`, `ui_drag`, `ui_scroll`, `ui_select`, `ui_files` | Agem num elemento, apontado pelo `ref`, por `role` e `name`, por `text`, `label`, `placeholder` ou `selector` (`frame` para o iframe de um plugin) |
| `ui_screenshot` | Um PNG da janela ou de um elemento, na resposta e em disco (`VVPOST_UI_MCP_OUT`) |
| `ui_wait`, `ui_read`, `ui_eval` | Espera um texto ou um estado, lê um dado de um elemento e roda JavaScript na página ou no processo principal |
| `ui_dialog` | Responde de antemão os diálogos nativos do sistema (abrir pasta, salvar como, caixa de mensagem) |
| `ui_audit` | Confere a tela aberta contra o design system e devolve só os desvios: cor, raio e fonte fora dos tokens, os estilos de botão e de aba em uso, texto cortado, filtro ou busca espremidos (o texto escolhido ou o placeholder não cabe), dois estados vazios lado a lado (o do módulo e o do inspector), controle fora da janela, controle sem nome acessível, alvo menor que 24 px, contraste abaixo de 4,5:1, rótulo no idioma errado e, com `focus`, as paradas sem anel de foco |
| `ui_sweep` | Clica os controles de uma região, um a um, e diz o que cada clique mudou; controle que não muda nada é candidato a botão morto, e os destrutivos são pulados. Com `audit`, passa a auditoria de padrão depois de cada clique que muda a tela e devolve só o desvio que aquele clique trouxe (menu, diálogo, aba, estado de erro) |
| `ui_logs` | Erros e avisos do console, exceções da página, quedas e os links externos que o app pediu para abrir (nenhum navegador abre) |

Os refs valem até o próximo `ui_snapshot`. Diálogo nativo sem resposta combinada pelo `ui_dialog` volta cancelado e fica
anotado no `ui_logs`, então nenhuma janela do sistema fica aberta. O `node scripts/e2e-ui-mcp.mjs` é o teste: três
sessões ao mesmo tempo, uma delas com uma página de plugin. O `node scripts/e2e-ui-audit.mjs` roda o `ui_audit` em todos
os módulos, na janela padrão e na mínima, e falha com qualquer desvio do padrão: tela nova entra na conferência
sozinha.

## Idioma da interface

A interface fala português do Brasil e inglês. O texto em português do código é a chave:
`t('Configurações')` de `src/renderer/src/i18n` devolve o próprio texto em português e procura no
catálogo inglês (`src/renderer/src/i18n/en/<área>.ts`) no outro idioma. O catálogo inglês é um chunk à
parte, carregado antes do primeiro render só quando o idioma é inglês.

- Variáveis: `t('Abrir {name}', { name })`. Plural: `t('{n} arquivo', { n, plural: '{n} arquivos' })`,
  com `{ one, other }` no catálogo. Mesmo português, inglês diferente: `t('Abrir', { ctx: 'arquivo' })`
  procura `arquivo|Abrir`. Com elementos no meio: `tr('Liga com {flag}', { flag: <code>…</code> })`.
- O `test/i18n.test.ts` falha quando um `t()` não tem inglês, quando o catálogo tem sobra, quando as
  variáveis não batem e quando um arquivo já traduzido volta a ter texto de interface fora do `t()`
  (`node scripts/i18n-scan.mjs --files` lista o que falta). Texto que não é para pessoas (HTML gerado,
  código, unidade) leva `// i18n-ignore` na linha.
- O main resolve o idioma: Configurações → Idioma, depois `VVPOST_LOCALE`, depois o idioma do sistema
  (português para `pt*`, inglês para os outros). Ele chega ao renderer como argumento da janela; trocar
  reabre a janela. O CLI segue `VVPOST_LOCALE`, depois `LC_ALL`, `LC_MESSAGES` e `LANG`, depois o idioma
  do sistema. O motor (`@vvpost/core`) tem o catálogo inglês dele em `packages/core/src/i18n-en.ts`.
- O `npm run test:e2e` e o `npm test` fixam `VVPOST_LOCALE=pt-BR`, porque os testes procuram o texto em
  português; o `scripts/e2e-locale.mjs` cobre o inglês e a troca de idioma.
- O `docs:screenshots` e o `docs:gifs` tiram as capturas em inglês com `VVPOST_LOCALE=en` (em
  `docs/assets/screenshots/en` e `docs/assets/gifs/en`, usadas pelos docs em inglês) e as em português
  sem ela.
- O `npm run docs` grava os `.md` do repositório (README, `docs/`, READMEs dos pacotes) e as imagens
  dos diagramas a partir do projeto VVPost em `vvpost/` (fontes em `vvpost/docs/repo/`), e põe em dia com o
  código o contrato do backend do próprio VVPost (`vvpost/contrato.obk`), com o extrator de Node.js montado de
  `packages/extractors`. O `npm run docs:check` falha quando um deles está fora de dia ou um objeto do contrato
  sumiu do código
  ([Arquivos do repositório](documentation.pt-BR.md#arquivos-do-repositório)).
- O `npm run site:benchmark` gera o gráfico do benchmark dos agentes (`site/img/benchmark-*.svg` e
  `site/pt-BR/img/benchmark-*.svg`, tema claro e escuro, usados no README e no site) a partir das tabelas de
  `docs/benchmark-agentes(.pt-BR).md`. Mudou um número na tabela, rode de novo: o `test/benchmark-chart.test.ts`
  reprova SVG desatualizado.

## Retorno: aviso, balão ou painel

Onde uma mensagem vai depende do que a pessoa faz com ela em seguida. Os componentes ficam em
`src/renderer/src/design-system/feedback`.

- **Aviso** (`useToast()`): confirmação, alerta ou erro curto ("Salvo"). Dura 4 s (8 s em erro), deixa o clique
  atravessar e empilha no máximo 4, para nunca trancar a tela e nunca ser o único lugar de algo que a pessoa vai
  precisar depois.
- **O que a pessoa copia ou abre depois não vai num aviso que some.** Arquivo salvo ou exportado fora do workspace,
  comando ou id vai com `copy` (botão Copiar; o aviso fica até a pessoa dispensar e o texto pode ser selecionado), ou
  `keep` quando não há o que copiar. O `test/toast-rule.test.ts` falha em aviso com `{path}`, `{command}` ou `{cmd}`
  sem `copy`.
- **Balão do chat de plugin**: resposta de plugin com `copy`, `chat` ou `draft` abre o balão, com o bloco de copiar, a
  conversa ou o pedido para editar, em vez de um aviso ([Plugins](plugins.pt-BR.md)).
- **No painel** (`ErrorNotice`, a linha de mensagem do próprio painel): erro ou resultado que pertence ao que está na
  tela e fica ali enquanto a pessoa trabalha nele.

## Metas de desempenho

As metas ficam em `perf-budgets.json` e o CI roda o benchmark em Linux e
Windows a cada push. Uma meta com `enforce: true` reprova o build quando é estourada.

| Métrica | Meta | Medido (Linux, xvfb) | No CI |
| --- | --- | --- | --- |
| Cold start (spawn até o primeiro paint) | < {{> value perf-budgets.json#coldStartMs.max}} ms | ~410 ms | reprova |
| RAM em repouso (soma de todos os processos) | < {{> value perf-budgets.json#idleMemoryMB.max}} MB | ~84 MB (memória privada; ~130 MB no runner Windows) | reprova |
| Overhead de disparo (Quick Request além do Undici direto) | < {{> value perf-budgets.json#dispatchOverheadMs.max}} ms | ~2,4 ms | reprova |

A RAM é a memória privada do app: private bytes no Windows (o mesmo número do
Gerenciador de Tarefas) e, no Linux, `Pss_Anon` + `Pss_Shmem` de `/proc/<pid>/smaps_rollup`.
Fica de fora o que o PSS inteiro conta a mais: as páginas do próprio binário do Electron e das
bibliotecas (~130 MB num app parado), que o kernel pode descartar e reler do disco. O rodapé do
app mostra o mesmo número, e o benchmark do Linux também reporta o PSS inteiro (~223 MB).

O app usa composição por software, com o processo de GPU dentro do main, o que tira
~77 MB da RAM em repouso. Para usar a aceleração por hardware, abra o VVPost com
`VVPOST_GPU=1`. O network service também roda dentro do main (`NetworkServiceInProcess2`), sem o
processo utilitário, o que tira ~20 MB; `VVPOST_NETWORK_PROCESS=1` volta ao processo à parte. Uma
página vazia do Electron {{> value package.json#devDependencies.electron major}} com a mesma configuração ocupa ~158 MB de PSS no Linux,
~120 MB deles páginas do binário do Electron.

Sem aceleração, o app também desliga o DirectComposition e o SwiftShader, e o main faz uma coleta
completa do V8 1,5 s depois do load da janela (`src/main/boot-gc.ts`): o espaço jovem que cresceu
no boot volta ao sistema em vez de ficar reservado. No runner Windows os dois levaram a RAM em
repouso de ~148 para ~130 MB e, no Linux, de ~95 para ~84 MB; o heap do V8 no main em repouso sai
no benchmark como `mainHeapMB` (~14 MB). `VVPOST_BOOT_GC=0` desliga a coleta.
