import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// O braço em .obk da Loja: o projeto da rodada vai para .obk antes do agente e volta para JSON (paraJson) antes da
// correção. Desde o projeto só em .obk (#288), o CLI não abre mais um projeto em JSON; o corretor tem de rodar o
// validate/docs/list/export numa cópia em .obk, senão o critério "válido" reprova toda rodada do braço.
const AGENTES = join(__dirname, '../bench/agentes')
const CLI = join(__dirname, '../out/main/cli.js')
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Mod = Record<string, any>
const carregar = (f: string) => import(/* @vite-ignore */ join(AGENTES, f)) as Promise<Mod>

const base = mkdtempSync(join(tmpdir(), 'bench-obk-correcao-'))
// A suíte roda no modo legado (test/setup-legacy-json.ts), que o CLI filho herdaria: a bancada roda o produto, só .obk.
const legado = process.env['VVPOST_LEGACY_JSON']
beforeAll(() => {
  delete process.env['VVPOST_LEGACY_JSON']
})
afterAll(() => {
  if (legado !== undefined) process.env['VVPOST_LEGACY_JSON'] = legado
  rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
})

describe.skipIf(!existsSync(CLI) && !process.env['CI'])('correção do braço .obk da Loja', () => {
  it('o projeto intocado, ida para .obk e volta para JSON, passa no critério "válido" e expõe a API da Loja', async () => {
    const [rodar, corrigir, obk] = await Promise.all(['rodar.mjs', 'corrigir.mjs', 'obk.mjs'].map(carregar))
    const { preparar } = rodar!
    const { artefatos } = corrigir!
    const { paraJson } = obk!
    const repo = preparar('vvpost', join(base, 'loja-api'), { tarefa: 'alterar-endpoint', obk: true, receitas: true })
    paraJson(join(repo, 'api'))
    const a = artefatos('vvpost', repo)
    expect(a.problemas).toEqual([])
    expect(a.valido).toBe(true)
    expect(a.loja?.paths).toBeTruthy()
    // A cópia em .obk da correção fica fora do repositório da rodada (o git status dele conta nas outras correções).
    expect(existsSync(join(repo, 'api-cli-correcao'))).toBe(false)
  }, 180_000)
})
