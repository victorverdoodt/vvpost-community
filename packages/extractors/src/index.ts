import type { FactSource } from '../../core/src/docs/backend-facts'
import { accessSource, routeAccessSource } from './access'
import { configSource } from './config'
import { databaseSource } from './database'
import { errorsSource } from './errors'
import { flagsSource } from './flags'
import { graphqlSource } from './graphql'
import { httpSource } from './http'
import { infraSource } from './infra'
import { integrationsSource } from './integrations'
import { jobsSource } from './jobs'
import { kubernetesSource } from './kubernetes'
import { limitsSource } from './limits'
import { messageSchemaSource } from './message-schemas'
import { messagingSource } from './messaging'
import { migrationsSource } from './migrations'
import { observabilitySource } from './observability'
import { pathsSource } from './paths'
import { permissionsSource } from './permissions'
import { queuesSource } from './queues'
import { schedulesSource } from './schedules'
import { statesSource } from './states'
import { tablesSource } from './tables'

/**
 * Os extratores de fatos do VVPost: leem o código (rotas, tabelas, filas, configuração...) e ficam fora do núcleo. Os
 * plugins oficiais por linguagem (official/<id> do vvpost-plugins) são montados daqui por
 * scripts/build-official-extractors.mjs; a suíte os registra todos (test/setup-extractors.ts).
 */
export const EXTRACTOR_SOURCES: readonly FactSource[] = [
  httpSource,
  tablesSource,
  migrationsSource,
  configSource,
  queuesSource,
  messagingSource,
  jobsSource,
  permissionsSource,
  accessSource,
  databaseSource,
  pathsSource,
  infraSource,
  errorsSource,
  integrationsSource,
  schedulesSource,
  graphqlSource,
  routeAccessSource,
  messageSchemaSource,
  flagsSource,
  kubernetesSource,
  limitsSource,
  observabilitySource,
  statesSource
]
