import type { DriftItem } from '../architecture'
import type { BackendFact, FactSource } from '../backend-facts'
import { citeByName, CODE, C_LIKE, DOTNET, lineOf, withoutComments } from './shared'

/**
 * Integrações externas: o que o backend chama fora dele, mesmo sem URL literal na chamada. Um fato `integration` por
 * cliente ou SDK, com a tecnologia e a base (a chave de configuração ou o host) no detalhe:
 *
 * - cliente HTTP tipado: a classe do .NET que recebe `HttpClient` no construtor (o `AddHttpClient<I, T>()` a registra),
 *   o `AddHttpClient("nome", c => c.BaseAddress = ...)` e o `AddRefitClient<T>()` com a base, o `@FeignClient` do
 *   Spring, o `axios.create({ baseURL })` e o `httpx.Client(base_url=...)`;
 * - SDK: S3 (e MinIO), SMTP (MailKit, System.Net.Mail, nodemailer, smtplib, JavaMailSender), SES, SendGrid, push (FCM,
 *   Expo, APNs, Web Push), Twilio, pagamento (Stripe, Mercado Pago) e IA (Anthropic, OpenAI, Gemini, Bedrock).
 *
 * A base vem do arquivo do cliente: a chave de configuração com cara de endereço (`Pdf:Gotenberg` lida para `url`,
 * `Ia:Visao:Url`, `Smtp:Host`, `process.env.CEP_URL`, `${correio.url}`) e o host escrito (`viacep.com.br`). O modelo
 * (integrationsModel) liga cada integração ao conector do catálogo pelo host ou pelo nome; o `{{> integrations}}` monta
 * a tabela, o `{{> c4 containers}}` desenha a que não tem conector como sistema externo, e o lint
 * `code-integration-uncataloged` aponta a integração HTTP sem conector.
 */

interface Sdk {
  name: string
  tech: string
  re: RegExp
  when: readonly string[]
  /** O padrão é só o host da API: num cliente tipado, o cliente já diz isso. */
  host?: true
}

const SDKS: readonly Sdk[] = [
  { name: 's3', tech: 'AWS S3', re: /\bnew\s+AmazonS3Client\b|\bIAmazonS3\b|\bnew\s+S3Client\s*\(|\bboto3\.(?:client|resource)\(\s*['"]s3['"]|\bnew\s+MinioClient\b|\bMinio\(|\bservices\.s3\.S3Client\b/g, when: ['S3', 's3', 'Minio'] },
  { name: 'smtp', tech: 'SMTP', re: /\bnew\s+(?:MailKit\.Net\.Smtp\.|System\.Net\.Mail\.)?SmtpClient\s*\(|\bnodemailer\.createTransport\(|\bsmtplib\.SMTP(?:_SSL)?\(|\bJavaMailSender\b/g, when: ['SmtpClient', 'nodemailer', 'smtplib', 'JavaMailSender'] },
  { name: 'ses', tech: 'AWS SES', re: /\bAmazonSimpleEmailService(?:V2)?Client\b|\bnew\s+SES(?:v2)?Client\s*\(|\bboto3\.client\(\s*['"]ses(?:v2)?['"]/g, when: ['SimpleEmail', 'SES', 'ses'] },
  { name: 'sendgrid', tech: 'SendGrid', re: /\bnew\s+SendGridClient\s*\(|@sendgrid\/mail|\bSendGridAPIClient\(/g, when: ['SendGrid', 'sendgrid'] },
  { name: 'fcm', tech: 'Firebase Cloud Messaging', re: /\bFirebaseMessaging\b|firebase-admin\/messaging|\bmessaging\(\)\.send/g, when: ['FirebaseMessaging', 'firebase-admin', 'messaging()'] },
  { name: 'fcm', tech: 'Firebase Cloud Messaging', re: /fcm\.googleapis\.com/g, when: ['fcm.googleapis.com'], host: true },
  { name: 'expo-push', tech: 'Expo Push', re: /\bnew\s+Expo\s*\(|expo-server-sdk/g, when: ['Expo(', 'expo-server-sdk'] },
  { name: 'expo-push', tech: 'Expo Push', re: /exp\.host\/--\/api\/v2\/push/g, when: ['exp.host'], host: true },
  { name: 'apns', tech: 'Apple Push (APNs)', re: /\bApnsClient\b|\bnew\s+apn\.Provider\(/g, when: ['Apns', 'apn.Provider'] },
  { name: 'apns', tech: 'Apple Push (APNs)', re: /api(?:\.sandbox)?\.push\.apple\.com/g, when: ['push.apple.com'], host: true },
  { name: 'web-push', tech: 'Web Push', re: /\bwebpush\.sendNotification\(|\bWebPushClient\b|\bpywebpush\b/g, when: ['webpush', 'WebPush'] },
  { name: 'twilio', tech: 'Twilio', re: /\bTwilioClient\.Init\(|\bnew\s+Twilio\s*\(|\btwilio\.rest\b|require\(['"]twilio['"]\)/g, when: ['Twilio', 'twilio'] },
  { name: 'stripe', tech: 'Stripe', re: /\bnew\s+StripeClient\s*\(|\bStripeConfiguration\.ApiKey\b|\bnew\s+Stripe\s*\(|\bstripe\.api_key\s*=/g, when: ['Stripe', 'stripe'] },
  { name: 'mercadopago', tech: 'Mercado Pago', re: /\bMercadoPagoConfig\b|\bmercadopago\.SDK\(/g, when: ['MercadoPago', 'mercadopago'] },
  { name: 'anthropic', tech: 'Anthropic (IA)', re: /\bnew\s+AnthropicClient\b|\bnew\s+Anthropic\s*\(|\banthropic\.(?:Async)?Anthropic\(/g, when: ['Anthropic'] },
  { name: 'anthropic', tech: 'Anthropic (IA)', re: /api\.anthropic\.com/g, when: ['api.anthropic.com'], host: true },
  { name: 'openai', tech: 'OpenAI (IA)', re: /\bnew\s+(?:OpenAIClient|AzureOpenAIClient)\s*\(|\bnew\s+OpenAI\s*\(|\bopenai\.(?:Async)?OpenAI\(/g, when: ['OpenAI'] },
  { name: 'openai', tech: 'OpenAI (IA)', re: /api\.openai\.com/g, when: ['api.openai.com'], host: true },
  { name: 'gemini', tech: 'Google Gemini (IA)', re: /\bnew\s+GoogleGenerativeAI\s*\(|\bgenai\.Client\(|generativelanguage\.googleapis\.com/g, when: ['GoogleGenerativeAI', 'genai', 'generativelanguage'] },
  { name: 'bedrock', tech: 'AWS Bedrock (IA)', re: /\bAmazonBedrockRuntimeClient\b|\bnew\s+BedrockRuntimeClient\s*\(|\bboto3\.client\(\s*['"]bedrock-runtime['"]/g, when: ['Bedrock', 'bedrock'] }
]

/** O host que não é uma API chamada: o próprio, os de exemplo e de schema, o escopo do OAuth, as lojas de app. */
const NOT_API = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|example\.(com|org)|[\w.-]*\.example|www\.w3\.org|schemas\.[\w.-]+|json-schema\.org|play\.google\.com|apps\.apple\.com|github\.com|tools\.ietf\.org)$/i
const URL_LITERAL = /["'`]\$?(https?):\/\/([A-Za-z0-9.-]+\.[A-Za-z]{2,}|localhost)(?::\d+)?(\/[^"'`\s]*)?/g
/** O nome da chave (o último trecho) com cara de endereço. */
const ADDRESS_KEY = /(^|[:._-])(url|uri|endpoint|host|baseaddress|base_url|baseurl|address|server|servidor|endereco)$/i
/** A chave lida de configuração, de variável de ambiente ou de placeholder do Spring. */
const CONFIG_READ = /\b(?:cfg|config|configuration|_config|_configuration|Configuration|settings)\s*\[\s*"([^"]+)"\s*\]|\bGetValue(?:<[^>]+>)?\(\s*"([^"]+)"|\bprocess\.env\.([A-Z][A-Z0-9_]*)|\bprocess\.env\[\s*['"]([^'"]+)['"]\s*\]|\bos\.(?:environ\.get|getenv)\(\s*['"]([^'"]+)['"]|\bos\.environ\[\s*['"]([^'"]+)['"]\s*\]|\$\{([\w.-]+)(?::[^}]*)?\}|\bEnvironment\.GetEnvironmentVariable\(\s*"([^"]+)"/g
/** A chave lida direto para uma variável de endereço: `var url = cfg["Pdf:Gotenberg"]`. */
const ADDRESS_VAR = /\b(?:url|uri|endpoint|host|baseUrl|baseAddress|base_url|serviceUrl|server)\s*(?:=>|=)\s*(?:\(?\s*)?(?:cfg|config|configuration|_config|_configuration|Configuration|settings)\s*\[\s*"([^"]+)"/gi

/** As bases de um trecho de código: as chaves com cara de endereço e os hosts escritos. */
export function integrationBases(code: string): string[] {
  const keys: string[] = []
  for (const m of code.matchAll(CONFIG_READ)) {
    const key = m.slice(1).find(Boolean)!
    if (ADDRESS_KEY.test(key) || /_(URL|URI|HOST|ENDPOINT)$/.test(key)) keys.push(key)
  }
  for (const m of code.matchAll(ADDRESS_VAR)) keys.push(m[1]!)
  const hosts: string[] = []
  for (const m of code.matchAll(URL_LITERAL)) {
    const host = m[2]!.toLowerCase()
    if (NOT_API.test(host) || (host.endsWith('googleapis.com') && m[3]?.startsWith('/auth/'))) continue
    hosts.push(host)
  }
  return [...new Set([...keys, ...hosts])]
}

const detailOf = (tech: string, bases: readonly string[]) => (bases.length ? `${tech} · ${bases.join(', ')}` : tech)

/** A tecnologia e as bases de volta do detalhe do fato. */
export function parseIntegrationDetail(detail: string | undefined): { tech: string; bases: string[] } {
  const [tech = '', bases = ''] = (detail ?? '').split(' · ')
  return { tech, bases: bases ? bases.split(', ') : [] }
}

/** O trecho entre o parêntese aberto em `open` e o que fecha (ou até `max` caracteres). */
function balanced(text: string, open: number, max = 1500): string {
  let depth = 0
  for (let i = open; i < Math.min(text.length, open + max); i++) {
    if (text[i] === '(') depth++
    else if (text[i] === ')' && --depth === 0) return text.slice(open, i + 1)
  }
  return text.slice(open, open + max)
}

const DOTNET_PRIMARY = /\b(?:class|record)\s+(\w+)\s*\(([^)]*)\)/g
const DOTNET_CTOR = /\bpublic\s+(\w+)\s*\(([^)]*)\)/g
const HTTP_PARAM = /(?:^|[,(\s])HttpClient\s+\w+/

export const integrationsSource: FactSource = {
  id: 'integrations',
  kinds: ['integration'],
  matches: (file) => CODE.test(file),
  facts(file, raw) {
    const text = C_LIKE.test(file) ? withoutComments(raw) : raw
    const out = new Map<string, BackendFact & { bases: string[]; tech: string }>()
    const add = (name: string, tech: string, index: number, bases: string[]) => {
      const hit = out.get(name)
      if (hit) {
        for (const b of bases) if (!hit.bases.includes(b)) hit.bases.push(b)
        return
      }
      out.set(name, { kind: 'integration', name, file, line: lineOf(text, index), tech, bases: [...bases] })
    }
    const fileBases = () => integrationBases(text)
    if (DOTNET.test(file) && text.includes('HttpClient')) {
      // A classe que recebe HttpClient é um cliente tipado (o AddHttpClient<I, T>() dá a ela o HttpClient configurado).
      for (const re of [DOTNET_PRIMARY, DOTNET_CTOR]) {
        for (const m of text.matchAll(re)) {
          if (!HTTP_PARAM.test(m[2]!)) continue
          if (re === DOTNET_CTOR && !new RegExp(`\\bclass\\s+${m[1]}\\b`).test(text)) continue
          add(m[1]!, 'HttpClient', m.index ?? 0, fileBases())
        }
      }
      // O cliente nomeado ou o tipado com a base no registro: AddHttpClient("cep", c => c.BaseAddress = new Uri(...)).
      for (const m of text.matchAll(/\bAdd(HttpClient|RefitClient)(?:<\s*(?:\w+\s*,\s*)?(\w+)\s*>)?\s*\(/g)) {
        const args = balanced(text, (m.index ?? 0) + m[0].length - 1)
        const chain = text.slice((m.index ?? 0) + m[0].length - 1, (m.index ?? 0) + m[0].length - 1 + args.length + 600).split(';')[0]!
        const named = /^\(\s*"([^"]+)"/.exec(args)?.[1]
        const name = named ?? m[2]
        // O nomeado conta mesmo sem a base no registro (o destino vem de quem chama CreateClient("x") ou de dados,
        // como os fluxos de enriquecimento da Porto); o tipado sem base já entra pela classe.
        if (!name || (!named && !/BaseAddress/.test(chain))) continue
        add(name, m[1] === 'RefitClient' ? 'Refit' : 'HttpClient', m.index ?? 0, integrationBases(chain))
      }
    }
    // Feign: @FeignClient(name = "correio", url = "${correio.url}") interface CorreioClient.
    for (const m of text.matchAll(/@FeignClient\s*\(([^)]*)\)[\s\S]{0,200}?\binterface\s+(\w+)/g)) {
      add(/\b(?:name|value)\s*=\s*"([^"]+)"/.exec(m[1]!)?.[1] ?? m[2]!, 'Feign', m.index ?? 0, integrationBases(m[1]!))
    }
    // axios.create({ baseURL }) e httpx.Client(base_url=...): o nome é a variável.
    for (const m of text.matchAll(/\b(?:const|let|var|export\s+const)\s+(\w+)\s*=\s*axios\.create\(\s*\{([^}]*)\}/g)) {
      if (/baseURL/.test(m[2]!)) add(m[1]!, 'axios', m.index ?? 0, integrationBases(m[2]!))
    }
    for (const m of text.matchAll(/^\s*(?:self\.)?(\w+)\s*=\s*httpx\.(?:Async)?Client\(([^)]*base_url[^)]*)\)/gm)) add(m[1]!, 'httpx', m.index ?? 0, integrationBases(m[2]!))
    const typed = out.size > 0
    for (const sdk of SDKS) {
      if ((sdk.host && typed) || !sdk.when.some((w) => text.includes(w))) continue
      sdk.re.lastIndex = 0
      const m = sdk.re.exec(text)
      if (m) add(sdk.name, sdk.tech, m.index, sdk.host ? [] : fileBases())
    }
    return [...out.values()].map(({ bases, tech, ...f }) => ({ ...f, detail: detailOf(tech, bases) }))
  },
  citation: (f) => citeByName('integration', f.name)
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
        `| \`${cell(i.name)}\` | ${cell(i.tech)} | ${i.bases.map((b) => `\`${cell(b)}\``).join(', ') || '—'} | ${i.connector ? `\`${cell(i.connector)}\`` : '—'} | \`${cell(i.file)}:${i.line}\` |`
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
