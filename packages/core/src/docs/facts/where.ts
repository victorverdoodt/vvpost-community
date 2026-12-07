import { docText, type DocText } from '../output-text'

/**
 * O "Onde" de um fato numa página: o arquivo e a linha no código. O contrato (`.obk`) não é fonte: o objeto que veio do
 * código leva ao `source` dele (a fusão em `mergeContract` já troca o arquivo), e o que só o contrato declara, sem código
 * nenhum, não tem onde: a célula fica sem caminho.
 */
export const isContractFile = (file: string): boolean => /\.obk$/.test(file) || /(^|\/)vvpost\.backend\.json$/.test(file)

/**
 * O schema guardado do banco (`databases/<conector>.schema.json`, `vvpost db schema`): uma foto da estrutura do
 * banco num ambiente, não código. Na página ele aparece como snapshot do banco, nunca como um arquivo a abrir.
 */
export const SCHEMA_SNAPSHOT = /(^|\/)databases\/([^/]+)\.schema\.(json|obk)$/

/** O conector do snapshot do banco, ou null quando o arquivo não é um. */
export function snapshotConnector(file: string): string | null {
  return SCHEMA_SNAPSHOT.exec(file)?.[2] ?? null
}

const cell = (s: string) => s.replace(/\|/g, '\\|')

/**
 * `` `src/Cep.cs:12` ``; do snapshot do banco, `snapshot do banco `db.loja`` (no idioma da página); null quando o
 * lugar é o contrato.
 */
export function codeWhere(file: string, line: number, T: DocText = docText()): string | null {
  if (isContractFile(file)) return null
  const db = snapshotConnector(file)
  if (db) return T('snapshot do banco {db}', { db: `\`${cell(db)}\`` })
  return `\`${cell(file)}:${line}\``
}
