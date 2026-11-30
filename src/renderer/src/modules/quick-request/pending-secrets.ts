import { namesInScripts, referencedVariables } from '@vvpost/core/connectors/references'
import type { CatalogConnector } from '@shared/ipc'
import { activeHeaders, type RequestDraft } from './draft'

/**
 * Dos segredos sem valor do ambiente, os que esta requisição usa de fato: a URL, os headers e o
 * corpo da aba, os scripts dela e do endpoint e, do conector, a baseUrl, os headers, o mTLS e a
 * auth herdada (com a requisição de login). Um segredo que só outros conectores ou fluxos-base
 * usam não aparece: o aviso é do que falta para esta requisição, não do ambiente inteiro.
 */
export function pendingSecrets(missing: readonly string[], draft: RequestDraft | undefined, connector: CatalogConnector | null | undefined): string[] {
  if (!missing.length) return []
  const endpoint = connector && draft?.endpointId ? connector.endpoints.find((e) => e.id === draft.endpointId) : undefined
  const used = new Set<string>(connector?.variables ?? [])
  // Endpoint público (requiresAuth: false) vai sem a auth do conector, a não ser que a aba peça.
  const anonymous = endpoint?.requiresAuth === false && !endpoint.plugin && !draft?.withAuth
  if (!anonymous) for (const name of connector?.authVariables ?? []) used.add(name)
  if (draft) {
    referencedVariables(
      [draft.url, activeHeaders(draft), draft.body, (draft.formRows ?? []).filter((r) => r.enabled), draft.graphql ?? {}, draft.pluginConfig ?? {}],
      used
    )
    const scripts = [draft.scripts?.pre, draft.scripts?.post, endpoint?.scripts?.pre, endpoint?.scripts?.post]
    referencedVariables(scripts, used)
    namesInScripts(scripts, missing, used)
  }
  return missing.filter((name) => used.has(name))
}
