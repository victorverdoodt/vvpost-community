import type { BackendFact, FactSource } from '../backend-facts'
import { citeByName, lineOf } from './shared'

/**
 * A infraestrutura como código: os recursos do Terraform (`resource "aws_sqs_queue" "pedidos"`, pelo endereço
 * `aws_sqs_queue.pedidos`) e dos templates do CloudFormation, do SAM e do `serverless.template` (o id lógico,
 * `StoriesTable`, com o tipo `AWS::DynamoDB::Table`). Cada recurso vira um fato `infra` citável
 * (`infra:aws_sqs_queue.pedidos`), e o {{> c4 containers}} desenha os que rodam código, guardam dados ou enfileiram,
 * com as referências entre eles (`!Ref`, `!GetAtt`, `aws_db_instance.banco.endpoint`).
 */

export interface InfraResource {
  /** O endereço no Terraform (tipo.nome) ou o id lógico no CloudFormation. */
  name: string
  /** O tipo do provedor: aws_sqs_queue, azurerm_linux_web_app, AWS::Serverless::Function. */
  type: string
  line: number
  /** Os outros recursos do mesmo arquivo que o bloco cita. */
  refs: string[]
  /** A pasta do código da função (CodeUri do SAM), relativa à pasta do template. */
  codeUri?: string
  /** O nome que o recurso ganha na nuvem, quando o arquivo o escreve (`name = "pedidos"`, `QueueName: pedidos`). */
  physical?: string
}

/** O nome na nuvem de uma fila ou tópico, do corpo do recurso: o código publica e consome por ele. */
function physicalName(body: string): string | undefined {
  const m = /^[ \t]*(?:name|queue_name|topic_name)\s*=\s*"([^"$]+)"|^\s*(?:QueueName|TopicName|Name|EventBusName)\s*:\s*['"]?([\w.-]+)['"]?\s*$|"(?:QueueName|TopicName|EventBusName)"\s*:\s*"([\w.-]+)"/m.exec(body)
  return m?.[1] ?? m?.[2] ?? m?.[3]
}

const TF = /\.tf$/i
// Templates pelo nome (template.yaml, serverless.template, cloudformation/*.yml, *.cfn.json): o conteúdo confirma.
const CFN_FILE = /(^|\/)(template|serverless|samtemplate|stack|infra)[\w.-]*\.(ya?ml|json|template)$|\.template$|(^|\/)(cloudformation|cfn|cdk\.out)\/[^/]+\.(ya?ml|json)$|\.cfn\.(ya?ml|json)$/i
const CFN_MARK = /AWS::|AWSTemplateFormatVersion/

/** Um recurso com o texto de dentro do bloco (o corpo), para quem lê os atributos (facts/schedules.ts). */
export type InfraBlock = InfraResource & { body: string }

/** Os blocos `resource "tipo" "nome" { ... }` de um arquivo do Terraform, com as referências a outros recursos. */
function terraform(text: string): InfraResource[] {
  return terraformBlocks(text).map(({ body: _body, ...r }) => r)
}

/** Os blocos do Terraform com o corpo de cada um. */
export function terraformBlocks(text: string): InfraBlock[] {
  const blocks: { name: string; type: string; line: number; body: string }[] = []
  const re = /^[ \t]*resource\s+"([\w-]+)"\s+"([\w-]+)"\s*\{/gm
  for (const m of text.matchAll(re)) {
    const start = (m.index ?? 0) + m[0].length
    let depth = 1
    let i = start
    for (; i < text.length && depth > 0; i++) {
      const ch = text[i]
      if (ch === '{') depth++
      else if (ch === '}') depth--
      else if (ch === '#' || (ch === '/' && text[i + 1] === '/')) i = text.indexOf('\n', i) < 0 ? text.length : text.indexOf('\n', i)
      else if (ch === '"') {
        // Texto entre aspas: as chaves de dentro (interpolação ${...}) não contam.
        for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === '\\') i++
      }
    }
    blocks.push({ name: `${m[1]}.${m[2]}`, type: m[1]!, line: lineOf(text, m.index ?? 0), body: text.slice(start, i) })
  }
  const names = new Set(blocks.map((r) => r.name))
  return blocks.map(({ body, ...r }) => {
    const refs = new Set<string>()
    for (const m of body.matchAll(/\b([a-z][\w-]*\.[\w-]+)\b/g)) if (m[1] !== r.name && names.has(m[1]!)) refs.add(m[1]!)
    const physical = infraRole(r.type)?.role === 'queue' ? physicalName(body) : undefined
    return { ...r, body, refs: [...refs], ...(physical && { physical }) }
  })
}

/** Os recursos de um template do CloudFormation, SAM ou serverless.template, em YAML ou JSON. */
function cloudformation(text: string): InfraResource[] {
  return cloudformationBlocks(text).map(({ body: _body, ...r }) => r)
}

/** Os recursos do template com o corpo de cada um (o YAML de dentro, ou o JSON do recurso). */
export function cloudformationBlocks(text: string): InfraBlock[] {
  const out: (InfraResource & { body: string })[] = []
  const trimmed = text.trimStart()
  if (trimmed.startsWith('{')) {
    let json: { Resources?: Record<string, { Type?: unknown; Properties?: { CodeUri?: unknown } }> }
    try {
      json = JSON.parse(text)
    } catch {
      return []
    }
    for (const [name, res] of Object.entries(json.Resources ?? {})) {
      if (typeof res?.Type !== 'string') continue
      const at = text.indexOf(`"${name}"`)
      const codeUri = typeof res.Properties?.CodeUri === 'string' ? res.Properties.CodeUri : undefined
      out.push({ name, type: res.Type, line: lineOf(text, Math.max(0, at)), refs: [], body: JSON.stringify(res), ...(codeUri && { codeUri }) })
    }
  } else {
    const lines = text.replace(/\r\n?/g, '\n').split('\n')
    const start = lines.findIndex((l) => /^\s*Resources\s*:\s*$/.test(l))
    if (start < 0) return []
    const indent = (l: string) => l.length - l.trimStart().length
    const base = indent(lines[start]!)
    let key = -1
    let child = -1
    let current: (InfraResource & { body: string }) | undefined
    let offset = lines.slice(0, start + 1).reduce((n, l) => n + l.length + 1, 0)
    for (let i = start + 1; i < lines.length; i++) {
      const l = lines[i]!
      const at = offset
      offset += l.length + 1
      if (!l.trim() || l.trimStart().startsWith('#')) continue
      const n = indent(l)
      if (n <= base) break
      if (key < 0) key = n
      if (n === key) {
        const m = /^\s*([\w-]+)\s*:\s*$/.exec(l)
        current = m ? { name: m[1]!, type: '', line: lineOf(text, at), refs: [], body: '' } : undefined
        if (current) out.push(current)
        child = -1
        continue
      }
      if (!current) continue
      current.body += `${l}\n`
      if (child < 0) child = n
      // O Type do recurso é o do primeiro nível dentro dele (o dos eventos e das propriedades fica mais fundo).
      const type = /^\s*Type\s*:\s*['"]?([\w:.-]+)['"]?\s*$/.exec(l)
      if (type && !current.type && n === child) current.type = type[1]!
      const code = /^\s*CodeUri\s*:\s*['"]?([^'"#\s]+)['"]?\s*$/.exec(l)
      if (code && !current.codeUri) current.codeUri = code[1]!
    }
  }
  const names = new Set(out.map((r) => r.name))
  return out
    .filter((r) => r.type)
    .map(({ body, ...r }) => {
      const refs = new Set<string>()
      const re = /!Ref\s+([\w-]+)|!GetAtt\s+([\w-]+)\.|!Sub\s[^\n]*?\$\{([\w-]+)[}.]|"Ref"\s*:\s*"([\w-]+)"|"Fn::GetAtt"\s*:\s*\[\s*"([\w-]+)"|Fn::GetAtt\s*:\s*\[\s*([\w-]+)|\bRef\s*:\s*([\w-]+)/g
      for (const m of body.matchAll(re)) {
        const ref = m.slice(1).find(Boolean)
        if (ref && ref !== r.name && names.has(ref)) refs.add(ref)
      }
      const physical = infraRole(r.type)?.role === 'queue' ? physicalName(body) : undefined
      return { ...r, body, refs: [...refs], ...(physical && { physical }) }
    })
}

/** Os arquivos de infraestrutura como código: Terraform e templates da AWS (o conteúdo confirma o template). */
export const isTerraform = (file: string): boolean => TF.test(file)
export const isInfraFile = (file: string): boolean => TF.test(file) || CFN_FILE.test(file)
export const isCloudFormation = (file: string, text: string): boolean => CFN_FILE.test(file) && CFN_MARK.test(text)

/** Os recursos de infraestrutura de um arquivo (Terraform ou template da AWS); [] para os outros. */
export function infraResources(file: string, text: string): InfraResource[] {
  if (TF.test(file)) return terraform(text)
  if (CFN_FILE.test(file) && CFN_MARK.test(text)) return cloudformation(text)
  return []
}

export const infraSource: FactSource = {
  id: 'infra',
  kinds: ['infra'],
  matches: (file) => TF.test(file) || CFN_FILE.test(file),
  // A fila e o tópico levam o nome na nuvem no detalhe (`aws_sqs_queue · pedidos`): facts/channels.ts liga pelo nome.
  facts: (file, text): BackendFact[] => infraResources(file, text).map((r) => ({ kind: 'infra', name: r.name, file, line: r.line, detail: r.physical ? `${r.type} · ${r.physical}` : r.type })),
  renameable: ['infra'],
  citation: (f) => citeByName('infra', f.name)
}

export type InfraRole = 'app' | 'api' | 'database' | 'storage' | 'queue'

const ROLES: [RegExp, InfraRole, string][] = [
  [/^(AWS::Serverless::Function|AWS::Lambda::Function|aws_lambda_function)$/, 'app', 'AWS Lambda'],
  [/^(AWS::ECS::Service|aws_ecs_service)$/, 'app', 'Amazon ECS'],
  [/^(AWS::AppRunner::Service|aws_apprunner_service)$/, 'app', 'AWS App Runner'],
  [/^(AWS::ElasticBeanstalk::Environment|aws_elastic_beanstalk_environment)$/, 'app', 'Elastic Beanstalk'],
  [/^(AWS::EC2::Instance|aws_instance)$/, 'app', 'Amazon EC2'],
  [/^azurerm_(linux|windows)_web_app$|^azurerm_app_service$/, 'app', 'Azure App Service'],
  [/^azurerm_(linux_|windows_)?function_app$/, 'app', 'Azure Functions'],
  [/^azurerm_container_app$/, 'app', 'Azure Container Apps'],
  [/^google_cloud_run_(v2_)?service$/, 'app', 'Cloud Run'],
  [/^google_cloudfunctions2?_function$/, 'app', 'Cloud Functions'],
  [/^(AWS::Serverless::Api|AWS::Serverless::HttpApi|AWS::ApiGateway::RestApi|AWS::ApiGatewayV2::Api|aws_api_gateway_rest_api|aws_apigatewayv2_api)$/, 'api', 'API Gateway'],
  [/^azurerm_api_management$/, 'api', 'API Management'],
  [/^(AWS::DynamoDB::Table|AWS::Serverless::SimpleTable|aws_dynamodb_table)$/, 'database', 'DynamoDB'],
  [/^(AWS::RDS::DBInstance|AWS::RDS::DBCluster|aws_db_instance|aws_rds_cluster)$/, 'database', 'Amazon RDS'],
  [/^(AWS::ElastiCache::\w+|aws_elasticache_\w+)$/, 'database', 'ElastiCache'],
  [/^azurerm_postgresql(_flexible)?_server$/, 'database', 'Azure PostgreSQL'],
  [/^azurerm_mssql_server$|^azurerm_sql_server$/, 'database', 'Azure SQL'],
  [/^azurerm_mysql(_flexible)?_server$/, 'database', 'Azure MySQL'],
  [/^azurerm_cosmosdb_account$/, 'database', 'Cosmos DB'],
  [/^azurerm_redis_cache$/, 'database', 'Azure Cache for Redis'],
  [/^google_sql_database_instance$/, 'database', 'Cloud SQL'],
  [/^(AWS::S3::Bucket|aws_s3_bucket)$/, 'storage', 'Amazon S3'],
  [/^azurerm_storage_account$/, 'storage', 'Azure Storage'],
  [/^google_storage_bucket$/, 'storage', 'Cloud Storage'],
  [/^(AWS::SQS::Queue|aws_sqs_queue)$/, 'queue', 'Amazon SQS'],
  [/^(AWS::SNS::Topic|aws_sns_topic)$/, 'queue', 'Amazon SNS'],
  [/^(AWS::Kinesis::Stream|aws_kinesis_stream)$/, 'queue', 'Kinesis'],
  [/^(AWS::Events::EventBus|aws_cloudwatch_event_bus)$/, 'queue', 'EventBridge'],
  [/^azurerm_servicebus_(queue|topic|namespace)$/, 'queue', 'Azure Service Bus'],
  [/^azurerm_eventhub(_namespace)?$/, 'queue', 'Event Hubs'],
  [/^google_pubsub_topic$/, 'queue', 'Pub/Sub']
]

/** O papel do recurso no C4 (o que roda código, a porta da API, o banco, o armazenamento, a fila) e o rótulo do serviço. */
export function infraRole(type: string): { role: InfraRole; tech: string } | null {
  const hit = ROLES.find(([re]) => re.test(type))
  return hit ? { role: hit[1], tech: hit[2] } : null
}
