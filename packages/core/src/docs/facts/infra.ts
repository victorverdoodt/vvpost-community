import type { BackendFact } from '../backend-facts'

// O extrator (o fato infra, com tipo, referências e pasta do código nos attributes) fica nos plugins oficiais:
// packages/extractors/src/infra.ts. Aqui, o recurso lido de volta do fato e o papel dele no C4.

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
  /** A imagem do contêiner (o workload do Kubernetes): diz se o StatefulSet é um banco ou uma fila. */
  image?: string
}


/** O recurso de volta do fato `infra` (os attributes que o extrator grava). */
export function infraFromFact(f: Pick<BackendFact, 'name' | 'line' | 'detail' | 'attributes'>): InfraResource {
  const a = f.attributes ?? {}
  const type = typeof a['type'] === 'string' ? a['type'] : (f.detail ?? '').split(' · ')[0]!
  const refs = Array.isArray(a['refs']) ? a['refs'].filter((r): r is string => typeof r === 'string') : []
  return { name: f.name, type, line: f.line, refs, ...(typeof a['codeUri'] === 'string' && { codeUri: a['codeUri'] }), ...(typeof a['physical'] === 'string' && { physical: a['physical'] }), ...(typeof a['image'] === 'string' && { image: a['image'] }) }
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
  [/^google_pubsub_topic$/, 'queue', 'Pub/Sub'],
  [/^k8s:(Deployment|StatefulSet|DaemonSet|Rollout|KnativeService)$/, 'app', 'Kubernetes'],
  [/^k8s:(CronJob|Job)$/, 'app', 'Kubernetes Job'],
  [/^k8s:(Ingress|IngressRoute|HTTPRoute|Gateway)$/, 'api', 'Ingress']
]

/** O workload do Kubernetes que roda um banco ou uma fila, pela imagem (postgres:16, bitnami/redis). */
const IMAGES: [RegExp, InfraRole, string][] = [
  [/(^|\/)(postgres|postgis|timescaledb)[:@-]?/, 'database', 'PostgreSQL'],
  [/(^|\/)(mysql|mariadb)[:@-]?/, 'database', 'MySQL'],
  [/(^|\/)(mongo|mongodb)[:@-]?/, 'database', 'MongoDB'],
  [/(^|\/)(redis|valkey|keydb)[:@-]?/, 'database', 'Redis'],
  [/(^|\/)(elasticsearch|opensearch)[:@-]?/, 'database', 'Elasticsearch'],
  [/(^|\/)(cassandra|scylla)[:@-]?/, 'database', 'Cassandra'],
  [/(^|\/)(rabbitmq)[:@-]?/, 'queue', 'RabbitMQ'],
  [/(^|\/)(kafka|cp-kafka|redpanda)[:@-]?/, 'queue', 'Kafka'],
  [/(^|\/)(nats)[:@-]?/, 'queue', 'NATS']
]

/** O papel do recurso no C4 (o que roda código, a porta da API, o banco, o armazenamento, a fila) e o rótulo do serviço. */
export function infraRole(type: string, image?: string): { role: InfraRole; tech: string } | null {
  if (image && type.startsWith('k8s:')) {
    const byImage = IMAGES.find(([re]) => re.test(image.toLowerCase()))
    if (byImage) return { role: byImage[1], tech: byImage[2] }
  }
  const hit = ROLES.find(([re]) => re.test(type))
  return hit ? { role: hit[1], tech: hit[2] } : null
}
