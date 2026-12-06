// Etapa 5 do Open Backend: em cada backend grande, os fatos que os extratores do VVPost acham no código (todos os
// tipos, rotas e colunas incluídas), gravados como o vvpost.backend.json de hoje e como Open Backend, com o tamanho de
// cada um. Sem custo de modelo: só clona e extrai.
//   node bench/agentes/grandes/cobertura.mjs [--repos gitea,eshop] [--saida bench/agentes/resultados/<data>-grandes]
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
import { GRANDES } from './repos.mjs'
import { REFERENCIA } from './referencia.mjs'

const RAIZ = resolve(fileURLToPath(import.meta.url), '../../../..')
const jiti = createJiti(import.meta.url)
const { readBackendFacts } = await jiti.import(join(RAIZ, 'packages/core/src/docs/facts/read.ts'))
const { factKinds } = await jiti.import(join(RAIZ, 'packages/core/src/docs/backend-facts.ts'))
const { initContract } = await jiti.import(join(RAIZ, 'packages/core/src/docs/facts/contract-sync.ts'))
const { fromBackend } = await jiti.import(join(RAIZ, 'packages/core/src/open-backend/backend.ts'))
const { emitOpenBackend, parseOpenBackend } = await jiti.import(join(RAIZ, 'packages/core/src/open-backend/notation.ts'))

const arg = (n) => {
  const i = process.argv.indexOf(n)
  return i > 0 ? process.argv[i + 1] : undefined
}
const filtro = arg('--repos')?.split(',')
const saida = resolve(arg('--saida') ?? join(RAIZ, 'bench/agentes/resultados', `${new Date().toISOString().slice(0, 10)}-grandes`))
const cache = resolve(arg('--cache') ?? join(tmpdir(), 'vvpost-grandes'))
mkdirSync(saida, { recursive: true })
mkdirSync(cache, { recursive: true })
const fixados = existsSync(join(saida, 'commits.json')) ? JSON.parse(readFileSync(join(saida, 'commits.json'), 'utf8')) : {}

const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 }).trim()
// Tokens aproximados (4 caracteres por token), o mesmo nas duas formas.
const tokens = (t) => Math.round(t.length / 4)

const linhas = []
function gravar() {
  writeFileSync(join(saida, 'commits.json'), `${JSON.stringify(fixados, null, 2)}\n`)
  const anteriores = existsSync(join(saida, 'cobertura.json')) ? JSON.parse(readFileSync(join(saida, 'cobertura.json'), 'utf8')) : []
  const todas = [...anteriores.filter((a) => !linhas.some((l) => l.id === a.id)), ...linhas].sort((a, b) => GRANDES.findIndex((g) => g.id === a.id) - GRANDES.findIndex((g) => g.id === b.id))
  writeFileSync(join(saida, 'cobertura.json'), `${JSON.stringify(todas, null, 2)}\n`)
  const fmt = (n) => n.toLocaleString('pt-BR')
  const md = [
    '# Backends grandes: o que os extratores acham e o tamanho do contrato',
    '',
    'Gerado por `bench/agentes/grandes/cobertura.mjs`. Tokens aproximados (4 caracteres por token). A referência conta o padrão de cada framework no código (`referencia.mjs`), sem os extratores do VVPost: é aproximada (não segue prefixo de grupo, conta declarações).',
    '',
    '| Repositório | Arquitetura | Linguagem | Arquivos | Objetos | Tipos | JSON (caracteres) | Open Backend | OB / JSON |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...todas.map((l) => `| ${l.id} | ${l.arquitetura}, ${l.tamanho} | ${l.linguagem} | ${fmt(l.arquivosVersionados)} | ${fmt(l.objetos)} | ${Object.entries(l.porTipo).map(([k, v]) => `${k} ${v}`).join(', ') || '—'} | ${fmt((l.porTipo.route ?? 0) + (l.porTipo.operation ?? 0))} / ${fmt(l.referencia?.rotas ?? 0)} | ${fmt(l.porTipo.table ?? 0)} / ${fmt(l.referencia?.tabelas ?? 0)} | ${fmt(l.caracteresJson)} | ${fmt(l.caracteresOb)} | ${l.caracteresJson ? `${Math.round((100 * l.caracteresOb) / l.caracteresJson)}%` : '—'} |`)
  ].join('\n')
  writeFileSync(join(saida, 'cobertura.md'), `${md}\n`)
}
for (const r of GRANDES.filter((x) => !filtro || filtro.includes(x.id))) {
  const dir = join(cache, r.id)
  if (!existsSync(dir)) {
    git(cache, 'clone', '--quiet', '--filter=blob:limit=2m', '--no-checkout', r.url, r.id)
    git(dir, 'checkout', '--quiet', fixados[r.id] ?? 'HEAD')
  }
  const commit = git(dir, 'rev-parse', 'HEAD')
  fixados[r.id] = commit
  const ws = join(dir, '.vvpost-grandes')
  mkdirSync(ws, { recursive: true })
  const inicio = Date.now()
  // Todos os tipos que os extratores conhecem, rotas, chamadas e colunas incluídas (o workspace só lê os citáveis).
  const facts = await readBackendFacts(dir, { skipDirs: [ws], kinds: factKinds() })
  const tipos = [...new Set(facts.facts.map((f) => f.kind))].sort()
  const contrato = initContract(facts.facts, { kinds: tipos, schema: 'https://vvpost.dev/schemas/v1/backend.json' })
  const json = `${JSON.stringify(contrato, null, 2)}\n`
  const ob = emitOpenBackend(fromBackend(contrato, r.id))
  // O Open Backend lido de volta dá o mesmo contrato (sem perda).
  const volta = emitOpenBackend(parseOpenBackend(ob))
  const porTipo = Object.fromEntries(Object.entries(contrato.objects ?? {}).map(([k, v]) => [k, Object.keys(v).length]))
  const pasta = join(saida, r.id)
  mkdirSync(pasta, { recursive: true })
  writeFileSync(join(pasta, 'vvpost.backend.json'), json)
  writeFileSync(join(pasta, 'contrato.obk'), ob)
  const linha = {
    id: r.id,
    arquitetura: r.arquitetura,
    tamanho: r.tamanho,
    linguagem: r.linguagem,
    commit,
    arquivosVersionados: git(dir, 'ls-files').split('\n').length,
    objetos: Object.values(porTipo).reduce((a, b) => a + b, 0),
    porTipo,
    caracteresJson: json.length,
    caracteresOb: ob.length,
    tokensJson: tokens(json),
    tokensOb: tokens(ob),
    idaEVolta: volta === ob,
    referencia: REFERENCIA[r.id]?.(dir),
    segundos: Math.round((Date.now() - inicio) / 1000)
  }
  linhas.push(linha)
  gravar()
  console.log(`${r.id}: ${linha.objetos} objetos (${Object.keys(porTipo).length} tipos), JSON ${linha.caracteresJson} × OB ${linha.caracteresOb} caracteres, ida e volta ${linha.idaEVolta ? 'ok' : 'DIFERENTE'}`)
}
