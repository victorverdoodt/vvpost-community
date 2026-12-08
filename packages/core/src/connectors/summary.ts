import type { ConnectorAuth } from '@vvpost/schemas'
import type { CatalogConnector, ConnectorCatalog, HttpMethod } from '../types'
import { joinPath, resolveConnector } from './resolve'
import { isProtectedEnvironment } from '../policy/protected'
import { environmentValues, type LoadedWorkspace } from './workspace'
import { connectorVariables } from './used-variables'
import { databaseScheme } from '../database/url'
import { t } from '../i18n'

/** O que o renderer vê do workspace: modelos com {{VAR}}, nunca valores de segredo. */
export function summarizeWorkspace(ws: LoadedWorkspace): ConnectorCatalog {
  // Nomes de todos os ambientes: um script cita a variável pelo nome, não por {{VAR}}.
  const names = new Set([...ws.environments.values()].flatMap((e) => Object.keys(e.variables)))
  const connectors: CatalogConnector[] = [...ws.connectors.values()].map((raw) => {
    try {
      const c = resolveConnector(raw.id, ws.connectors)
      const shared = ws.shared?.get(raw.id)
      const file = ws.connectorFiles.get(raw.id)
      return {
        id: c.id,
        name: c.name,
        ...(shared && { shared }),
        chain: c.chain,
        ...(file && { file }),
        ...(ws.flowSources?.has(raw.id) && { asFlow: true as const }),
        baseUrl: c.baseUrl === undefined ? undefined : joinPath(c.baseUrl, c.basePath),
        headers: Object.entries(c.headers).map(([name, value]) => ({ name, value })),
        auth: c.auth && { type: c.auth.config.type, from: c.auth.from, summary: describeAuth(c.auth.config) },
        tlsFrom: c.tls?.from,
        ...(c.tls?.config.insecure && { insecureTls: true as const }),
        ...usedVariables(c, names),
        ...(c.scripts.length && { scripts: c.scripts }),
        endpoints: c.endpoints.map((e) => ({
          id: e.id,
          name: e.name,
          ...(ws.flowSources?.has(`${raw.id}/${e.id}`) && { flowFile: ws.flowSources.get(`${raw.id}/${e.id}`) }),
          ...(ws.querySources?.has(`${raw.id}/${e.id}`) && { sqlFile: ws.querySources.get(`${raw.id}/${e.id}`) }),
          method: e.method as HttpMethod,
          path: e.path,
          ...(e.requiresAuth !== undefined && { requiresAuth: e.requiresAuth }),
          ...(e.deprecated !== undefined && { deprecated: e.deprecated }),
          ...(e.insecureTls !== undefined && { insecureTls: e.insecureTls }),
          headers: Object.entries(e.headers ?? {}).map(([name, value]) => ({ name, value })),
          body: e.body === undefined ? undefined : typeof e.body === 'string' ? e.body : JSON.stringify(e.body, null, 2),
          ...(e.bodySchema && { bodySchema: e.bodySchema }),
          ...(e.description && { description: e.description }),
          ...(e.payload && { payload: e.payload }),
          ...(e.plugin && { plugin: e.plugin }),
          ...((e.scripts?.pre?.trim() || e.scripts?.post?.trim()) && { scripts: e.scripts }),
          // Cenários vão como escritos no arquivo: modelos com {{VAR}}, sem valores do ambiente.
          scenarios: (e.scenarios ?? []).map((sc) => ({
            id: sc.id,
            name: sc.name,
            ...(sc.description !== undefined && { description: sc.description }),
            ...(sc.tags?.length && { tags: sc.tags }),
            ...(sc.overrides && { overrides: sc.overrides }),
            assertions: sc.assertions
          })),
          ...(e.examples?.length && { examples: e.examples }),
          ...(e.hints?.length && { hints: e.hints })
        }))
      }
    } catch (err) {
      return { id: raw.id, name: raw.name, chain: [raw.id], headers: [], endpoints: [], error: (err as Error).message }
    }
  })
  connectors.sort((a, b) => a.name.localeCompare(b.name))
  const flowFiles = [...new Set(ws.flowSources?.values() ?? [])]
  // Banco (postgres://...) fica no formato do conector: não é conector antigo para converter.
  const legacy = [...ws.connectors].filter(([id, c]) => !ws.shared?.has(id) && !ws.flowSources?.has(id) && !databaseScheme(c.config?.baseUrl)).length
  // Arquivos do projeto ainda em JSON (os do Compartilhado e de outros projetos ficam de fora): "Converter para .obk".
  const own = (f: string) => !f.startsWith('..') && !f.includes(':')
  // Fora do modo legado eles nem abrem (ws.retiredJson); no legado, os carregados em JSON.
  const jsonFiles = new Set(
    [...(ws.retiredJson ?? []), ...ws.connectorFiles.values(), ...flowFiles, ...(ws.environmentFiles?.values() ?? []), ...[...(ws.schemas?.values() ?? [])].filter((s) => !s.shared).map((s) => s.file)].filter(
      (f) => own(f) && /\.(connector\.vvpost|flow\.vvpost|env|schema)\.json$/.test(f)
    )
  ).size
  return {
    dir: ws.dir,
    connectors,
    environments: [...ws.environments.values()].map((e) => ({
      id: e.id,
      name: e.name,
      missingSecrets: [...environmentValues(ws, e.id).missingSecrets],
      protected: isProtectedEnvironment(e),
      variables: Object.keys(e.variables).sort()
    })),
    issues: ws.issues,
    ...(flowFiles.length && { flowFiles }),
    ...(legacy && { legacy }),
    ...(jsonFiles && { jsonFiles })
  }
}

/** O que o conector usa do ambiente, para o Quick Request avisar só dos segredos que a requisição precisa. */
function usedVariables(c: ReturnType<typeof resolveConnector>, names: ReadonlySet<string>): Pick<CatalogConnector, 'variables' | 'authVariables'> {
  const { variables, auth } = connectorVariables(c, names)
  return {
    ...(variables.size && { variables: [...variables].sort() }),
    ...(auth.size && { authVariables: [...auth].sort() })
  }
}

export function describeAuth(auth: Exclude<ConnectorAuth, { type: 'none' }>): string {
  switch (auth.type) {
    case 'bearer':
      return t('Token fixo em {x1}', { x1: auth.header ?? 'Authorization' })
    case 'apiKey':
      return t('API key em {x1} {name}', { x1: auth.in === 'query' ? 'query' : 'header', name: auth.name })
    case 'basic':
      return t('Basic (usuário e senha)')
    case 'oauth2':
      return auth.grantType === 'authorization_code'
        ? auth.pkce === false
          ? t('OAuth2 authorization code (login no navegador) em {url}', { url: auth.authUrl ?? auth.tokenUrl })
          : t('OAuth2 authorization code com PKCE (login no navegador) em {url}', { url: auth.authUrl ?? auth.tokenUrl })
        : t('OAuth2 {x1} em {tokenUrl}', { x1: auth.grantType === 'password' ? 'password' : 'client credentials', tokenUrl: auth.tokenUrl })
    case 'login':
      return t('Login em {x1} {url}', { x1: auth.request.method ?? 'POST', url: auth.request.url })
    case 'digest':
      return t('Digest (usuário e senha, responde ao desafio do servidor)')
    case 'ntlm':
      return auth.domain ? t('NTLM no domínio {domain} (usuário e senha)', { domain: auth.domain }) : t('NTLM (usuário e senha)')
    case 'awsSigV4':
      return t('AWS SigV4 ({service} em {region})', { service: auth.service, region: auth.region })
    case 'oauth1':
      return t('OAuth 1.0 ({x1})', { x1: auth.signatureMethod ?? 'HMAC-SHA1' })
  }
}
