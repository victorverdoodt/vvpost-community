import { namesInScripts, referencedVariables } from './references'
import type { ResolvedConnector } from './resolve'

/**
 * O que um conector usa do ambiente em toda requisição: baseUrl, basePath, headers, mTLS e os
 * nomes citados nos scripts; e, à parte, o que a auth usa (uma requisição anônima não a manda).
 * Uma regra só para o aviso do Quick Request no app e para a prontidão do CLI e do MCP: o que um
 * avisa e o outro bloqueia não pode divergir.
 */
export function connectorVariables(c: ResolvedConnector, names: Iterable<string>): { variables: Set<string>; auth: Set<string> } {
  const variables = referencedVariables([c.baseUrl ?? '', c.basePath, c.headers, c.tls?.config ?? {}])
  namesInScripts(c.scripts.flatMap((s) => [s.pre, s.post]), names, variables)
  const auth = c.auth ? referencedVariables(c.auth.config) : new Set<string>()
  return { variables, auth }
}
