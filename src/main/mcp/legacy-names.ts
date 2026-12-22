import { COMMAND_TOOL_RENAMES } from '@vvpost/core/plugins/commands'

/**
 * Os nomes do MCP de antes do contrato em inglês (0.5.56-beta). Um relay já pareado e os prompts salvos ainda chamam
 * proximo_pedido, executar { acao: "vvbuilder_pegar_tarefa" } ou unlock { chave }: o servidor aceita esses nomes por
 * um ciclo, faz a chamada pelo nome novo e avisa na resposta qual usar. Sai na versão de LEGACY_UNTIL.
 */
export const LEGACY_UNTIL = '0.6.0'

/** Nome antigo → nome de agora, das ferramentas do VVPost, da fila do relay e dos comandos dos plugins. */
export const LEGACY_TOOL_NAMES: Readonly<Record<string, string>> = {
  enviar_arquivo: 'upload_file',
  iniciar_projeto: 'start_project',
  ver_resultado: 'view_result',
  juntar_resultado: 'merge_result',
  trazer_arquivos: 'restore_files',
  proximo_pedido: 'relay_receive',
  responder_pedido: 'relay_reply',
  baixar_anexo: 'relay_download_attachment',
  ...COMMAND_TOOL_RENAMES
}

/** As quatro do gate antigo: no relay direto elas viram atalhos para as ferramentas, anunciados até LEGACY_UNTIL. */
export const LEGACY_GATE_TOOLS: readonly string[] = ['instrucoes', 'listar_acoes', 'esquema', 'executar']

/** Os nomes antigos da fila que o relay direto anuncia junto, com o esquema antigo, para o prompt salvo achá-los. */
export const LEGACY_QUEUE_TOOLS: readonly string[] = ['proximo_pedido', 'responder_pedido', 'baixar_anexo']

export const legacyName = (name: string): string | undefined => (Object.hasOwn(LEGACY_TOOL_NAMES, name) ? LEGACY_TOOL_NAMES[name] : undefined)

/** A linha que vai no fim da resposta de uma chamada com nome antigo (em inglês, como o contrato). */
export function legacyNotice(changes: readonly string[]): string {
  return `Deprecated names: ${changes.join('; ')}. VVPost accepts them until ${LEGACY_UNTIL}; use the new names.`
}

/** O texto do instrucoes antigo no relay direto: a troca de nomes e por onde começar agora. */
export function legacyGuide(available: ReadonlySet<string>): string {
  const pairs = Object.entries(LEGACY_TOOL_NAMES).filter(([, now]) => available.has(now))
  return [
    'This VVPost exposes the relay tools directly: call each tool by its name instead of executar { acao }.',
    'Start with relay_receive for chat requests and vvbuilder_list_tasks / vvbuilder_claim_task for pipeline steps; step tools take the token argument directly.',
    `Renamed tools: ${pairs.map(([old, now]) => `${old} → ${now}`).join(', ')}.`,
    `instrucoes, listar_acoes, esquema and executar keep working until ${LEGACY_UNTIL}.`
  ].join('\n')
}
