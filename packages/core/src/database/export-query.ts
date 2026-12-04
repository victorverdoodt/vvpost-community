import type { Writable } from 'node:stream'
import { runAdapterRequest, type AdapterRequestContext, type AdapterRequestInput } from '../flows/adapter-request'
import type { HttpError } from '../types'
import { createExportWriter, type ExportField, type ExportFormat, type ExportOptions } from './export'

export interface ExportQueryOptions extends ExportOptions {
  format: ExportFormat
  out: Writable
  /** A cada lote gravado: as linhas até agora. */
  onProgress?: (rows: number) => void
  /** Antes de gravar cada lote (a máscara de dado pessoal para pessoas, no app). */
  transform?: (rows: unknown[][]) => unknown[][]
}

export type ExportQueryResult = { ok: true; rows: number; fields: ExportField[]; masked: string[]; durationMs: number } | { ok: false; error: HttpError; rows: number }

/**
 * Roda a consulta do driver de banco em modo exportação: o resultado inteiro, lote a lote, direto
 * no destino (database/export.ts), sem o limite de linhas e com as colunas de dado pessoal mascaradas.
 * Só leitura: o gate recusa exportar um comando que escreve. Quem chama fecha o `out`.
 */
export async function exportQuery(input: Omit<AdapterRequestInput, 'stream'>, ctx: AdapterRequestContext, options: ExportQueryOptions): Promise<ExportQueryResult> {
  const writer = createExportWriter(options.format, options.out, options)
  let fields: ExportField[] = []
  let masked: string[] = []
  let rows = 0
  let started = false
  const result = await runAdapterRequest(
    {
      ...input,
      stream: async (chunk) => {
        if (chunk.fields) {
          fields = chunk.fields
          masked = chunk.masked ?? []
          started = true
          await writer.fields(fields)
        }
        if (chunk.rows?.length) {
          if (!started) {
            started = true
            await writer.fields(fields)
          }
          await writer.rows(options.transform ? options.transform(chunk.rows) : chunk.rows)
          rows += chunk.rows.length
          options.onProgress?.(rows)
        }
      }
    },
    ctx
  )
  if (!result.ok) return { ok: false, error: result.error, rows }
  if (!started) await writer.fields(fields)
  await writer.end()
  return { ok: true, rows, fields, masked, durationMs: result.response.timings.totalMs }
}
