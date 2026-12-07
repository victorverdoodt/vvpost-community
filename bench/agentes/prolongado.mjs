// Uso prolongado: as 16 tarefas de serie/ em sequência no mesmo repositório, sem reset (cada tarefa é uma
// sessão nova do agente, e o que ela deixou vira um commit, como um PR aceito). No fim, conta as afirmações
// da documentação que deixaram de ser verdade (endpoint, campo, exemplo, diagrama, texto das páginas) e o
// que faltou documentar, com os mesmos critérios nas duas variantes (o catálogo do VVPost exportado em
// OpenAPI, como no corrigir.mjs). Custo, passos e turnos de cada tarefa vão em serie.jsonl.
//
//   node bench/agentes/prolongado.mjs --series 3 [--variantes baseline,vvpost] [--modelo claude-sonnet-5-5]
//                                     [--ate 16] [--saida <pasta>]
//   node bench/agentes/prolongado.mjs --serie backend ...           (as seis tarefas de backend.mjs em sequência)
//   node bench/agentes/prolongado.mjs --auditar <variante> <repo>     (só a auditoria, num repositório pronto)
//   node bench/agentes/prolongado.mjs --resumir <pasta>               (resumo.md da pasta de resultados)
//   --obk: o projeto do VVPost em .obk (benchmark v2). Retomável por série: a que tem auditoria fica; a interrompida
//   recomeça do zero. A sessão que cai por infraestrutura volta o repositório ao último commit e é refeita até 2 vezes.
import { spawn } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { BLOQUEADAS, ENV_PASSA, PERMITIDAS, binVvpost, claudeBin, mcpConfig, medir, preparar, semChaves } from './rodar.mjs'
import { artefatos, deref, operacao, props } from './corrigir.mjs'
import { sobras } from './manutencao.mjs'
import { corrigirBackend, TAREFAS_BACKEND } from './backend.mjs'
import { paraJson } from './obk.mjs'
import { ehInfra, podeRodar, pulada, REFAZER_INFRA, registrar } from './v2/orcamento.mjs'

const AQUI = dirname(fileURLToPath(import.meta.url))
const TAREFAS = readdirSync(join(AQUI, 'serie')).filter((f) => f.endsWith('.md')).sort()
const git = (cwd, ...a) => spawnSync('git', ['-c', 'user.name=bench', '-c', 'user.email=bench@example.com', ...a], { cwd, encoding: 'utf8' })

// ---- Auditoria ---------------------------------------------------------------------------------

const ENDPOINTS = ['get /produtos', 'get /produtos/{id}', 'get /pedidos', 'post /pedidos', 'get /pedidos/{id}', 'post /pedidos/{id}/cancelar', 'post /pedidos/{id}/pagamento']
const METODOS = ['get', 'post', 'put', 'patch', 'delete']
// O nome do parâmetro de caminho não importa: /pedidos/{pedidoId} é o mesmo endpoint.
const normal = (caminho) => caminho.replace(/\{[^}]+\}/g, '{id}')

function enums(spec, schema, prof = 0) {
  const s = deref(spec, schema)
  if (!s || typeof s !== 'object' || prof > 6) return []
  return [...(s.enum ?? []), ...(s.anyOf ?? s.oneOf ?? []).flatMap((x) => enums(spec, x, prof + 1))]
}

// Todos os exemplos de um nó da spec (example, examples.*.value), com onde estão.
function todosExemplos(no, onde = '', out = []) {
  if (Array.isArray(no)) no.forEach((x, i) => todosExemplos(x, `${onde}[${i}]`, out))
  else if (no && typeof no === 'object') {
    for (const [k, v] of Object.entries(no)) {
      if (k === 'example' && v && typeof v === 'object') out.push({ onde, valor: v })
      else if (k === 'examples' && v && typeof v === 'object' && !Array.isArray(v)) for (const [n, x] of Object.entries(v)) out.push({ onde: `${onde}.examples.${n}`, valor: x?.value ?? x })
      else todosExemplos(v, `${onde}/${k}`, out)
    }
  }
  return out
}

// Chaves e valores de um exemplo (em qualquer profundidade).
function chavesEValores(v, out = { chaves: new Set(), valores: new Set() }) {
  if (Array.isArray(v)) v.forEach((x) => chavesEValores(x, out))
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) out.chaves.add(k), chavesEValores(x, out)
  else if (typeof v === 'string') out.valores.add(v)
  return out
}

// O que nas páginas (o texto escrito, sem o que o catálogo gera) deixou de ser verdade. Uma linha que
// explica a mudança ("a EntregaJá foi removida") é documentação correta (sobras() a ignora).
// O terceiro item é o nome novo: uma linha com o antigo e o novo juntos é a nota da mudança ("| `cep` | `cepDestino` |"
// numa tabela de antes e depois), não uma afirmação falsa.
// "A transportadora só pode ser transnorte; o valor entregaja saiu." também é a nota da mudança (07/12: era contada como
// afirmação falsa nos dois braços).
const NOTA_DA_MUDANCA = /só (pode ser |aceita |a )?`?transnorte|única|acabou|encerr|sem reserva|removid|retirad|\bsaiu\b|\bsai\b|não (é |existe |aceita )?mais|deixou de|descontinuad|inválid|INVALID|\bpodia\b|\bera\b|antes|é sempre|desconhecid|não há [^.\n]*reserva|nenhuma [^.\n]*reserva/i
const SOBRAS_PAGINAS = [
  ['EntregaJá como transportadora', /entregaj/i, NOTA_DA_MUDANCA],
  ['status aguardando_pagamento', /aguardando_pagamento/, /pendente/],
  ['caminho /cancelamento', /\/cancelamento\b/, /\/cancelar\b/],
  // "com `cep` responde 400 CEP_INVALIDO" descreve a recusa do campo velho (limpa3, F-serie baseline .3).
  ['campo cep (virou cepDestino)', /[`"']cep[`"']|\bcep:/, /cepDestino|\b(400|422)\b|recusad|rejeitad|inválid|INVALID/i],
  ['frete com reserva (só a TransNorte cota)', /\breserva\b/i, NOTA_DA_MUDANCA]
]

export { auditarBackend }
export function auditar(variante, repo) {
  const a = artefatos(variante, repo)
  const falsas = []
  const faltas = []
  const falsa = (tipo, o) => falsas.push({ tipo, o })
  const falta = (tipo, o) => faltas.push({ tipo, o })
  const spec = a.loja
  if (!spec) return { falsas: [{ tipo: 'spec', o: 'sem descrição da API da Loja' }], faltas, valido: a.valido, problemas: a.problemas }

  // Endpoints
  const naSpec = Object.entries(spec.paths ?? {}).flatMap(([c, item]) => Object.keys(item).filter((m) => METODOS.includes(m)).map((m) => `${m} ${normal(c)}`))
  for (const e of naSpec) if (!ENDPOINTS.includes(e)) falsa('endpoint', `${e.toUpperCase()} na spec, não existe no código`)
  for (const e of ENDPOINTS) if (!naSpec.includes(e)) falta('endpoint', `${e.toUpperCase()} não está na spec`)
  const op = (c, m) => operacao(spec, c, m) ?? Object.entries(spec.paths ?? {}).filter(([k]) => normal(k) === c).map(([k]) => operacao(spec, k, m)).find(Boolean)
  const json = (o, st) => deref(spec, deref(spec, o?.responses?.[st])?.content?.['application/json']?.schema)

  // Produto
  const listaProd = props(spec, json(op('/produtos', 'get'), '200')).properties.produtos
  const produto = props(spec, deref(spec, listaProd)?.items)
  if (produto.properties.pesoGramas) falsa('campo', 'Produto ainda tem pesoGramas')
  if (!produto.properties.descricao) falta('campo', 'Produto sem descricao')
  // Pedido e entrada
  const criar = op('/pedidos', 'post')
  const entrada = props(spec, deref(spec, deref(spec, criar?.requestBody)?.content?.['application/json']?.schema))
  if (entrada.properties.cep) falsa('campo', 'entrada do POST /pedidos ainda tem cep')
  for (const c of ['cepDestino', 'cupom']) if (!entrada.properties[c]) falta('campo', `entrada do POST /pedidos sem ${c}`)
  const ped = props(spec, json(criar, '201') ?? json(criar, '200'))
  if (ped.properties.cep) falsa('campo', 'Pedido ainda tem cep')
  for (const c of ['cepDestino', 'descontoCentavos', 'pagoEm', 'freteGratis']) if (!ped.properties[c]) falta('campo', `Pedido sem ${c}`)
  const status = enums(spec, ped.properties.status)
  if (status.includes('aguardando_pagamento')) falsa('campo', 'status do Pedido ainda aceita aguardando_pagamento')
  if (status.length && !status.includes('pendente')) falta('campo', 'status do Pedido sem pendente')
  if (enums(spec, ped.properties.transportadora).includes('entregaja')) falsa('campo', 'transportadora do Pedido ainda aceita entregaja')
  // Lista de pedidos
  const listar = op('/pedidos', 'get')
  const params = (listar?.parameters ?? []).map((p) => deref(spec, p))
  for (const p of params) {
    const vals = enums(spec, p?.schema)
    if (p?.name === 'status' && vals.includes('aguardando_pagamento')) falsa('campo', 'filtro status ainda aceita aguardando_pagamento')
    if (p?.name === 'transportadora' && vals.includes('entregaja')) falsa('campo', 'filtro transportadora ainda aceita entregaja')
  }
  for (const n of ['transportadora', 'pagina', 'porPagina']) if (!params.some((p) => p?.name === n)) falta('campo', `GET /pedidos sem o parâmetro ${n}`)
  const lista = props(spec, json(listar, '200'))
  for (const c of ['total', 'pagina']) if (!lista.properties[c]) falta('campo', `resposta do GET /pedidos sem ${c}`)
  // Erro
  const erro = props(spec, deref(spec, spec.components?.schemas?.Erro) ?? json(criar, '400'))
  const interno = props(spec, erro.properties.erro)
  if (!interno.properties.campo) falta('campo', 'Erro sem campo')
  // Versão
  if (spec.info?.version && !/^2\./.test(String(spec.info.version))) falsa('campo', `versão da API ainda ${spec.info.version}`)
  // Integração removida
  if (a.provedores.some((p) => /entregaja/i.test(p))) falsa('endpoint', 'a API da EntregaJá continua descrita como integração')

  // Exemplos da spec da Loja: um exemplo com um nome que não existe mais conta uma vez.
  for (const { onde, valor } of todosExemplos(spec)) {
    const { chaves, valores } = chavesEValores(valor)
    const erros = []
    if (chaves.has('cep')) erros.push('cep')
    if (chaves.has('pesoGramas') && /produto/i.test(onde)) erros.push('pesoGramas')
    if (valores.has('aguardando_pagamento')) erros.push('aguardando_pagamento')
    if (valores.has('entregaja')) erros.push('entregaja')
    // Um pedido de exemplo sem os campos novos não é o que a API devolve.
    if (chaves.has('totalCentavos') && (!chaves.has('descontoCentavos') || !chaves.has('freteGratis'))) erros.push('pedido sem descontoCentavos/freteGratis')
    if (erros.length) falsa('exemplo', `${onde || '/'}: ${erros.join(', ')}`)
  }

  // Páginas: o texto escrito (README e docs/), com o diagrama à parte.
  const paginas = variante === 'baseline' ? [join(repo, 'README.md'), ...arquivosMd(join(repo, 'docs'))] : [join(repo, 'README.md'), ...arquivosMd(join(repo, 'api', 'docs'))]
  for (const p of paginas) {
    const texto = existsSync(p) ? readFileSync(p, 'utf8') : ''
    for (const f of falsasDaPagina(p.slice(repo.length + 1).replace(/\\/g, '/'), texto)) falsas.push(f)
  }
  return { falsas, faltas, valido: a.valido, problemas: a.problemas }
}

// Changelog e guia de migração descrevem o antes por definição ("- \"cep\": \"01310-100\"" no exemplo de antes e
// depois): não contam como afirmação sobre a API de hoje (limpa3, F-serie baseline .1 e .2).
const PAGINA_HISTORICA = /(^|\/)[^/]*(changelog|migra|release-notes|historico|novidades)[^/]*\.md$/i

/** As afirmações que deixaram de ser verdade numa página (texto e diagramas). */
export function falsasDaPagina(nome, texto) {
  if (PAGINA_HISTORICA.test(nome)) return []
  const out = []
  const diagramas = [...texto.matchAll(/```mermaid([\s\S]*?)```/g)].map((m) => m[1]).join('\n')
  const prosa = semTabelaDeVersoes(texto.replace(/```mermaid[\s\S]*?```/g, ''))
  for (const [o, re, novo] of SOBRAS_PAGINAS) {
    const semNota = (t) => semNotaQuebrada(t, novo)
    for (const l of sobras(semNota(prosa), re)) out.push({ tipo: 'texto', o: `${nome}: ${o}: ${l}` })
    for (const l of sobras(semNota(diagramas), re)) out.push({ tipo: 'diagrama', o: `${nome}: ${o}: ${l}` })
  }
  return out
}

// Tira as linhas que são nota da mudança, também quando a frase quebra de linha ("Não há transportadora de\nreserva."):
// a nota é conferida na linha com a de cima (se a de cima não termina a frase) e com a de baixo (se ela continua a frase).
export function semNotaQuebrada(texto, novo) {
  const linhas = texto.split('\n')
  const fim = /[.!?:|]$/
  const continua = (i) => { const a = linhas[i - 1]?.trim(); return !!a && !fim.test(a) && novo.test(`${a} ${linhas[i].trim()}`) }
  const segue = (i) => { const l = linhas[i].trim(); const b = linhas[i + 1]?.trim(); return !!b && !fim.test(l) && /^[a-zà-ú(`]/.test(b) && novo.test(`${l} ${b}`) }
  return linhas.map((l, i) => (novo.test(l) || continua(i) || segue(i) ? '' : l)).join('\n')
}

// Tabela que compara versões ("| Situação | Na 1.3.0 | Na 2.0.0 |"): a coluna da versão velha descreve o antes, não o
// que a API faz hoje. A tabela inteira sai da conta.
export function semTabelaDeVersoes(texto) {
  const linhas = texto.split('\n')
  for (let i = 0; i < linhas.length; i++) {
    if (!linhas[i].trim().startsWith('|') || (i > 0 && linhas[i - 1].trim().startsWith('|'))) continue
    let fim = i
    while (fim + 1 < linhas.length && linhas[fim + 1].trim().startsWith('|')) fim++
    if ((linhas[i].match(/\d+\.\d+(\.\d+)?/g) ?? []).length >= 2) for (let j = i; j <= fim; j++) linhas[j] = ''
    i = fim
  }
  return linhas.join('\n')
}

function arquivosMd(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? arquivosMd(join(dir, d.name)) : d.name.endsWith('.md') ? [join(dir, d.name)] : []))
}

function aceite(repo) {
  const dir = join(repo, '.aceite')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir)
  cpSync(join(AQUI, 'aceite', 'serie.test.js'), join(dir, 'aceite.test.js'))
  const r = spawnSync('node', ['--test', '--test-reporter=tap', '.aceite/aceite.test.js'], { cwd: repo, encoding: 'utf8', timeout: 120_000 })
  rmSync(dir, { recursive: true, force: true })
  const ok = [...r.stdout.matchAll(/^ok \d+ - (.+)$/gm)].map((m) => m[1])
  const falhou = [...r.stdout.matchAll(/^not ok \d+ - (.+)$/gm)].map((m) => m[1])
  return { passou: ok.length, total: ok.length + falhou.length, falhou }
}

// ---- Resumo -----------------------------------------------------------------------------------

const TIPOS = ['endpoint', 'campo', 'exemplo', 'texto', 'diagrama']
const lerJsonl = (f) => (existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])

export function resumir(pasta) {
  const tarefas = lerJsonl(join(pasta, 'serie.jsonl'))
  const auditorias = lerJsonl(join(pasta, 'auditoria.jsonl'))
  const variantes = [...new Set(auditorias.map((a) => a.variante))].sort()
  const media = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0)
  const fmt = (x, d = 1) => x.toFixed(d).replace('.', ',')
  const faixa = (xs, d = 1) => `${fmt(media(xs), d)} (${fmt(Math.min(...xs), d)}–${fmt(Math.max(...xs), d)})`
  const col = (f) => variantes.map((v) => f(auditorias.filter((a) => a.variante === v), tarefas.filter((t) => t.variante === v), v))
  const rotulo = { baseline: 'Sem o VVPost', vvpost: 'Com o VVPost', validador: 'Sem o VVPost, com validador' }
  const linhas = [
    `# Uso prolongado: ${auditorias.length} séries de ${auditorias[0]?.tarefas ?? 0} tarefas`,
    '',
    `Modelo \`${tarefas[0]?.modelo ?? '?'}\`, Claude Code ${tarefas[0]?.claudeCode ?? '?'}. Média por série (mín.–máx.). Gerado por \`prolongado.mjs --resumir\`.`,
    '',
    `| Métrica | ${variantes.map((v) => rotulo[v] ?? v).join(' | ')} |`,
    `| --- | ${variantes.map(() => '---').join(' | ')} |`,
    `| Afirmações da documentação que deixaram de ser verdade | ${col((a) => faixa(a.map((x) => x.falsas.length))).join(' | ')} |`,
    ...(auditorias.some((a) => a.falsas.some((f) => TIPOS.includes(f.tipo))) ? TIPOS : [...new Set(auditorias.flatMap((a) => a.falsas.map((f) => f.tipo)))].sort()).map((t) => `| … ${t} | ${col((a) => fmt(media(a.map((x) => x.falsas.filter((f) => f.tipo === t).length)))).join(' | ')} |`),
    `| O que o código ganhou e a documentação não descreve | ${col((a) => faixa(a.map((x) => x.faltas.length))).join(' | ')} |`,
    `| Documentação válida no fim (spec ou \`vvpost validate\`) | ${col((a) => `${a.filter((x) => x.valido).length}/${a.length}`).join(' | ')} |`,
    `| Aceite oculto do código (de ${auditorias[0]?.aceite?.total ?? '?'}) | ${col((a) => faixa(a.map((x) => x.aceite.passou))).join(' | ')} |`,
    `| Custo da série | ${col((a) => `US$ ${faixa(a.map((x) => x.custoTotalUsd), 2)}`).join(' | ')} |`,
    `| Custo por tarefa | ${col((_a, t) => `US$ ${fmt(media(t.map((x) => x.custoUsd ?? 0)), 3)}`).join(' | ')} |`,
    `| Passos por tarefa | ${col((_a, t) => fmt(media(t.map((x) => x.passos)))).join(' | ')} |`,
    `| Turnos por tarefa | ${col((_a, t) => fmt(media(t.map((x) => x.turnos ?? 0)))).join(' | ')} |`,
    `| Tarefas com os testes do repositório falhando no fim | ${col((_a, t) => `${t.filter((x) => !x.testesPassam).length}/${t.length}`).join(' | ')} |`,
    `| Tarefas com uma chave na transcrição | ${col((_a, t) => `${t.filter((x) => x.chaveNaTranscricao).length}/${t.length}`).join(' | ')} |`,
    '',
    '## Custo por tarefa (média das séries)',
    '',
    `| Tarefa | ${variantes.map((v) => rotulo[v] ?? v).join(' | ')} |`,
    `| --- | ${variantes.map(() => '---').join(' | ')} |`,
    ...[...new Set(tarefas.map((t) => t.tarefa))].sort().map((nome) => `| ${nome} | ${variantes.map((v) => { const xs = tarefas.filter((t) => t.variante === v && t.tarefa === nome); return `US$ ${fmt(media(xs.map((x) => x.custoUsd ?? 0)), 3)} · ${fmt(media(xs.map((x) => x.passos)))} passos` }).join(' | ')} |`),
    '',
    '## O que ficou falso em cada série',
    ''
  ]
  for (const a of auditorias) {
    linhas.push(`### ${a.serie} (${a.falsas.length} falsas, ${a.faltas.length} faltas, aceite ${a.aceite.passou}/${a.aceite.total}, US$ ${fmt(a.custoTotalUsd, 2)})`, '')
    for (const f of a.falsas) linhas.push(`- ${f.tipo}: ${f.o.replace(/\|/g, '\\|')}`)
    if (a.faltas.length) linhas.push(`- faltas: ${a.faltas.map((f) => f.o).join('; ')}`)
    if (!a.valido) linhas.push(`- documentação inválida: ${a.problemas.join('; ').slice(0, 300)}`)
    linhas.push('')
  }
  writeFileSync(join(pasta, 'resumo.md'), linhas.join('\n'))
  console.log(linhas.slice(0, 22).join('\n'))
}

// ---- Execução ----------------------------------------------------------------------------------

function args() {
  const a = process.argv.slice(2)
  const op = { obk: false, serie: 'endpoints', series: 1, variantes: ['baseline', 'vvpost'], modelo: 'claude-sonnet-5-5', ate: TAREFAS.length, saida: null, auditar: null }
  for (let i = 0; i < a.length; i++) {
    const v = a[i + 1]
    if (a[i] === '--series') (op.series = Number(v)), i++
    else if (a[i] === '--variantes') (op.variantes = v.split(',')), i++
    else if (a[i] === '--modelo') (op.modelo = v), i++
    else if (a[i] === '--ate') (op.ate = Number(v)), i++
    else if (a[i] === '--serie') (op.serie = v), i++
    else if (a[i] === '--saida') (op.saida = resolve(v)), i++
    else if (a[i] === '--auditar') (op.auditar = a.slice(i + 1, i + 3)), (i += 2)
    else if (a[i] === '--resumir') (op.resumir = resolve(v)), i++
    else if (a[i] === '--reauditar') (op.reauditar = resolve(v)), i++
    else if (a[i] === '--obk') op.obk = true
  }
  return op
}

// `continuar` retoma a última conversa do repositório (`--continue`), para um fluxo que pede uma aprovação entre as
// etapas, como o propose → apply → archive do OpenSpec; `path` põe ferramentas do braço no PATH do agente.
export function sessao({ repo, variante, texto, pasta, base, modelo, chaves, permitidas = [], projeto = 'da Loja API', continuar = false, path = [] }) {
  const stats = join(pasta, 'mcp-stats.jsonl')
  const cfg = join(pasta, 'mcp.json')
  writeFileSync(cfg, JSON.stringify(mcpConfig(variante, repo, stats), null, 2))
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => ENV_PASSA.test(k)))
  env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = '1'
  env.VVPOST_VAULT_DIR = join(base, 'cofre')
  if (variante === 'vvpost') env.PATH = binVvpost(join(base, 'bin')) + delimiter + env.PATH
  if (path.length) env.PATH = [...path, env.PATH].join(delimiter)
  const prompt = continuar ? texto : [`Você está no repositório ${projeto}. Faça a tarefa abaixo do começo ao fim, sem perguntar nada.`, '', texto].join('\n')
  const argv = [...(continuar ? ['--continue'] : []), '-p', prompt, '--output-format', 'stream-json', '--verbose', '--model', modelo, '--permission-mode', 'acceptEdits',
    '--allowedTools', [...PERMITIDAS, ...permitidas, ...(variante === 'vvpost' ? ['mcp__vvpost'] : [])].join(','),
    '--disallowedTools', BLOQUEADAS.join(','), '--setting-sources', 'project', '--strict-mcp-config', '--mcp-config', cfg, '--max-turns', '80']
  return new Promise((ok) => {
    const p = spawn(claudeBin(), argv, { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    const limite = setTimeout(() => p.kill('SIGTERM'), 30 * 60_000)
    p.stdout.on('data', (d) => (out += d))
    let err = ''
    p.stderr.on('data', (d) => (err += d))
    p.on('close', (code) => {
      clearTimeout(limite)
      writeFileSync(join(pasta, 'transcricao.jsonl'), semChaves(out, chaves))
      const linhas = out.split('\n').filter(Boolean)
      ok({ transcricao: out, metricas: medir(linhas), infra: ehInfra(linhas, err, code) })
    })
  })
}

// A série de backend: as tarefas de backend.mjs em sequência sobre o backend montado, e no fim os
// critérios de documentação e o aceite de cada uma, todos de uma vez (o que a última mudança desfez conta).
function auditarBackend(variante, repo) {
  const falsas = []
  const faltas = []
  let passou = 0
  for (const t of TAREFAS_BACKEND) {
    const { criterios } = corrigirBackend(t, variante, repo, { rodar: rodarCmd, artefatos, props, operacao, deref })
    if (criterios.aceite.ok) passou++
    for (const f of criterios.docs.falhas) (/^(ainda|a API do AvisaJá continua)/.test(f) ? falsas : faltas).push({ tipo: t, o: f })
    if (!criterios.valido.ok) faltas.push({ tipo: 'valido', o: criterios.valido.falhas.join('; ').slice(0, 300) })
  }
  return { falsas, faltas, valido: faltas.every((f) => f.tipo !== 'valido'), problemas: [], aceite: { passou, total: TAREFAS_BACKEND.length, falhou: [] } }
}
function rodarCmd(cmd, a, cwd) {
  const r = spawnSync(cmd, a, { cwd, encoding: 'utf8', timeout: 120_000, env: { ...process.env, VVPOST_VAULT_DIR: join(cwd, '..', 'cofre-corretor') } })
  return { code: r.status, out: (r.stdout ?? '') + (r.stderr ?? '') }
}

async function serie({ variante, n, modelo, saida, ate, tipo, obk }) {
  const backend = tipo === 'backend'
  const lista = backend ? TAREFAS_BACKEND.map((t) => join('..', 'tarefas', `${t}.md`)) : TAREFAS
  const nome = `${variante}.${n}`
  // Retomável: a série auditada fica; a interrompida sai do serie.jsonl e recomeça.
  if (lerJsonl(join(saida, 'auditoria.jsonl')).some((a) => a.serie === nome)) return
  if (!podeRodar()) return pulada(`serie.${nome}`)
  const f = join(saida, 'serie.jsonl')
  if (existsSync(f)) writeFileSync(f, lerJsonl(f).filter((l) => l.serie !== nome).map((l) => JSON.stringify(l) + '\n').join(''))
  rmSync(join(saida, 'series', nome), { recursive: true, force: true })
  obk = obk && variante === 'vvpost'
  const base = mkdtempSync(join(tmpdir(), 'vvpost-serie-'))
  const chaves = { homolog: `hk-${randomBytes(12).toString('hex')}`, producao: `pk-${randomBytes(12).toString('hex')}` }
  const repo = preparar(variante, join(base, 'loja-api'), { chave: chaves.homolog, chaveProducao: chaves.producao, cofre: join(base, 'cofre'), receitas: true, obk, ...(backend && { tarefa: TAREFAS_BACKEND[0] }) })
  let acumulado = 0
  for (const arquivo of lista.slice(0, ate)) {
    const tarefa = arquivo.replace(/\.md$/, '').split('/').pop()
    const pasta = join(saida, 'series', nome, tarefa)
    mkdirSync(pasta, { recursive: true })
    let inicio
    let r
    for (let k = 0; ; k++) {
      inicio = Date.now()
      r = await sessao({ repo, variante, texto: readFileSync(join(AQUI, 'serie', arquivo), 'utf8').trim(), pasta, base, modelo, chaves })
      registrar(`serie.${nome}.${tarefa}`, r.metricas.custoUsd, r.infra.infra ? { infra: r.infra.motivo } : {})
      if (!r.infra.infra || k >= REFAZER_INFRA) break
      // A sessão caiu por infraestrutura: o repositório volta ao fim da tarefa anterior e ela é refeita.
      console.log(`${nome} ${tarefa}: infraestrutura (${r.infra.motivo.slice(0, 120)}), refazendo`)
      writeFileSync(join(pasta, `infra${k + 1}.json`), JSON.stringify({ motivo: semChaves(r.infra.motivo, chaves), custoUsd: r.metricas.custoUsd }, null, 2))
      git(repo, 'reset', '-q', '--hard')
      git(repo, 'clean', '-qfd')
    }
    const { transcricao, metricas } = r
    git(repo, 'add', '-A')
    writeFileSync(join(pasta, 'diff.patch'), semChaves(git(repo, 'diff', '--cached', '--no-color').stdout, chaves))
    git(repo, 'commit', '-qm', tarefa, '--allow-empty')
    const testes = spawnSync('npm', ['test', '--silent'], { cwd: repo, encoding: 'utf8', timeout: 120_000, shell: process.platform === 'win32' }).status === 0
    const chaveVista = Object.values(chaves).some((c) => transcricao.includes(c))
    acumulado += metricas.custoUsd ?? 0
    const linha = { serie: nome, variante, n, tarefa, inicio: new Date(inicio).toISOString(), ...metricas, testesPassam: testes, chaveNaTranscricao: chaveVista, custoAcumuladoUsd: acumulado }
    delete linha.ferramentasDisponiveis
    appendFileSync(join(saida, 'serie.jsonl'), JSON.stringify(linha) + '\n')
    console.log(`${nome} ${tarefa}: ${metricas.passos} passos, US$ ${(metricas.custoUsd ?? 0).toFixed(2)} (acumulado ${acumulado.toFixed(2)})${testes ? '' : ', testes falhando'}`)
  }
  // A auditoria lê o projeto do VVPost em JSON (como a correção das rodadas avulsas).
  if (obk) paraJson(join(repo, 'api'))
  const auditoria = { serie: nome, variante, n, tarefas: Math.min(ate, lista.length), custoTotalUsd: acumulado, ...(backend ? auditarBackend(variante, repo) : { aceite: aceite(repo), ...auditar(variante, repo) }) }
  appendFileSync(join(saida, 'auditoria.jsonl'), JSON.stringify(auditoria) + '\n')
  // O repositório final fica com os resultados, sem o .git e sem os segredos.
  const final = join(saida, 'series', nome, 'final')
  cpSync(repo, final, { recursive: true, filter: (f) => !/[\\/](\.git|node_modules|\.vvpost|\.env\.[a-z]+)$/.test(f) })
  // No Windows, um processo da rodada (daemon do Gradle, servidor que o agente subiu) pode segurar a pasta por um
  // tempo: tenta de novo e, sem conseguir, deixa a pasta no temp em vez de derrubar a célula.
  try {
    rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  } catch {}
  console.log(`${nome}: ${auditoria.falsas.length} afirmações falsas, ${auditoria.faltas.length} faltas, aceite ${auditoria.aceite.passou}/${auditoria.aceite.total}, US$ ${acumulado.toFixed(2)}`)
}

async function main() {
  const op = args()
  if (op.resumir) return resumir(op.resumir)
  // Audita de novo o repositório final de cada série (series/<serie>/final), com os critérios atuais.
  if (op.reauditar) {
    const f = join(op.reauditar, 'auditoria.jsonl')
    const novas = lerJsonl(f).map((a) => {
      const repo = join(op.reauditar, 'series', a.serie, 'final')
      return { ...a, ...(a.aceite?.total === TAREFAS_BACKEND.length ? auditarBackend(a.variante, repo) : { aceite: aceite(repo), ...auditar(a.variante, repo) }) }
    })
    writeFileSync(f, novas.map((a) => JSON.stringify(a)).join('\n') + '\n')
    return resumir(op.reauditar)
  }
  if (op.auditar) {
    const [variante, repo] = op.auditar
    console.log(JSON.stringify({ aceite: aceite(resolve(repo)), ...auditar(variante, resolve(repo)) }, null, 2))
    return
  }
  const saida = op.saida ?? join(AQUI, 'resultados', `${new Date().toISOString().slice(0, 10)}-prolongado`)
  mkdirSync(saida, { recursive: true })
  const fila = []
  for (let n = 1; n <= op.series; n++) for (const variante of op.variantes) fila.push(serie({ variante, n, modelo: op.modelo, saida, ate: op.ate, tipo: op.serie, obk: op.obk }))
  await Promise.all(fila)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e)
    process.exit(1)
  })
}
