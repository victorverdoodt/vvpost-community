/**
 * O formato dos arquivos do contrato do backend: `contrato.obk` e `backend/*.obk`, no Open Backend, o único formato de
 * trabalho desde 6/12/2026. JSON só na fronteira: `vvpost backend migrate` importa o `vvpost.backend.json` de antes e
 * `vvpost backend export` devolve o contrato em JSON.
 */
import type { BackendContract } from '@vvpost/schemas'
import { fromBackend, hasApiParts, toBackend } from '../../open-backend/backend'
import { emitOpenBackend, parseOpenBackend } from '@vvpost/open-backend/notation'

export const CONTRACT_OBK = 'contrato.obk'
export const CONTRACT_JSON = 'vvpost.backend.json'

export const isObk = (file: string): boolean => file.endsWith('.obk')

/** O nome que vai na primeira linha do .obk: o do arquivo, sem a pasta e a extensão. */
const docName = (file: string) => file.replace(/^.*\//, '').replace(/\.obk$/, '') || 'contrato'

/** O texto de um arquivo do contrato como dado, para o esquema validar; erro de sintaxe vira Error com a mensagem. */
export function parseContractText(file: string, text: string): unknown {
  const body = text.replace(/^﻿/, '')
  if (!isObk(file)) {
    try {
      return JSON.parse(body)
    } catch (e) {
      throw new Error(`JSON inválido: ${(e as Error).message}`)
    }
  }
  let ob
  try {
    ob = parseOpenBackend(body)
  } catch (e) {
    throw new Error(`Open Backend inválido: ${(e as Error).message}`)
  }
  if (hasApiParts(ob)) throw new Error('o contrato do backend não guarda conectores, schemas nem ambientes (eles ficam no catálogo da API)')
  return toBackend(ob)
}

/** O contrato no formato do arquivo: Open Backend no .obk, JSON com 2 espaços no resto. */
export function contractText(file: string, contract: BackendContract): string {
  if (!isObk(file)) return `${JSON.stringify(contract, null, 2)}\n`
  const { $schema: _schema, ...rest } = contract
  return emitOpenBackend(fromBackend(rest, docName(file)))
}
