import type { FactSource } from '../backend-facts'
import { databaseSchemaSource } from './db-schema'

/**
 * As fontes de fatos embutidas: só o schema guardado do banco (um arquivo que o VVPost mesmo grava). Os extratores de
 * código ficam nos plugins oficiais por linguagem (packages/extractors); o núcleo detecta a stack e sugere a instalação.
 */
export const BUILTIN_FACT_SOURCES: readonly FactSource[] = [databaseSchemaSource]
