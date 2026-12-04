import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { pageHeader } from '@vvpost/core/docs'
import { lintWorkspace } from '../src/main/lint'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function workspace(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-contrato-'))
  dirs.push(dir)
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  return dir
}

const MODELO = '---\ntipo: modelo\nexige: Visão geral, #seguranca\n---\n## Visão geral\n\n_O que o serviço faz._\n\n## Segurança {#seguranca}\n\n_Como autentica._\n\n## Operação\n\nRoda no VVCloud.\n'

const unfilled = async (files: Record<string, string>) =>
  (await lintWorkspace(workspace(files))).findings
    .filter((f) => f.code === 'doc-template-unfilled')
    .map((f) => `${f.severity} ${f.file}:${f.line} ${f.label}`)
    .sort()

describe('contrato de modelo (exige: no cabeçalho da base)', () => {
  it('exige/requires é chave do cabeçalho, em lista', () => {
    expect(pageHeader('---\nrequires: A, #b\n---\n')?.fields).toEqual({ requires: 'A, #b' })
    expect(pageHeader(MODELO)?.fields['requires']).toBe('Visão geral, #seguranca')
  })

  it('acusa a seção exigida que ficou com o texto da base; a reescrita pelo título ou pelo {#id} cumpre', async () => {
    expect(
      await unfilled({
        'docs/modelos/servico.md': MODELO,
        'docs/pedidos.md': '---\nherda: docs/modelos/servico.md\n---\n## Visão geral\n\nCria e cancela pedidos.\n',
        'docs/frete.md': '---\nherda: docs/modelos/servico.md\n---\n## Visão geral\n\nCota o frete.\n\n## Autenticação {#seguranca}\n\nmTLS.\n'
      })
    ).toEqual(['warn docs/pedidos.md:2 Segurança'])
  })

  it('soma o que exige cada base da cadeia, aceita a reescrita numa base do meio e acusa a seção exigida que ninguém tem', async () => {
    const found = await unfilled({
      'docs/modelos/servico.md': MODELO,
      'docs/modelos/api.md': '---\nherda: docs/modelos/servico.md\nexige: Erros\n---\n## Visão geral\n\nUma API.\n',
      'docs/loja.md': '---\nherda: docs/modelos/api.md\n---\n## Segurança {#seguranca}\n\nBearer.\n'
    })
    // A Visão geral reescrita no modelo da API (abaixo do de serviço, que a exige) cumpre para a loja; o modelo da API
    // também herda do de serviço e é acusado pelo que não reescreveu.
    expect(found).toEqual(['warn docs/loja.md:2 Erros', 'warn docs/modelos/api.md:2 Segurança'])
  })
})
