# Editores de jogos no Living Project

O VVPost lista cenas versionadas, recebe pedidos de agentes e pede autorização local por operação. O adaptador fornecido trabalha em uma cópia temporária do commit. O editor aberto não muda de branch. Alterações não salvas na memória do editor não entram nessa cópia.

## Primeiro teste, sem instalar uma engine

1. Use um projeto Git com pelo menos um commit e uma cena. O detector procura `project.godot` e arquivos .tscn ou .scn, `ProjectSettings/ProjectVersion.txt` e arquivos .unity, ou um .uproject e mapas .umap.
2. No diretório do código do VVPost, execute um dos comandos abaixo com Python 3.11 ou mais recente e Git no PATH. Substitua as versões pelos valores instalados. A versão é informada pelo operador.
3. No VVPost, abra o projeto e entre em **MCP → Editores de jogos → Detectar projetos no Git**. Selecione o marcador e cole a chave do terminal no campo local. Nunca coloque a chave no chat, na documentação ou no repositório.
4. Habilite **Inspecionar** e clique em **Vincular editor**. O vínculo e a fila ficam em memória durante a sessão. Peça à Central que liste as cenas e solicite a inspeção de uma delas.
5. Clique em **Atualizar fila**, confira o agente, a cena e a revisão completa e autorize uma execução. O resultado da inspeção é o tamanho do arquivo versionado em bytes. Não valida a cena dentro da engine.
6. Para desconectar, revogue o acesso e encerre o processo local. A próxima inicialização gera uma chave nova.

```sh
python scripts/editor_adapter.py godot "/projetos/jogo" --version 4.4
python scripts/editor_adapter.py unity "/projetos/jogo" --version 6000.0 --licensed
python scripts/editor_adapter.py unreal "/projetos/jogo" --version 5.5
```

Rode apenas uma instância por porta. A porta padrão é 48731. Use `--port` para trocar. O serviço escuta somente em 127.0.0.1. Não publique essa porta. O agente remoto usa o relay autenticado do VVPost. Na Central local, a CLI usa o perfil de orquestração.

## Executores

| Motor | Configuração local | O que o teste faz |
| --- | --- | --- |
| Godot | Adicione `--binary /caminho/godot` | Abre a cena sem interface por dois quadros. É um teste de inicialização, não uma avaliação visual. |
| Unity | Adicione `--binary /caminho/Unity --licensed` | Roda a suíte EditMode do projeto com o Test Framework. A flag confirma que o operador já configurou a licença. Não ativa nem copia uma licença. |
| Unreal Engine | Adicione `--binary /caminho/UnrealEditor-Cmd` | Solicita os testes de automação do grupo Project sem GPU. Requer testes registrados e um projeto que possa abrir a partir dos arquivos versionados. |

Unity e Unreal executam testes do projeto inteiro. O código de saída do executável indica o resultado do processo. Confira o relatório da suíte para saber quais testes rodaram. Não trate ausência de testes como validação da cena.

No Godot, `--preset NOME` habilita a exportação de depuração. Instale os templates no executor. Para Docker, substitua `--binary` por `--image nome@sha256:DIGEST` com uma imagem local Linux contendo o binário godot. O contêiner recebe somente a cópia e a pasta de saída, sem rede ou socket Docker. No modo nativo, o executável roda como o usuário local. Uma pasta temporária separa os arquivos, mas não é uma barreira de segurança. Só autorize revisões e executores confiáveis.

### Operações específicas do projeto

Para testes próprios, capturas, builds ou alterações preparadas, use respectivamente `--test`, `--capture`, `--build` ou `--apply` com o caminho de um executável confiável fora do repositório. O adaptador verifica o hash desse executável antes de usá-lo. Um executável configurado tem prioridade sobre os padrões e roda localmente, inclusive quando uma imagem foi configurada.

O executável recebe quatro argumentos separados, sem shell. São a pasta temporária, a cena relativa, a pasta de saída e o commit. Ele deve terminar com zero para sucesso. Para uma captura, produza capture.png. Para uma mudança, edite somente a cópia. O adaptador gera review.tar para revisão manual. O agente não envia comandos, caminhos de executáveis, patches ou scripts. Os arquivos permanecem em ~/.vvpost-editor/ID ou na pasta escolhida por `--output`. Revise imagens antes de compartilhar. Somente o identificador SHA-256 da captura é transmitido.

## Agentes e VVBuilder

- `engine_list` devolve a revisão, a lista de cenas e as ações permitidas pelo usuário. O executor também precisa oferecer a ação.
- `engine_request` recebe task, revision, scene e operation. Repita o mesmo identificador de tarefa para consultar a mesma solicitação. O prazo de 15 minutos inclui a espera pela pessoa.
- `engine_result` recebe id. Consulte na mesma conversa ou sessão do agente. Um resultado unknown significa que o editor pode ter recebido a operação. Confira a pasta de saída antes de repetir.
- No worker do VVBuilder, `engine_request` do MCP de canal usa apenas revision, scene e operation. A execução e o ID da pergunta identificam a tarefa. Deixe a Central do VVPost com uma conversa aberta, o plugin VVBuilder ativo e o mesmo commit no checkout local. O aplicativo recebe a pergunta pela caixa e devolve um recibo no canal da execução. Use canal_ler para acompanhar. Uma branch diferente precisa ser revisada e aberta pelo usuário.
- Para citar o resultado numa página, copie o result.json revisado para a pasta de documentação do projeto. Use `{{> value docs/evidence/result.json#revision}}` e `{{> value docs/evidence/result.json#ok}}`. Não grave a chave ou o diretório do usuário no arquivo.

## Adaptador para um editor já aberto

Um servidor MCP local compatível pode substituir o adaptador de linha de comando. O cliente usa Streamable HTTP com respostas JSON na rota /mcp, protocolo 2025-06-18 e autorização Bearer. O servidor deve validar a identidade do projeto, recusar arquivos não salvos, serializar escritas e conferir novamente a revisão ao aplicar a operação.

- `editor_status` recebe um objeto vazio e retorna engine, root absoluto, version, revision, dirty, license e operations. A raiz é conferida apenas localmente.
- `editor_inspect`, `editor_test`, `editor_build`, `editor_capture` e `editor_apply` recebem engine, scene, revision, id e expires em milissegundos Unix. Retornam id, revision, ok e opcionalmente count ou artifact (SHA-256). As demais propriedades são descartadas.
- `notifications/cancelled` solicita interrupção. Cancelar não desfaz efeitos já realizados. Se a conexão cair, confira o estado no editor antes de criar outro pedido.

O adaptador incluído não injeta plugins nos editores nem controla janelas abertas. Conectar um servidor de terceiros exige que ele implemente esse contrato. Sem um executor configurado, somente a inspeção está disponível.
