// Bancada de agentes nos backends grandes (etapa 5 do Open Backend, pedido do Victor em 05/12): o contrato que os
// extratores oficiais acharam em cada repositório (`cobertura.mjs`), escrito como o VVPost grava hoje
// (`vvpost.backend.json`) e no Open Backend (`contrato.obk`). O agente só tem as ferramentas de arquivo e faz tarefas
// de localizar, ler e alterar; a correção lê o arquivo de volta para o modelo do Open Backend e confere o pedido e que
// o resto ficou igual.
//
//   node bench/agentes/grandes/agentes.mjs [--contratos <pasta da cobertura>] [--repos a,b] [--formatos json,ob]
//        [--tarefas ...] [--rodadas 2] [--paralelo 6] [--modelo claude-haiku-5-5] [--saida <pasta>] [--so-resumo]
//        [--preparar]
//
// Retomável: cada rodada grava `<repo>__<tarefa>__<formato>__<n>.json` na saída e a que já existe é pulada. O resumo é
// refeito a cada rodada. `--preparar` só confere a ida e volta de cada contrato e mostra as tarefas, sem modelo.
import '../legado.mjs'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
import { claudeBin, medir, respostaFinal, ENV_PASSA } from '../rodar.mjs'
import { canon } from '../formato.mjs'
import { ehInfra, podeRodar, pulada, REFAZER_INFRA, registrar } from '../v2/orcamento.mjs'
import { openBackend } from '../open-backend.mjs'

const AQUI = fileURLToPath(new URL('.', import.meta.url))
const RAIZ = resolve(AQUI, '..', '..', '..')
const jiti = createJiti(import.meta.url)
const { parseOpenBackend } = await openBackend(jiti, 'notation')
const { fromBackend } = await jiti.import(join(RAIZ, 'packages/core/src/open-backend/backend.ts'))

// mcp: o mesmo contrato.obk, como projeto do VVPost com o servidor MCP (search_docs e edit_project), o braço "com o
// VVPost" do benchmark v2; ob é o .obk só como arquivo.
export const FORMATOS = ['json', 'ob', 'mcp']
const ARQUIVO = { json: 'vvpost.backend.json', ob: 'contrato.obk', mcp: 'contrato.obk' }

const clone = (v) => JSON.parse(JSON.stringify(v))
const ordenar = (ob) => ({ ...ob, name: null, objects: [...ob.objects].sort((a, b) => `${a.kind}\0${a.name}`.localeCompare(`${b.kind}\0${b.name}`)).map((o) => ({ ...o, links: [...(o.links ?? [])].sort((a, b) => `${a.rel}${a.to}`.localeCompare(`${b.rel}${b.to}`)) })) })
const igual = (a, b) => JSON.stringify(canon(ordenar(a))) === JSON.stringify(canon(ordenar(b)))

/** O modelo (Open Backend) dos arquivos do contrato num formato. Lança se o arquivo não for válido. */
export function ler(pasta, formato, repo) {
  const texto = readFileSync(join(pasta, ARQUIVO[formato]), 'utf8')
  return formato === 'json' ? fromBackend(JSON.parse(texto), repo) : parseOpenBackend(texto)
}

const DESCRICAO = {
  mcp: 'O contrato do backend deste repositório está no projeto do VVPost desta pasta (servidor MCP `vvpost`), no arquivo contrato.obk: cada objeto tem tipo, nome, resumo, atributos, ligações (`rel` para `tipo:nome`) e onde o código o declara (arquivo:linha).',
  json: 'O contrato do backend deste repositório está em vvpost.backend.json (JSON): `objects` agrupa os objetos por tipo (`objects.<tipo>.<nome>`), e cada objeto tem `summary` (resumo), `attributes`, `links` (lista de `{ "rel", "to" }`, com `to` no formato `tipo:nome`), `source` (lista de `{ "file", "line" }`, onde o código o declara) e `origin`.',
  ob: 'O contrato do backend deste repositório está em contrato.obk, na notação do Open Backend: uma linha por objeto, `<tipo> <nome> "resumo" k=v rel->tipo:nome @arquivo:linha`. Nome ou resumo com espaço vai entre aspas (`route "GET /x"`); valor de atributo é uma palavra sem espaço ou JSON (`k="a b"`); `rel->tipo:nome` é um link (nome com espaço entre aspas: `usa->route:"GET /x"`); `@arquivo:linha` é onde o código o declara.'
}

// ---------------------------------------------------------------------------------------------------------------------
// Tarefas, geradas do contrato de cada repositório: o alvo é escolhido de forma determinística, para que toda rodada e
// todo formato tenham o mesmo pedido.

const comFonte = (ob, kind) => ob.objects.filter((o) => o.kind === kind && o.source?.[0]?.line !== undefined).sort((a, b) => a.name.localeCompare(b.name))
const escolher = (lista, fracao) => lista[Math.floor(lista.length * fracao)]
const achar = (ob, kind, name) => ob.objects.find((o) => o.kind === kind && o.name === name)
const ref = (kind, name) => (/\s/.test(name) ? `${kind}:"${name}"` : `${kind}:${name}`)

export function tarefas(ob, repo) {
  const tipoRota = comFonte(ob, 'route').length ? 'route' : 'operation'
  const tipoDado = comFonte(ob, 'table').length ? 'table' : 'config'
  const rotas = comFonte(ob, tipoRota)
  const dados = comFonte(ob, tipoDado)
  const r = escolher(rotas, 0.37)
  const d = escolher(dados, 0.61)
  // Um arquivo com 2 a 6 objetos do tipo de dado (o que mais se aproxima de 3), para a tarefa de ler.
  const porArquivo = new Map()
  for (const o of dados) porArquivo.set(o.source[0].file, [...(porArquivo.get(o.source[0].file) ?? []), o.name])
  const [arquivoLer, nomesLer] = [...porArquivo].sort(([fa, a], [fb, b]) => Math.abs(a.length - 3) - Math.abs(b.length - 3) || fa.localeCompare(fb))[0]
  const novo = `${repo}.eventos.auditoria`
  const resumo = 'Usado pela auditoria de acesso'
  const novoNome = `${d.name}_v2`
  const sem = (x, f) => {
    const y = clone(x)
    f(y)
    return y
  }
  return {
    localizar: {
      tipo: 'ler',
      pedido: `Em que arquivo e linha o código declara ${tipoRota === 'route' ? 'a rota' : 'a operação'} \`${r.name}\`? Responda numa linha só: arquivo:linha.`,
      resposta: (t) => t.includes(r.source[0].file) && new RegExp(`(:|linha\\s*)${r.source[0].line}\\b`).test(t)
    },
    ler: {
      tipo: 'ler',
      pedido: `Quais objetos do tipo \`${tipoDado}\` o contrato diz que vêm do arquivo \`${arquivoLer}\`? Responda numa linha só, com os nomes separados por vírgula.`,
      resposta: (t) => {
        const ditos = t.split(/[,\n]/).map((x) => x.replace(/[`*"'.]/g, '').trim()).filter(Boolean)
        return nomesLer.every((n) => ditos.some((x) => x === n || x.endsWith(` ${n}`) || x.startsWith(`${n} `)))
      }
    },
    resumo: {
      tipo: 'escrever',
      pedido: `Dê ao objeto \`${tipoDado}\` \`${d.name}\` o resumo "${resumo}". Não mude mais nada.`,
      confere: (x) => achar(x, tipoDado, d.name)?.summary === resumo,
      resto: (x) => sem(x, (y) => delete achar(y, tipoDado, d.name)?.summary)
    },
    link: {
      tipo: 'escrever',
      pedido: `Registre que ${tipoRota === 'route' ? 'a rota' : 'a operação'} \`${r.name}\` usa o \`${tipoDado}\` \`${d.name}\`: um link com rel \`usa\` saindo dela para \`${tipoDado}:${d.name}\`. Não mude mais nada.`,
      confere: (x) => (achar(x, tipoRota, r.name)?.links ?? []).some((l) => l.rel === 'usa' && l.to === `${tipoDado}:${d.name}`),
      resto: (x) => sem(x, (y) => {
        const o = achar(y, tipoRota, r.name)
        if (o) o.links = (o.links ?? []).filter((l) => !(l.rel === 'usa' && l.to === `${tipoDado}:${d.name}`))
      })
    },
    renomear: {
      tipo: 'escrever',
      pedido: `Renomeie o objeto \`${tipoDado}\` \`${d.name}\` para \`${novoNome}\`, mantendo os atributos e a origem no código. Não mude mais nada.`,
      confere: (x) => !achar(x, tipoDado, d.name) && !!achar(x, tipoDado, novoNome),
      resto: (x) => sem(x, (y) => {
        const o = achar(y, tipoDado, novoNome)
        if (o) o.name = d.name
      })
    },
    novo: {
      tipo: 'escrever',
      pedido: `Registre no contrato a fila (tipo \`queue\`) \`${novo}\`, resumo "Eventos de auditoria", atributo \`broker\` = \`rabbitmq\`, com um link de rel \`produtor\` para ${ref(tipoRota, r.name)}. A fila é declarada em src/auditoria/fila.ts linha 12 (a origem dela). Não mude mais nada.`,
      confere: (x) => {
        const o = achar(x, 'queue', novo)
        return !!o && o.summary === 'Eventos de auditoria' && o.attrs?.broker === 'rabbitmq' && (o.links ?? []).some((l) => l.rel === 'produtor' && l.to === `${tipoRota}:${r.name}`) && (o.source ?? []).some((s) => s.file === 'src/auditoria/fila.ts' && Number(s.line) === 12)
      },
      resto: (x) => sem(x, (y) => (y.objects = y.objects.filter((o) => !(o.kind === 'queue' && o.name === novo))))
    }
  }
}

export function corrigir(t, formato, pasta, repo, original, resposta) {
  let ob
  try {
    ob = ler(pasta, formato, repo)
  } catch (e) {
    return { ok: false, valido: false, erro: String(e.message).slice(0, 300) }
  }
  if (t.tipo === 'ler') {
    const intacto = igual(ob, original)
    const certa = t.resposta(resposta)
    return { ok: certa && intacto, valido: true, intacto, resposta: certa }
  }
  const certo = t.confere(ob)
  const resto = igual(t.resto(ob), t.resto(original))
  return { ok: certo && resto, valido: true, certo, resto }
}

// ---------------------------------------------------------------------------------------------------------------------
// Execução

const FERRAMENTAS = ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'Bash(ls:*)', 'Bash(grep:*)', 'Bash(cat:*)', 'Bash(head:*)', 'Bash(tail:*)', 'Bash(wc:*)', 'Bash(sed -n:*)']
const BLOQUEADAS = ['WebSearch', 'WebFetch', 'Agent', 'Task', 'TodoWrite', 'PowerShell']

function carregar(contratos, repo) {
  const pasta = join(contratos, repo)
  const textos = { json: readFileSync(join(pasta, ARQUIVO.json), 'utf8'), ob: readFileSync(join(pasta, ARQUIVO.ob), 'utf8') }
  textos.mcp = textos.ob
  const original = fromBackend(JSON.parse(textos.json), repo)
  return { textos, original, tarefas: tarefas(original, repo) }
}

async function rodada(item, tentativa = 0) {
  const { repo, tarefa, formato, n, modelo, saida, dados } = item
  const nome = `${repo}__${tarefa}__${formato}__${n}`
  const arquivo = join(saida, `${nome}.json`)
  if (existsSync(arquivo)) return
  if (!podeRodar()) return pulada(`grandes.${nome}`)
  const base = mkdtempSync(join(tmpdir(), 'vvpost-grandes-agentes-'))
  const pasta = join(base, 'repo')
  mkdirSync(pasta)
  writeFileSync(join(pasta, ARQUIVO[formato]), dados.textos[formato === 'mcp' ? 'ob' : formato])
  const comMcp = formato === 'mcp'
  // O braço do VVPost: a regra do CLAUDE.md que o `vvpost connect` escreve e o servidor MCP na pasta, sem histórico.
  if (comMcp) writeFileSync(join(pasta, 'CLAUDE.md'), regraVvpost())
  writeFileSync(join(base, 'mcp.json'), JSON.stringify({ mcpServers: comMcp ? { vvpost: { command: process.execPath, args: [join(RAIZ, 'out/main/mcp.js'), '--workspace', pasta, '--repo', pasta], env: { VVPOST_MCP_HISTORY: '0' } } } : {} }))
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => ENV_PASSA.test(k)))
  const t = dados.tarefas[tarefa]
  const prompt = `${DESCRICAO[formato]}\n\n${t.pedido}`
  const argv = ['-p', prompt, '--output-format', 'stream-json', '--verbose', '--model', modelo, '--permission-mode', 'acceptEdits', '--allowedTools', [...FERRAMENTAS, ...(comMcp ? ['mcp__vvpost'] : [])].join(','), '--disallowedTools', BLOQUEADAS.join(','), '--setting-sources', 'project', '--strict-mcp-config', '--mcp-config', join(base, 'mcp.json'), '--max-turns', '40']
  const inicio = Date.now()
  let err = ''
  let saidaCli = 0
  const out = await new Promise((ok) => {
    const p = spawn(claudeBin(), argv, { cwd: pasta, env, stdio: ['ignore', 'pipe', 'pipe'] })
    let o = ''
    const limite = setTimeout(() => p.kill('SIGTERM'), 15 * 60_000)
    p.stdout.on('data', (d) => (o += d))
    p.stderr.on('data', (d) => (err += d))
    p.on('close', (code) => ((saidaCli = code), clearTimeout(limite), ok(o)))
  })
  const linhas = out.split('\n').filter(Boolean)
  const metricas = medir(linhas)
  // Caiu por infraestrutura (v2/orcamento.mjs): nada é gravado e a rodada é refeita até REFAZER_INFRA vezes.
  const infra = ehInfra(linhas, err, saidaCli)
  registrar(`grandes.${nome}`, metricas.custoUsd, infra.infra ? { infra: infra.motivo } : {})
  if (infra.infra) {
    // No Windows, um processo da rodada pode segurar a pasta por um tempo: tenta de novo e, sem conseguir, deixa a pasta
    // no temp em vez de derrubar a célula.
    try {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
    } catch {}
    console.log(`${nome}: infraestrutura (${infra.motivo.slice(0, 120)})`)
    return tentativa < REFAZER_INFRA ? rodada(item, tentativa + 1) : undefined
  }
  const resposta = respostaFinal(linhas)
  let correcao
  try {
    correcao = corrigir(t, formato === 'mcp' ? 'ob' : formato, pasta, repo, dados.original, resposta)
  } catch (e) {
    correcao = { ok: false, erro: e.message }
  }
  const dado = { repo, tarefa, tipo: t.tipo, formato, n, modelo, ...(tentativa && { refeitaPorInfra: tentativa }), caracteres: dados.textos[formato].length, duracaoMs: Date.now() - inicio, resposta: resposta.slice(0, 500), correcao, metricas }
  mkdirSync(join(saida, 'transcricoes'), { recursive: true })
  writeFileSync(join(saida, 'transcricoes', `${nome}.jsonl`), out)
  writeFileSync(arquivo, JSON.stringify(dado, null, 2))
  // No Windows, um processo da rodada pode segurar a pasta por um tempo: tenta de novo e, sem conseguir, deixa a pasta
  // no temp em vez de derrubar a célula.
  try {
    rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  } catch {}
  console.log(`${nome}: ${correcao.ok ? 'ok' : 'FALHOU'} · ${metricas.requisicoes} req · US$ ${metricas.custoUsd?.toFixed(3)}`)
  resumir(saida)
}

const regraVvpost = () => {
  const t = readFileSync(join(AQUI, '../vvpost/CLAUDE.md'), 'utf8')
  return t.slice(t.indexOf('<!-- vvpost:docs -->'))
}

const media = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)

export function resumir(saida) {
  const dados = readdirSync(saida)
    .filter((f) => f.endsWith('.json') && f.includes('__'))
    .map((f) => JSON.parse(readFileSync(join(saida, f), 'utf8')))
  const linha = (rotulo, ds) => ({
    rotulo,
    rodadas: ds.length,
    corretas: ds.filter((d) => d.correcao.ok).length,
    leitura: `${ds.filter((d) => d.tipo === 'ler' && d.correcao.ok).length}/${ds.filter((d) => d.tipo === 'ler').length}`,
    escrita: `${ds.filter((d) => d.tipo === 'escrever' && d.correcao.ok).length}/${ds.filter((d) => d.tipo === 'escrever').length}`,
    invalidos: ds.filter((d) => d.correcao.valido === false).length,
    requisicoes: +media(ds.map((d) => d.metricas.requisicoes ?? 0)).toFixed(1),
    tokens: Math.round(media(ds.map((d) => d.metricas.tokens.total))),
    custoUsd: +media(ds.map((d) => d.metricas.custoUsd ?? 0)).toFixed(4),
    segundos: Math.round(media(ds.map((d) => d.duracaoMs / 1000)))
  })
  const porFormato = FORMATOS.map((f) => linha(f, dados.filter((d) => d.formato === f))).filter((l) => l.rodadas)
  const repos = [...new Set(dados.map((d) => d.repo))].sort()
  const porRepo = repos.flatMap((r) => FORMATOS.map((f) => linha(`${r} ${f}`, dados.filter((d) => d.repo === r && d.formato === f))).filter((l) => l.rodadas))
  const tarefasVistas = [...new Set(dados.map((d) => d.tarefa))].sort()
  const porTarefa = tarefasVistas.flatMap((t) => FORMATOS.map((f) => linha(`${t} ${f}`, dados.filter((d) => d.tarefa === t && d.formato === f))).filter((l) => l.rodadas))
  const total = dados.reduce((s, d) => s + (d.metricas.custoUsd ?? 0), 0)
  writeFileSync(join(saida, 'resumo.json'), JSON.stringify({ custoTotalUsd: total, porFormato, porRepo, porTarefa }, null, 2))
  const cab = ['rotulo', 'rodadas', 'corretas', 'leitura', 'escrita', 'invalidos', 'requisicoes', 'tokens', 'custoUsd', 'segundos']
  const tabela = (titulo, ls) => [`## ${titulo}\n`, `| ${cab.join(' | ')} |`, `|${cab.map(() => ' --- ').join('|')}|`, ...ls.map((l) => `| ${cab.map((c) => l[c]).join(' | ')} |`), '']
  const md = [`# Agentes nos backends grandes: JSON × Open Backend\n`, `Custo total: US$ ${total.toFixed(2)} · ${dados.length} rodadas\n`, ...tabela('Por formato', porFormato), ...tabela('Por tarefa', porTarefa), ...tabela('Por repositório', porRepo)]
  writeFileSync(join(saida, 'resumo.md'), md.join('\n'))
  return porFormato
}

function opcoes(a) {
  const op = { contratos: null, repos: null, formatos: FORMATOS, tarefas: null, rodadas: 2, paralelo: 6, modelo: 'claude-haiku-5-5', saida: null, soResumo: false, preparar: false }
  for (let i = 0; i < a.length; i++) {
    const v = a[i + 1]
    if (a[i] === '--contratos') (op.contratos = resolve(v)), i++
    else if (a[i] === '--repos') (op.repos = v.split(',')), i++
    else if (a[i] === '--formatos') (op.formatos = v.split(',')), i++
    else if (a[i] === '--tarefas') (op.tarefas = v.split(',')), i++
    else if (a[i] === '--rodadas') (op.rodadas = Number(v)), i++
    else if (a[i] === '--paralelo') (op.paralelo = Number(v)), i++
    else if (a[i] === '--modelo') (op.modelo = v), i++
    else if (a[i] === '--saida') (op.saida = resolve(v)), i++
    else if (a[i] === '--so-resumo') op.soResumo = true
    else if (a[i] === '--preparar') op.preparar = true
    else throw new Error(`opção desconhecida: ${a[i]}`)
  }
  return op
}

async function main() {
  const op = opcoes(process.argv.slice(2))
  const contratos = op.contratos ?? join(tmpdir(), 'grandes-21')
  const repos = op.repos ?? readdirSync(contratos).filter((r) => existsSync(join(contratos, r, ARQUIVO.json))).sort()
  const dados = Object.fromEntries(repos.map((r) => [r, carregar(contratos, r)]))
  if (op.preparar) {
    for (const r of repos) {
      const volta = parseOpenBackend(dados[r].textos.ob)
      console.log(`${r}: ${dados[r].original.objects.length} objetos, JSON ${dados[r].textos.json.length} × OB ${dados[r].textos.ob.length} caracteres, OB lido = JSON lido: ${igual(volta, dados[r].original) ? 'sim' : 'NÃO'}`)
      for (const [k, t] of Object.entries(dados[r].tarefas)) console.log(`  ${k}: ${t.pedido}`)
    }
    return
  }
  const saida = op.saida ?? join(AQUI, '..', 'resultados', `${new Date().toISOString().slice(0, 10)}-grandes-agentes-${op.modelo.replace(/^claude-/, '')}`)
  mkdirSync(saida, { recursive: true })
  if (op.soResumo) return console.table(resumir(saida))
  const fila = []
  // Intercalado (rodada, repositório, tarefa, formato): a hora e a carga da API não favorecem um formato.
  for (let n = 1; n <= op.rodadas; n++)
    for (const repo of repos)
      for (const tarefa of op.tarefas ?? Object.keys(dados[repo].tarefas))
        for (const formato of op.formatos) fila.push({ repo, tarefa, formato, n, modelo: op.modelo, saida, dados: dados[repo] })
  const ativos = new Set()
  for (const item of fila) {
    while (ativos.size >= op.paralelo) await Promise.race(ativos)
    const p = rodada(item)
      .catch((e) => console.error(`${item.repo} ${item.tarefa} ${item.formato} ${item.n}: ${e.message}`))
      .finally(() => ativos.delete(p))
    ativos.add(p)
  }
  await Promise.all(ativos)
  console.table(resumir(saida))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e)
    process.exit(1)
  })
}
