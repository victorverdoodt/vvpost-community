import type { DriftItem } from '../architecture'
import type { BackendFact } from '../backend-facts'
import { codeWhere } from './where'

// O extrator (o fato integration) fica nos plugins oficiais: packages/extractors/src/integrations.ts.

/** A tecnologia e as bases de volta do detalhe do fato. */
export function parseIntegrationDetail(detail: string | undefined): { tech: string; bases: string[] } {
  const [tech = '', bases = ''] = (detail ?? '').split(' · ')
  return { tech, bases: bases ? bases.split(', ') : [] }
}


// ---- O modelo: a integração com o conector do catálogo -----------------------------------------------------------

export interface Integration {
  name: string
  tech: string
  /** As chaves de configuração e os hosts da base. */
  bases: string[]
  file: string
  line: number
  /** O conector do catálogo que descreve a API, pelo host ou pelo nome. */
  connector?: string
}

export interface IntegrationConnector {
  id: string
  name: string
  baseUrl?: string
}

const GENERIC = new Set(['www', 'api', 'apis', 'com', 'br', 'net', 'org', 'io', 'dev', 'app', 'host', 'cloud', 'service', 'services', 'client', 'http', 'https', 'v1', 'v2', 'googleapis', 'amazonaws', 'azure', 'url', 'uri', 'endpoint', 'servico', 'cliente', 'enviador'])
const words = (s: string) =>
  s
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !GENERIC.has(w))
const hostOf = (url: string | undefined) => /^[a-z]+:\/\/([^/:?#]+)/i.exec(url ?? '')?.[1]?.toLowerCase()

/** O conector de uma integração: o mesmo host na URL base, ou uma palavra do nome ou do host no id ou no nome dele. */
export function integrationConnector(i: Pick<Integration, 'name' | 'bases'>, connectors: readonly IntegrationConnector[]): string | undefined {
  const hosts = i.bases.filter((b) => /\.[a-z]{2,}$/i.test(b) && !b.includes(':'))
  const byHost = connectors.find((c) => {
    const h = hostOf(c.baseUrl)
    return !!h && hosts.some((x) => x === h || h.endsWith(`.${x}`) || x.endsWith(`.${h}`))
  })
  if (byHost) return byHost.id
  const mine = new Set([...words(i.name), ...hosts.flatMap(words), ...i.bases.filter((b) => !hosts.includes(b)).flatMap((b) => words(b.split(/[:.]/).slice(0, -1).join(' ')))])
  if (!mine.size) return undefined
  return connectors.find((c) => [...words(c.id), ...words(c.name), ...words(hostOf(c.baseUrl) ?? '')].some((w) => mine.has(w)))?.id
}

/** As integrações do código, ligadas aos conectores do catálogo. */
export function integrationsModel(facts: readonly BackendFact[], connectors: readonly IntegrationConnector[]): Integration[] {
  return facts
    .filter((f) => f.kind === 'integration')
    .map((f) => {
      const { tech, bases } = parseIntegrationDetail(f.detail)
      const connector = integrationConnector({ name: f.name, bases }, connectors)
      return { name: f.name, tech, bases, file: f.file, line: f.line, ...(connector && { connector }) }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** A integração que fala HTTP com uma API (o cliente tipado, o host escrito): a que pede um conector no catálogo. */
const HTTP_TECH = /^(HttpClient|Refit|Feign|axios|httpx)$/

const cell = (s: string) => s.replace(/\|/g, '\\|')

/** `{{> integrations}}`: uma linha por integração, com a tecnologia, a base, o conector e onde está no código. */
export function renderIntegrationsMarkdown(model: readonly Integration[], prefix?: string): string {
  const rows = model.filter((i) => !prefix || i.name.toLowerCase().startsWith(prefix.toLowerCase()) || i.tech.toLowerCase().startsWith(prefix.toLowerCase()))
  if (!rows.length) return ''
  return [
    '| Integração | Tecnologia | Base | Conector | Onde |',
    '| --- | --- | --- | --- | --- |',
    ...rows.map(
      (i) =>
        `| \`${cell(i.name)}\` | ${cell(i.tech)} | ${i.bases.map((b) => `\`${cell(b)}\``).join(', ') || '—'} | ${i.connector ? `\`${cell(i.connector)}\`` : '—'} | ${codeWhere(i.file, i.line) ?? '—'} |`
    )
  ].join('\n')
}

/** A integração HTTP sem conector no catálogo (code-integration-uncataloged): a API que o catálogo não descreve. */
export function integrationsDrift(model: readonly Integration[], fromWs: (file: string) => string): DriftItem[] {
  return model
    .filter((i) => !i.connector && (HTTP_TECH.test(i.tech) || i.bases.some((b) => /\.[a-z]{2,}$/i.test(b) && !b.includes(':'))))
    .map((i) => ({
      code: 'code-integration-uncataloged' as const,
      message: `integração ${i.name} (${i.tech}${i.bases.length ? `, ${i.bases.join(', ')}` : ''}) sem conector no catálogo`,
      hint: 'Importe ou crie o conector da API com a URL base (vvpost import, import_spec ou upsertConnector): o catálogo passa a descrever e testar o que o código chama.',
      file: fromWs(i.file),
      line: i.line,
      label: i.name
    }))
}
