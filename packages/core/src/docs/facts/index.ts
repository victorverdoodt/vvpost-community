import type { FactSource } from '../backend-facts'
import { configSource } from './config'
import { databaseSource } from './database'
import { databaseSchemaSource } from './db-schema'
import { errorsSource } from './errors'
import { infraSource } from './infra'
import { integrationsSource } from './integrations'
import { schedulesSource } from './schedules'
import { jobsSource } from './jobs'
import { messagingSource } from './messaging'
import { accessSource } from './access'
import { migrationsSource } from './migrations'
import { pathsSource } from './paths'
import { permissionsSource } from './permissions'
import { queuesSource } from './queues'
import { tablesSource } from './tables'

/** As fontes de fatos embutidas: o mesmo formato de uma fonte de plugin (registerFactSource). */
export const BUILTIN_FACT_SOURCES: readonly FactSource[] = [tablesSource, migrationsSource, configSource, queuesSource, messagingSource, jobsSource, permissionsSource, accessSource, databaseSource, databaseSchemaSource, pathsSource, infraSource, errorsSource, integrationsSource, schedulesSource]
