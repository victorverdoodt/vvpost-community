---
name: vvpost-renomear-integracao
description: "Renomeia um serviço ou integração no projeto do VVPost (conector, variáveis, hosts, páginas) e no código. Use quando uma API muda de nome."
---

# Renomear uma integração

Ferramentas: edit_project. Chame direto nas formas abaixo (argumento errado: o erro traz o formato); se o seu agente carrega definições sob demanda, carregue estas de uma vez.

1. **Uma** op: `edit_project { ops: [{ op: "rename", from: "<Nome antigo>", to: "<Nome novo>" }] }`, sem `dryRun` e sem
   `find_references` antes. Ela muda o id do conector, as variáveis (o valor da secreta vai junto no cofre) e o nome em
   todas as caixas (TransNorte, transnorte, TRANSNORTE) nos fluxos, schemas e páginas.
2. No mesmo lote, o que não é só o nome: `writePage { file, edits }` para a nota "antiga X". O host com o nome
   (api.transnorte → api.nortelog) já vai junto; a resposta mostra o novo em `renamed[].connector.baseUrl`, e só o que
   for diferente disso (outro domínio, outra versão) pede `patchConnector` ou `setVariable`. O host novo pede revisão da pessoa: é esperado.
3. A resposta traz em `renamed[].codeCommand` um comando pronto (sed e git mv, caminhos da raiz do repositório): rode-o como está,
   da raiz, e depois só os testes. Sem ele (muitos arquivos), `renamed[].inCode` lista onde trocar.
4. Não releia o catálogo nem rode grep depois: a resposta da escrita já diz o que mudou, e `note` confirma quando o nome
   antigo sumiu do projeto (`nearMisses` só lista o que ficou).
