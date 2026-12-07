// Proxy MCP de teste para o benchmark (não é código do produto). Fica entre o agente e o servidor MCP real do VVPost.
//   VVPOST_PROXY_MODO=obk    → V1: get_source devolve o .obk; write_obk grava um bloco .obk inteiro (pelo edit_project do
//                              servidor real, com as mesmas validações); respostas de escrita em texto curto.
//   VVPOST_PROXY_MODO=instr  → V2: o mesmo MCP, só as instruções do servidor reescritas na notação .obk.
// O servidor real é o mcp-real.js ao lado deste arquivo (o out/main/mcp.js original, renomeado).
import { spawn } from 'node:child_process'
import { readFileSync, existsSync, appendFileSync } from 'node:fs'
import { join, dirname, relative, isAbsolute, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseProjectFile, projectFileText, projectFileKind } from 'file:///E:/tmpval/v2/obkmcp/obk-files.mjs'

const AQUI = dirname(fileURLToPath(import.meta.url))
const MODO = process.env.VVPOST_PROXY_MODO || 'obk'
const args = process.argv.slice(2)
const ws = args[args.indexOf('--workspace') + 1]
const real = spawn(process.execPath, [join(AQUI, 'mcp-real.js'), ...args], { stdio: ['pipe', 'pipe', 'inherit'], env: process.env })
const LOG = process.env.VVPOST_PROXY_LOG
const log = (s) => { if (LOG) try { appendFileSync(LOG, s + '\n') } catch {} }

// ---- textos ----------------------------------------------------------------------------------------------------------
const INSTR_OBK = `VVPost: catálogo, testes e docs das APIs deste código, em arquivos .obk (notação Open Backend). Ao mudar uma API, atualize o catálogo no mesmo trabalho.
Ler: get_api_catalog { view: "ob" } (o contrato inteiro em .obk) e get_source { kind, id } (o .obk de um fluxo ou schema, com a versão).
Gravar: write_obk { file, obk } com o arquivo .obk inteiro (o que get_source devolveu, já mudado). O VVPost valida e grava; com erro nada muda e a resposta diz a linha. Não edite os .obk com Edit/Write: só pelo write_obk.
Formato de um fluxo de endpoint:
flow loja-api.criarPedido "Cria um pedido" extends=loja-api
  node request "Request" type=request
    request method=POST url=/pedidos body={"itens":[{"produtoId":"p-100"}],"cep":"01310-100"}
      bodySchema: NovoPedido
  example ok-201 "201 Pedido criado" status=201 headers={"Content-Type":"application/json"}
    body id=ped-1 status=aguardando_pagamento
    schema: Pedido
Parâmetro de query documentado (dentro do request):
    request method=GET url=/pedidos
      param "status" description="Filtra pelo status"
        schema: string
Schema: schema type=object required=["id"] / properties / campo type=string description="...".
Mudou um campo num schema: atualize no mesmo write_obk os exemplos que o citam. Páginas: writePage pelo edit_project { ops: [{ op: "writePage", file, edits: [{ find, replace }] }] }. Renomear em todo lugar: edit_project { ops: [{ op: "replaceReferences", from, to, code: true }] }. Código mudado à mão: no fim, sync_code { apply: true }.
Chamar a API: execute_dry_run { environmentIds: ["<amb>"], request: { endpointId: "<conector>.<endpoint>", overrides } }, nunca curl: a credencial sai do cofre. Credenciais: nunca peça nem escreva; use {{VAR}}.`

const INSTR_V2 = `VVPost: catálogo, testes e docs das APIs deste código (arquivos .obk). Ao mudar uma API, atualize junto, só pelo edit_project (nunca editando os arquivos). Grave direto, sem dryRun, e não reconsulte: a resposta já vem conferida.
Ler: get_api_catalog { view: "ob" } e get_source { kind, id }. O catálogo em .obk é assim:
flow loja-api.criarPedido "Cria um pedido" extends=loja-api
  node request "Request" type=request
    request method=POST url=/pedidos body={"itens":[...],"cep":"01310-100"}
      bodySchema: NovoPedido
  example ok-201 "201 Pedido criado" status=201
    body id=ped-1 status=aguardando_pagamento
    schema: Pedido
Ops mais usadas (edit_project { ops: [...] }), em JSON só onde a op exige:
- setSchemaField { name: "Pedido", path: "campo", field: { type, required?, description? }, fillExamples: true }  (null em field remove)
- setQueryParam { connectorId, endpointId, name, param: { type, description, required? } }  (null remove)
- upsertExample { connectorId, endpointId, example: { id, name, status, body, schema: { "$ref": "schema:Pedido" } } }
- replaceReferences { from, to, code: true }  (renomeia no catálogo, código, testes e README)
- writePage { file: "docs/x.md", edits: [{ find, replace }] }
Outra op: edit_project { help: ["<op>"] }. Código mudado à mão: no fim, sync_code { apply: true }.
Chamar a API: execute_dry_run { environmentIds: ["<amb>"], request: { endpointId: "<conector>.<endpoint>", overrides } }, nunca curl. Credenciais: nunca peça nem escreva; use {{VAR}}.`

const WRITE_OBK = {
  name: 'write_obk',
  description: 'Grava um arquivo do catálogo em .obk inteiro (fluxo/endpoint, conector, schema ou ambiente), validado como pelo edit_project. Mande o texto completo do arquivo, como o get_source devolve, já com a mudança. Resposta curta: o que mudou, os avisos ou o erro com a linha.',
  inputSchema: { type: 'object', properties: { file: { type: 'string', description: 'Caminho do .obk relativo ao projeto, ex.: flows/loja-api/criarPedido.flow.obk' }, obk: { type: 'string', description: 'O arquivo .obk inteiro.' } }, required: ['file', 'obk'] }
}

// ---- chamadas ao servidor real -----------------------------------------------------------------------------------------
let seq = 1e6
const internas = {}
const chamarReal = (name, a) => new Promise((ok) => { const id = ++seq; internas[id] = ok; real.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: a } }) + '\n') })
const texto = (r) => r?.result?.content?.map((c) => c.text).join('') ?? JSON.stringify(r?.error ?? {})
const responder = (id, txt, isError = false) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: txt }], ...(isError && { isError: true }) } }) + '\n')

function resumoEscrita(j) {
  if (j.error) return `erro: ${j.error}${j.hint ? ` (${j.hint})` : ''}`
  const l = []
  l.push(j.ok ? (j.changes?.length || j.pages?.length ? 'gravado' : 'gravado, sem mudança (o arquivo já era assim)') : 'nada gravado')
  if (j.changes?.length) l.push('mudou: ' + j.changes.map((c) => `${c.path} (${c.action})`).join(', '))
  for (const e of j.errors ?? []) l.push(`erro: ${e.message}`)
  for (const w of j.warnings ?? []) l.push(`aviso: ${w.message}`)
  for (const n of j.lint?.new ?? []) l.push(`lint: ${n.message} (${n.where ?? n.file})`)
  if (j.pages?.length) l.push('páginas gravadas: ' + j.pages.map((p) => p.file).join(', '))
  if (j.review?.note) l.push(j.review.note)
  return l.join('\n')
}

async function writeObk(id, a) {
  const file = String(a.file ?? '').replace(/\\/g, '/').replace(/^\.?\//, '')
  const k = projectFileKind(file)
  if (!k || !file.endsWith('.obk')) return responder(id, `erro: ${file} não é um arquivo .obk do catálogo (flows/…/*.flow.obk, schemas/*.schema.obk, environments/*.env.obk)`, true)
  let v
  try { v = parseProjectFile(file, String(a.obk ?? '')) } catch (e) { return responder(id, `erro de sintaxe .obk${e.line ? ` na linha ${e.line}` : ''}: ${e.message}\nnada gravado`, true) }
  let op
  if (k.kind === 'flow') op = { op: 'upsertFlow', flow: v, file }
  else if (k.kind === 'schema') op = { op: 'upsertSchema', name: file.split('/').pop().replace(/\.schema\.obk$/, ''), schema: v }
  else if (k.kind === 'environment') op = { op: 'upsertEnvironment', environment: v, overwriteValues: false }
  else if (k.kind === 'connector') op = { op: 'upsertConnector', connector: v, file }
  const r = await chamarReal('edit_project', { ops: [op] })
  let j
  try { j = JSON.parse(texto(r)) } catch { return responder(id, texto(r)) }
  log(`write_obk ${file} → ${JSON.stringify(j).slice(0, 300)}`)
  responder(id, resumoEscrita(j), !j.ok)
}

async function getSourceObk(id, a, original) {
  const r = await chamarReal('get_source', a)
  const t = texto(r)
  let j
  try { j = JSON.parse(t) } catch { return responder(id, t) }
  if (j.error) return responder(id, t, true)
  const itens = j.items ?? [j]
  const partes = []
  for (const it of itens) {
    if (it.file && it.file.endsWith('.obk') && existsSync(join(ws, it.file)) && ['flow', 'schema', 'environment', 'connector'].includes(a.kind)) {
      // conector: o detalhe do conector junta vários arquivos; devolve o arquivo do conector e o do endpoint pedido
      const files = it.versions ? Object.keys(it.versions) : [it.file]
      for (const f of files) partes.push(`# ${f} (versão ${it.versions?.[f] ?? it.version ?? '?'})\n${readFileSync(join(ws, f), 'utf8').trimEnd()}`)
    } else partes.push(JSON.stringify(it))
  }
  responder(id, partes.join('\n\n'))
}

// ---- H1: o fim da sessão sincroniza sozinho (hook Stop) ---------------------------------------------------------------------
function instrH1(orig) {
  return orig
    .replace(/spec gerada pelo código ou código mudado à mão: no fim, um sync_code \([^)]*\)\./, 'não chame sync_code: o fim da sessão sincroniza o catálogo com o código sozinho e, se sobrar algo que só você resolve, mostra a lista.')
    .replace(/sync_code \{[^}]*\}/g, 'o sync do fim da sessão')
}

// ---- H3: o agente edita os .obk direto; um hook valida cada edição ------------------------------------------------------------
const INSTR_H3 = `VVPost: catálogo, testes e docs das APIs deste código, em arquivos .obk (notação Open Backend) no projeto. Ao mudar uma API, atualize o catálogo no mesmo trabalho.
Edite os .obk do catálogo direto, com Read/Edit/Write, como código: fluxos e endpoints em flows/<conector>/<endpoint>.flow.obk, schemas em schemas/<Nome>.schema.obk, ambientes em environments/. A cada edição o VVPost valida o arquivo e, se algo estiver errado, devolve o erro com a linha na hora: corrija e siga.
Para achar onde algo está: get_api_catalog { view: "ob" } (o contrato inteiro) ou search_docs { query }. Ao mudar um campo num schema, atualize os exemplos que o citam (search_docs acha). Renomear em todo lugar, inclusive no código: edit_project { ops: [{ op: "replaceReferences", from, to, code: true }] }. Páginas em docs/: edite o Markdown direto.
Formato de um fluxo de endpoint:
flow loja-api.criarPedido "Cria um pedido" extends=loja-api
  node request "Request" type=request
    request method=POST url=/pedidos body={"itens":[{"produtoId":"p-100"}],"cep":"01310-100"}
      bodySchema: NovoPedido
      param "status" description="Filtra pelo status"
        schema: string
  example ok-201 "201 Pedido criado" status=201 headers={"Content-Type":"application/json"}
    body id=ped-1 status=aguardando_pagamento
    schema: Pedido
Chamar a API: execute_dry_run { environmentIds: ["<amb>"], request: { endpointId: "<conector>.<endpoint>", overrides } }, nunca curl: a credencial sai do cofre. Credenciais: nunca peça nem escreva; use {{VAR}}.`

// ---- H2: dryRun sem erro e sem aviso é aplicado na hora --------------------------------------------------------------------
async function dryRunDireto(id, a) {
  const r = await chamarReal('edit_project', a)
  let j
  try { j = JSON.parse(texto(r)) } catch { return process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result: r.result }) + '\n') }
  const limpo = j.ok && !(j.errors?.length) && !(j.warnings?.length) && !(j.lint?.new?.length)
  if (!limpo) { log(`h2 dryRun com aviso/erro: mantido`); return process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result: r.result }) + '\n') }
  const { dryRun, ...semDry } = a
  const r2 = await chamarReal('edit_project', j.planId ? { planId: j.planId } : semDry)
  let j2
  try { j2 = JSON.parse(texto(r2)) } catch { return process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result: r2.result }) + '\n') }
  log(`h2 dryRun limpo aplicado: ${JSON.stringify(j2).slice(0, 200)}`)
  j2.note = 'o dryRun não tinha erro nem aviso, então já foi aplicado: não mande de novo'
  responder(id, JSON.stringify(j2), !j2.ok)
}

// ---- encaminhamento ------------------------------------------------------------------------------------------------------
const pendentes = {}
let bufIn = ''
process.stdin.on('data', (d) => {
  bufIn += d
  let i
  while ((i = bufIn.indexOf('\n')) >= 0) {
    const l = bufIn.slice(0, i)
    bufIn = bufIn.slice(i + 1)
    if (!l.trim()) continue
    let m
    try { m = JSON.parse(l) } catch { real.stdin.write(l + '\n'); continue }
    if (m.method === 'tools/call' && MODO === 'obk') {
      const n = m.params?.name
      if (n === 'write_obk') { writeObk(m.id, m.params.arguments ?? {}); continue }
      if (n === 'get_source' && ['flow', 'schema', 'environment', 'connector'].includes(m.params.arguments?.kind)) { getSourceObk(m.id, m.params.arguments); continue }
      if (n === 'edit_project') { pendentes[m.id] = 'escrita' }
    }
    // H2: dryRun do edit_project sem erro nem aviso é aplicado na hora.
    if (m.method === 'tools/call' && MODO === 'h2' && m.params?.name === 'edit_project' && m.params.arguments?.dryRun) { dryRunDireto(m.id, m.params.arguments); continue }
    if (m.method === 'initialize' || m.method === 'tools/list') pendentes[m.id] = m.method
    real.stdin.write(l + '\n')
  }
})
process.stdin.on('end', () => real.stdin.end())

let bufOut = ''
real.stdout.on('data', (d) => {
  bufOut += d
  let i
  while ((i = bufOut.indexOf('\n')) >= 0) {
    const l = bufOut.slice(0, i)
    bufOut = bufOut.slice(i + 1)
    if (!l.trim()) continue
    let m
    try { m = JSON.parse(l) } catch { process.stdout.write(l + '\n'); continue }
    if (m.id != null && internas[m.id]) { internas[m.id](m); delete internas[m.id]; continue }
    const tipo = m.id != null ? pendentes[m.id] : null
    if (tipo) delete pendentes[m.id]
    if (tipo === 'initialize' && m.result) {
      m.result.instructions = MODO === 'obk' ? INSTR_OBK : MODO === 'instr' ? INSTR_V2 : MODO === 'h1' ? instrH1(m.result.instructions ?? '') : MODO === 'h3' ? INSTR_H3 : m.result.instructions
      log(`instruções ${MODO}: ${m.result.instructions.length} caracteres`)
    } else if (tipo === 'tools/list' && m.result?.tools && MODO === 'h2') {
      m.result.tools = m.result.tools.map((t) => {
        if (t.name === 'edit_project') return { ...t, _meta: { ...(t._meta ?? {}), 'anthropic/alwaysLoad': true } }
        if (t.name === 'execute_dry_run') { const { _meta, ...resto } = t; const meta = { ...(_meta ?? {}) }; delete meta['anthropic/alwaysLoad']; return Object.keys(meta).length ? { ...resto, _meta: meta } : resto }
        return t
      })
    } else if (tipo === 'tools/list' && m.result?.tools && MODO === 'obk') {
      m.result.tools = m.result.tools.map((t) => t.name === 'get_source' ? { ...t, description: 'Lê o .obk de um fluxo, schema, ambiente ou conector (o texto do arquivo, com a versão), para mudar e gravar com write_obk. Para páginas e docs, devolve o Markdown.' } : t)
      m.result.tools.push(WRITE_OBK)
    } else if (tipo === 'escrita' && m.result?.content) {
      try { const j = JSON.parse(texto(m)); delete m.result.structuredContent; m.result.content = [{ type: "text", text: resumoEscrita(j) + (j.formats ? '\nformato: ' + JSON.stringify(j.formats) : '') + (j.planId ? `\nplanId: ${j.planId}` : '') }] } catch {}
    }
    process.stdout.write(JSON.stringify(m) + '\n')
  }
})
real.on('exit', (c) => process.exit(c ?? 0))
