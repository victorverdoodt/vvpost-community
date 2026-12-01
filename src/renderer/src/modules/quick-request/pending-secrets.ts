import { namesInScripts, referencedVariables } from '@vvpost/core/connectors/references'
import type { CatalogConnector, ConnectorCatalog } from '@shared/ipc'
import { activeHeaders, type RequestDraft } from './draft'

type CatalogEnvironment = ConnectorCatalog['environments'][number]

/**
 * As variáveis que esta requisição usa de fato: a URL, os headers e o corpo da aba, os scripts
 * dela e do endpoint e, do conector, a baseUrl, os headers, o mTLS e a auth herdada (com a
 * requisição de login). `names`: os nomes que os scripts podem citar sem {{ }}.
 */
function usedBy(draft: RequestDraft | undefined, connector: CatalogConnector | null | undefined, names: readonly string[]): { connector: Set<string>; draft: Set<string> } {
  const endpoint = connector && draft?.endpointId ? connector.endpoints.find((e) => e.id === draft.endpointId) : undefined
  const own = new Set<string>(connector?.variables ?? [])
  // Endpoint público (requiresAuth: false) vai sem a auth do conector, a não ser que a aba peça.
  const anonymous = endpoint?.requiresAuth === false && !endpoint.plugin && !draft?.withAuth
  if (!anonymous) for (const name of connector?.authVariables ?? []) own.add(name)
  const fromDraft = new Set<string>()
  if (draft) {
    referencedVariables(
      [draft.url, activeHeaders(draft), draft.body, (draft.formRows ?? []).filter((r) => r.enabled), draft.graphql ?? {}, draft.pluginConfig ?? {}],
      fromDraft
    )
    const scripts = [draft.scripts?.pre, draft.scripts?.post, endpoint?.scripts?.pre, endpoint?.scripts?.post]
    referencedVariables(scripts, fromDraft)
    namesInScripts(scripts, names, fromDraft)
  }
  return { connector: own, draft: fromDraft }
}

/**
 * Dos segredos sem valor do ambiente, os que esta requisição usa de fato. Um segredo que só outros
 * conectores ou fluxos-base usam não aparece: o aviso é do que falta para esta requisição, não do
 * ambiente inteiro.
 */
export function pendingSecrets(missing: readonly string[], draft: RequestDraft | undefined, connector: CatalogConnector | null | undefined): string[] {
  if (!missing.length) return []
  const used = usedBy(draft, connector, missing)
  return missing.filter((name) => used.connector.has(name) || used.draft.has(name))
}

/**
 * As variáveis que a requisição usa e o ambiente ativo (ou a falta dele) não define: a regra da
 * prontidão do CLI e do MCP (connectorVariables), que bloqueia o mesmo que este aviso mostra. Do
 * conector, toda variável que falta; da aba, só as que algum ambiente do projeto declara (as outras
 * podem vir de um fluxo de preparação ou de um nó anterior).
 */
export function pendingVariables(
  environment: CatalogEnvironment | null,
  environments: readonly CatalogEnvironment[],
  draft: RequestDraft | undefined,
  connector: CatalogConnector | null | undefined
): { name: string; definedIn: string[] }[] {
  // Catálogo sem os nomes (versão antiga do main): sem base para avisar.
  if (environment && !environment.variables) return []
  const declared = new Map<string, string[]>()
  for (const env of environments) for (const name of env.variables ?? []) declared.set(name, [...(declared.get(name) ?? []), env.name])
  const used = usedBy(draft, connector, [...declared.keys()])
  const has = new Set(environment?.variables ?? [])
  const names = new Set([...used.connector, ...[...used.draft].filter((n) => declared.has(n))])
  return [...names]
    .filter((name) => !has.has(name))
    .sort()
    .map((name) => ({ name, definedIn: declared.get(name) ?? [] }))
}
