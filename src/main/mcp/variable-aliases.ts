import type { LoadedWorkspace } from '@vvpost/core/connectors/workspace'

/**
 * O variableAliases de execute_dry_run e execute_flow: o conector cita {{LOJA_API_KEY}}, mas o ambiente
 * guarda LOJA_APIKEY. Só naquela chamada, o nome que falta lê o valor do outro, do mesmo ambiente, sem
 * gravar nada e sem o valor passar pela IA (decisão do Victor, 07/12). A correção de verdade continua sendo
 * acertar o nome no conector ou no ambiente; a resposta diz isso.
 */
export interface VariableAliasUse {
  from: string
  to: string
  environments: string[]
}

export class VariableAliasError extends Error {
  constructor(
    message: string,
    readonly hint?: string
  ) {
    super(message)
  }
}

const NAME = /^[A-Za-z_$][\w.$-]*$/

/** As referências {{X}} de um texto (com o prefixo $totp: tirado). */
function refsOf(text: string): Set<string> {
  const out = new Set<string>()
  for (const m of text.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)) out.add(m[1]!.replace(/^\$totp:/, '').trim())
  return out
}

/**
 * O workspace com os apelidos aplicados, numa cópia (o workspace em cache não muda). `sources` é o que pode
 * citar o nome que falta: a configuração do conector (auth, baseUrl, headers), sem os endpoints e cenários,
 * que a IA já pode mudar com overrides.
 */
export function applyVariableAliases(
  ws: LoadedWorkspace,
  raw: unknown,
  environmentIds: readonly string[],
  sources: readonly unknown[]
): { ws: LoadedWorkspace; used: VariableAliasUse[] } {
  if (raw === undefined) return { ws, used: [] }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new VariableAliasError('variableAliases é um objeto com o nome que o conector cita como chave e o do ambiente como valor')
  }
  const pairs = Object.entries(raw as Record<string, unknown>)
  if (!pairs.length) return { ws, used: [] }
  if (!environmentIds.length) throw new VariableAliasError('variableAliases precisa de um ambiente: o valor vem do ambiente escolhido')
  const cited = new Set<string>()
  for (const s of sources) for (const name of refsOf(JSON.stringify(s ?? null))) cited.add(name)
  const environments = new Map(ws.environments)
  const secrets: LoadedWorkspace['secrets'] = { ...ws.secrets }
  const used: VariableAliasUse[] = []
  for (const [from, to] of pairs) {
    if (typeof to !== 'string' || !NAME.test(from) || !NAME.test(to)) {
      throw new VariableAliasError(`variableAliases tem um nome de variável inválido (${from} → ${String(to)})`)
    }
    if (from === to) throw new VariableAliasError(`variableAliases aponta ${from} para ele mesmo`)
    if (!cited.has(from)) {
      throw new VariableAliasError(
        `o conector não cita {{${from}}} na auth nem na configuração (variableAliases)`,
        cited.size ? `o conector cita: ${[...cited].map((n) => `{{${n}}}`).join(', ')}` : undefined
      )
    }
    for (const id of environmentIds) {
      const env = environments.get(id)!
      if (env.variables[from]) {
        throw new VariableAliasError(`o ambiente "${id}" já define ${from}; o variableAliases só vale para a variável que falta`)
      }
      const target = env.variables[to]
      if (!target) {
        throw new VariableAliasError(`o ambiente "${id}" não tem ${to} (variableAliases de ${from})`, `variáveis de "${id}": ${Object.keys(env.variables).join(', ')}`)
      }
      environments.set(id, { ...env, variables: { ...env.variables, [from]: target } })
      const local = secrets[id]
      if (local?.[to] !== undefined) secrets[id] = { ...local, [from]: local[to]! }
    }
    used.push({ from, to, environments: [...environmentIds] })
  }
  return { ws: { ...ws, environments, secrets }, used }
}

// As mensagens nunca põem ":" ou "=" depois de um nome: LOJA_API_KEY: x pareceria credencial ao sanitizador.

/** O aviso que acompanha a resposta: valeu só nesta chamada, e o que corrigir para não precisar mais. */
export function variableAliasNote(used: readonly VariableAliasUse[]): { variableAliases: VariableAliasUse[]; variableAliasesNote: string } | undefined {
  if (!used.length) return undefined
  return {
    variableAliases: [...used],
    variableAliasesNote: `só nesta chamada, nada foi gravado: ${used.map((u) => `{{${u.from}}} leu ${u.to}`).join(', ')}. Para não precisar mais, corrija o nome no conector (edit_project) ou peça a correção do nome no ambiente`
  }
}
