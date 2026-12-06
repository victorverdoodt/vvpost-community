<!-- vvpost:translation-of 9aabc6563488 -->
[English](CONTRIBUTING.md) · **Português**

# Contribuindo com o VVPost

Obrigado pelo interesse! Este guia explica como propor mudanças no VVPost Community. Ao
participar, você concorda em seguir o [código de conduta](CODE_OF_CONDUCT.pt-BR.md).

## Antes de começar

- **Bugs:** procure nas [issues](https://github.com/victorverdoodt/vvpost-community/issues) se já foi
  relatado; se não, abra uma com o modelo de bug, passos para reproduzir e a versão.
- **Recursos novos:** abra uma issue com o modelo de sugestão antes de escrever código grande.
  Assim combinamos o desenho e evitamos trabalho perdido. A [arquitetura](docs/architecture.pt-BR.md) e o
  [modelo de segurança](docs/security-model.pt-BR.md) explicam os contratos que o código segue.
- **Vulnerabilidades:** nunca em issue pública. Veja [SECURITY.md](SECURITY.pt-BR.md).

## Ambiente de desenvolvimento

Requisitos: Node.js {{> value package.json#engines.node version}}+, Git e, para o nó Python, Python 3.

```bash
git clone https://github.com/victorverdoodt/vvpost-community.git
cd vvpost-community
npm ci
npm run dev
```

A organização do código e todos os comandos estão em [docs/development.md](docs/development.pt-BR.md).

## Antes de abrir o PR

Rode o mesmo que o CI roda:

```bash
npm run typecheck
npm test
npm run build
npm run test:e2e   # no Linux sem display: xvfb-run -a npm run test:e2e
npm run bench      # no Linux sem display: xvfb-run -a npm run bench
```

Uma meta de `perf-budgets.json` com `enforce: true` reprova o build. Se a sua mudança mexe no
cold start ou na RAM em repouso, diga no PR o antes e o depois do benchmark.

## Regras do projeto

Algumas regras sustentam as garantias do VVPost; o PR que as quebra não entra:

- **Segredos nunca saem em claro.** Quem cria um caminho de saída novo (arquivo, IPC, log, rede,
  resposta para a IA) acrescenta o caso em `test/secret-leaks.test.ts`
  ([garantias](docs/security-model.pt-BR.md#garantias-contra-vazamento-de-segredos)).
- **O motor é Node puro.** `packages/core` não importa Electron nem o renderer, e
  `test/core-boundary.test.ts` confere isso. O app, o CLI e o MCP chamam o mesmo motor.
- **IPC explícito.** Todo canal novo é declarado em `src/shared/ipc.ts` e exposto no preload. O
  renderer roda com `sandbox` e `contextIsolation`, sem `nodeIntegration`.
- **Schemas versionados.** Mudança incompatível num schema exige versão nova e migração
  ([versionamento](docs/architecture.pt-BR.md#versionamento-dos-esquemas)).
- **Interface pelo design system.** Componentes e tokens de
  `src/renderer/src/design-system` (`tokens/tokens.css` é a única fonte de cores, fontes e raios); nada
  de cor ou botão feito à mão.
- **Sem lógica proprietária.** O core só define pontos de extensão para o módulo Enterprise
  ([pontos de extensão](docs/architecture.pt-BR.md#pontos-de-extensão-para-o-módulo-enterprise)); regra de negócio
  comercial não entra neste repositório.

## Commits e pull requests

- Um PR por assunto, pequeno o bastante para revisar. Mudanças de interface trazem um print.
- Mensagens de commit em português, descrevendo o que muda e por quê.
- Atualize a documentação no mesmo PR: o guia em `docs/` que o recurso afeta. A documentação é
  primeiro em inglês (`nome.md`), com a versão em português ao lado (`nome.pt-BR.md`); mantenha as
  duas iguais, e cada uma tem o link para a outra no topo.
- Os `.md` são gerados pelo próprio VVPost: edite a fonte em `vvpost/docs/repo/` (mesmo caminho),
  rode `npm run docs` e faça o commit dos dois. O `npm run docs:check` (e o CI) falha quando um arquivo
  está fora de dia, e no GitHub um workflow regenera e faz o commit sozinho. Veja
  [Arquivos do repositório](docs/documentation.pt-BR.md#arquivos-do-repositório).
- Preencha o modelo de PR, inclusive o que foi verificado.

## Releases

A versão mora no `package.json` da raiz. Não a troque num PR comum: o merge de uma troca de versão na
`main` publica uma release. Para lançar, um PR com `npm run version:set X.Y.Z` (que atualiza junto o
lockfile, o pacote do CLI, os READMEs e o site); no merge, a tag `vX.Y.Z` e a release saem sozinhas.
Detalhes em [docs/packaging.pt-BR.md](docs/packaging.pt-BR.md#workflow-de-release).

## Licença das contribuições

O VVPost Community é Apache 2.0. Ao contribuir, você licencia a sua contribuição nos mesmos
termos. O
projeto pede a assinatura de um CLA (Contributor License Agreement, no modelo do Apache ICLA)
antes do primeiro merge de quem contribui de fora. O texto e o passo a passo estão em
[docs/CLA.md](docs/CLA.pt-BR.md): no primeiro PR, um bot pede que você responda com
`Li o CLA e concordo com os termos.`, e a assinatura vale para os próximos PRs.
