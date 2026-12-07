/**
 * O "Onde" de um fato numa página: o arquivo e a linha no código. O contrato (`.obk`) não é fonte: o objeto que veio do
 * código leva ao `source` dele (a fusão em `mergeContract` já troca o arquivo), e o que só o contrato declara, sem código
 * nenhum, não tem onde: a célula fica sem caminho.
 */
export const isContractFile = (file: string): boolean => /\.obk$/.test(file) || /(^|\/)vvpost\.backend\.json$/.test(file)

const cell = (s: string) => s.replace(/\|/g, '\\|')

/** `` `src/Cep.cs:12` ``, ou null quando o lugar é o contrato. */
export function codeWhere(file: string, line: number): string | null {
  return isContractFile(file) ? null : `\`${cell(file)}:${line}\``
}
