// Bancada de formatos do contrato (Open Backend, pedido do Victor em 05/12): o mesmo modelo de backend escrito em JSON,
// YAML, TOON e na notação do Open Backend (`ob`), num arquivo só (`um`) ou num arquivo por serviço (`varios`). O agente
// só tem as ferramentas de arquivo (sem MCP, sem script) e faz tarefas de localizar, ler e alterar o contrato. A
// correção lê os arquivos de volta para o modelo canônico: acerto é o modelo certo, sem estragar o resto.
//
//   node bench/agentes/formato.mjs [--formatos json,yaml,toon,ob] [--layouts um,varios] [--tarefas ...]
//        [--rodadas 2] [--paralelo 4] [--copias 6] [--modelo claude-haiku-5-5] [--saida <pasta>] [--so-resumo]
//        [--preparar <pasta>]
//
// Retomável: cada rodada grava `<tarefa>__<formato>-<layout>__<n>.json` na saída e a que já existe é pulada, então é só
// rodar o mesmo comando de novo depois de uma queda. O resumo (resumo.json e resumo.md) é refeito a cada rodada.
// `--copias` repete os três backends do bench (loja, entregaja, transnorte) N vezes, para medir o efeito do tamanho.
// `--preparar <pasta>` só grava os contratos de cada formato e layout, sem modelo (para conferir e medir caracteres).
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, rmSync, mkdtempSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { parse as yamlParse, stringify as yamlStringify } from 'yaml'
import { encode as toonEncode, decode as toonDecode } from '@toon-format/toon'
import { createJiti } from 'jiti'
import { claudeBin, medir, respostaFinal, ENV_PASSA } from './rodar.mjs'
import { podeRodar, pulada, registrar } from './v2/orcamento.mjs'
import { openBackend } from './open-backend.mjs'

const AQUI = fileURLToPath(new URL('.', import.meta.url))
const RAIZ = resolve(AQUI, '..', '..')
const jiti = createJiti(import.meta.url)
const { emitOpenBackend, parseOpenBackend } = await openBackend(jiti, 'notation')
const { fromOpenApi } = await openBackend(jiti, 'openapi')

export const FORMATOS = ['json', 'yaml', 'toon', 'ob']
export const LAYOUTS = ['um', 'varios']
const EXT = { json: 'json', yaml: 'yaml', toon: 'toon', ob: 'ob' }

// ---------------------------------------------------------------------------------------------------------------------
// O modelo: os três backends do bench, repetidos, com objetos de backend além dos endpoints.

const clone = (v) => JSON.parse(JSON.stringify(v))
const renomearRefs = (v, mapa) =>
  Array.isArray(v)
    ? v.map((x) => renomearRefs(x, mapa))
    : v && typeof v === 'object'
      ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === '$ref' && typeof x === 'string' && mapa[x] ? mapa[x] : renomearRefs(x, mapa)]))
      : v

export function corpus(copias = 6) {
  const specs = Object.fromEntries(['loja', 'entregaja', 'transnorte'].map((n) => [n, yamlParse(readFileSync(join(AQUI, 'baseline', 'openapi', `${n}.yaml`), 'utf8'))]))
  const ob = { name: 'backends', connectors: [], schemas: {}, environments: [{ id: 'homolog', variables: [] }], kinds: [], objects: [] }
  ob.kinds.push({ name: 'requirement', title: 'Requisito', attributes: { type: 'object', properties: { status: { type: 'string', enum: ['proposto', 'aceito', 'feito'] }, doc: { type: 'string' } } } })
  for (let k = 1; k <= copias; k++) {
    const kk = String(k).padStart(2, '0')
    for (const [base, spec] of Object.entries(specs)) {
      const id = `${base}${kk}`
      const parte = fromOpenApi(clone(spec), id)
      const mapa = Object.fromEntries(Object.keys(parte.schemas).map((s) => [`schema:${s}`, `schema:${id}.${s}`]))
      const c = renomearRefs(parte.connectors[0], mapa)
      c.attrs.base = `{{${base.toUpperCase()}${kk}_URL}}`
      ob.connectors.push(c)
      for (const [s, schema] of Object.entries(parte.schemas)) ob.schemas[`${id}.${s}`] = renomearRefs(schema, mapa)
      ob.environments[0].variables.push({ name: `${base.toUpperCase()}${kk}_URL`, secret: false }, { name: `${base.toUpperCase()}${kk}_API_KEY`, secret: true })
      // Cada cópia difere um pouco, para que a resposta de uma não sirva para a outra.
      const pedido = ob.schemas[`${id}.Pedido`]
      if (pedido?.properties) pedido.properties[`canal${kk}`] = { type: 'string', description: `Canal de venda da cópia ${kk}` }
      if (base === 'loja') {
        ob.objects.push(
          { kind: 'table', name: `${id}.pedidos`, summary: 'Pedidos', attrs: { colunas: ['id', 'status', 'cep', 'total_centavos', 'criado_em'] }, links: [], source: [{ file: `src/${id}/db/schema.sql`, line: 10 + k }] },
          { kind: 'queue', name: `${id}.pedidos.criados`, summary: 'Pedido criado', attrs: { payload: { $ref: `schema:${id}.Pedido` }, broker: 'rabbitmq' }, links: [{ rel: 'produtor', to: `endpoint:${id}.criarPedido` }], source: [{ file: `src/${id}/fila.js`, line: 3 }] },
          { kind: 'job', name: `${id}.expirar-pedidos`, summary: 'Expira pedidos não pagos', attrs: { cron: `*/${5 + k} * * * *` }, links: [{ rel: 'altera', to: `table:${id}.pedidos` }], source: [{ file: `src/${id}/jobs/expirar.js` }] },
          { kind: 'integration', name: `${id}.frete`, summary: 'Cotação de frete', attrs: { timeoutMs: 2000 + k * 100 }, links: [{ rel: 'chama', to: `connector:transnorte${kk}` }, { rel: 'chama', to: `connector:entregaja${kk}` }], source: [] },
          { kind: 'requirement', name: `${id}.REQ-1`, summary: 'Pedido pago não expira', attrs: { status: 'aceito', doc: `docs/specs/${id}-pedidos.md#expiracao` }, links: [{ rel: 'cobre', to: `job:${id}.expirar-pedidos` }], source: [] }
        )
      }
    }
  }
  return ob
}

// ---------------------------------------------------------------------------------------------------------------------
// Escrever e ler cada formato

const servicoDe = (nome) => nome.split('.')[0]
const texto = (formato, parte) =>
  formato === 'json' ? JSON.stringify(parte, null, 2) + '\n' : formato === 'yaml' ? yamlStringify(parte, { lineWidth: 0 }) : formato === 'toon' ? toonEncode(parte) + '\n' : emitOpenBackend(parte)

const parcial = (ob, base) => ({ name: ob.name, connectors: [], schemas: {}, environments: [], kinds: [], objects: [], ...base })

/** Os arquivos do contrato: `contrato/contrato.<ext>` ou `contrato/index.<ext>` mais um arquivo por serviço. */
export function escrever(ob, formato, layout) {
  const ext = EXT[formato]
  if (layout === 'um') return { [`contrato/contrato.${ext}`]: texto(formato, ob) }
  const arquivos = { [`contrato/index.${ext}`]: texto(formato, parcial(ob, { environments: ob.environments, kinds: ob.kinds })) }
  for (const c of ob.connectors) {
    const schemas = Object.fromEntries(Object.entries(ob.schemas).filter(([n]) => servicoDe(n) === c.id))
    const objects = ob.objects.filter((o) => servicoDe(o.name) === c.id)
    arquivos[`contrato/${c.id}.${ext}`] = texto(formato, parcial(ob, { connectors: [c], schemas, objects }))
  }
  return arquivos
}

function lerTexto(formato, t) {
  if (formato === 'json') return JSON.parse(t)
  if (formato === 'yaml') return yamlParse(t)
  if (formato === 'toon') return toonDecode(t)
  return parseOpenBackend(t)
}

/** Lê os arquivos do contrato de volta e junta num modelo. Lança se algum não for válido. */
export function ler(pasta, formato) {
  const ext = `.${EXT[formato]}`
  const todos = []
  const andar = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) andar(join(d, e.name))
      else if (e.name.endsWith(ext)) todos.push(join(d, e.name))
    }
  }
  andar(join(pasta, 'contrato'))
  const ob = { name: null, connectors: [], schemas: {}, environments: [], kinds: [], objects: [] }
  for (const f of todos.sort()) {
    let p
    try {
      p = lerTexto(formato, readFileSync(f, 'utf8'))
    } catch (e) {
      throw new Error(`${relative(pasta, f)}: ${e.message}`)
    }
    ob.name ??= p.name
    ob.connectors.push(...(p.connectors ?? []))
    Object.assign(ob.schemas, p.schemas ?? {})
    ob.environments.push(...(p.environments ?? []))
    ob.kinds.push(...(p.kinds ?? []))
    ob.objects.push(...(p.objects ?? []))
  }
  return ob
}

/** Forma canônica para comparar: chaves em ordem, `required` em ordem, campos vazios fora. */
export function canon(v, chave) {
  if (Array.isArray(v)) {
    const a = v.map((x) => canon(x))
    return chave === 'required' ? [...a].sort() : a
  }
  if (v && typeof v === 'object') {
    const o = {}
    for (const k of Object.keys(v).sort()) {
      const x = v[k]
      if (x === undefined || x === null) continue
      if (['attrs', 'links', 'source'].includes(k) && (Array.isArray(x) ? !x.length : !Object.keys(x).length)) continue
      o[k] = canon(x, k)
    }
    return o
  }
  return v
}
const igual = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b))
const ordenar = (ob) => ({ ...ob, connectors: [...ob.connectors].sort((a, b) => a.id.localeCompare(b.id)), objects: [...ob.objects].sort((a, b) => `${a.kind}:${a.name}`.localeCompare(`${b.kind}:${b.name}`)) })

// ---------------------------------------------------------------------------------------------------------------------
// Tarefas. `alvo` é a última cópia da loja. Cada uma diz o que fazer, o que tem que estar no modelo e o que pode mudar.

const MODELO_TXT =
  'O modelo: `connectors` (id, name, attrs, endpoints com id, method, path, name, attrs, links, params, query, headers, body e responses com status e type), `schemas` (nome → JSON Schema; citação com {"$ref": "schema:<nome>"}), `environments`, `kinds` e `objects` (kind, name, summary, attrs, links com rel e to `tipo:nome`, source com file e line, description).'
const NOTACAO_OB = [
  'Notação do Open Backend: uma linha por objeto, filhos com dois espaços.',
  '`connector <id> "nome" k=v` e, abaixo, `  MÉTODO /caminho <id> "resumo"` e, abaixo do endpoint, `    params|query|headers|body <tipo>` e `    <status> <tipo>`.',
  '`schema <Nome> <tipo>`; `env <id> VAR SEGREDO*`; `kind <nome> "título" <tipo>`; objeto: `<kind> <nome> "resumo" k=v rel->tipo:nome @arquivo:linha`.',
  'Tipos: `{a: string, b?: integer>=0}` (b opcional), `Nome` cita um schema, `T[]`, `"x"|"y"`, `string<date-time>`, `string(..20)` (tamanho), `T|null`, `"descrição"` depois do tipo e `json{...}` com o resto do JSON Schema.',
  'Valor de atributo: palavra sem espaço ou JSON (`k="a b"`, `k=[1,2]`, `k={"$ref":"schema:X"}`).'
].join(' ')

function descricaoFormato(formato, layout) {
  const onde = layout === 'um' ? `no arquivo contrato/contrato.${EXT[formato]}` : `em contrato/: index.${EXT[formato]} (ambientes e kinds) e um arquivo por conector (<id>.${EXT[formato]}, com o conector, os schemas e os objetos dele)`
  if (formato === 'ob') return `O contrato do backend está ${onde}, na notação do Open Backend. ${NOTACAO_OB}`
  const nome = { json: 'JSON', yaml: 'YAML', toon: 'TOON (Token-Oriented Object Notation: YAML sem aspas, listas uniformes como tabela `chave[N]{campos}:` com uma linha por item)' }[formato]
  return `O contrato do backend está ${onde}, em ${nome}. ${MODELO_TXT} Schemas e objetos de um conector têm o nome com o prefixo do id do conector (\`loja01.Pedido\`).`
}

const resp = (ob, conector, id) => ob.connectors.find((c) => c.id === conector)?.endpoints.find((e) => e.id === id)

export function tarefas(copias) {
  const kk = String(copias).padStart(2, '0')
  const loja = `loja${kk}`
  const sem = (ob, f) => {
    const x = clone(ob)
    f(x)
    return ordenar(x)
  }
  return {
    localizar: {
      tipo: 'ler',
      pedido: `No conector ${loja}, qual endpoint cancela um pedido e quais status de erro (4xx) ele devolve? Responda numa linha: o id do endpoint e os status.`,
      resposta: (r) => /cancelarPedido/.test(r) && /404/.test(r) && /409/.test(r) && !/\b(400|422|503)\b/.test(r)
    },
    ler: {
      tipo: 'ler',
      pedido: `No conector ${loja}, quais campos são obrigatórios no corpo do endpoint que cria pedidos? E qual o padrão (regex) do CEP? Responda em uma linha.`,
      resposta: (r) => /itens/.test(r) && /\bcep\b/.test(r) && /\\d\{5\}-\?\\d\{3\}|\\\\d\{5\}/.test(r)
    },
    campo: {
      tipo: 'escrever',
      pedido: `Adicione ao schema ${loja}.Pedido o campo opcional \`cupom\`: texto de até 20 caracteres, descrição "Cupom de desconto aplicado". Não mude mais nada.`,
      confere: (ob) => {
        const c = ob.schemas[`${loja}.Pedido`]?.properties?.cupom
        return !!c && c.type === 'string' && c.maxLength === 20 && !(ob.schemas[`${loja}.Pedido`].required ?? []).includes('cupom')
      },
      resto: (ob) => sem(ob, (x) => delete x.schemas[`${loja}.Pedido`]?.properties?.cupom)
    },
    endpoint: {
      tipo: 'escrever',
      pedido: `Adicione ao conector ${loja} o endpoint GET /pedidos/{id}/rastreio, id \`obterRastreio\`, resumo "Rastreio do pedido": devolve 200 com um objeto {codigo: texto obrigatório, eventos: lista de textos obrigatória} e 404 com o schema de erro do conector. O parâmetro id tem o mesmo padrão do obterPedido. Não mude mais nada.`,
      confere: (ob) => {
        const e = resp(ob, loja, 'obterRastreio')
        if (!e || e.method !== 'GET' || e.path !== '/pedidos/{id}/rastreio') return false
        const r200 = e.responses?.find((r) => String(r.status) === '200')?.type
        const r404 = e.responses?.find((r) => String(r.status) === '404')?.type
        const pid = e.params?.properties?.id
        return !!r200 && r200.properties?.eventos?.type === 'array' && r200.properties?.codigo?.type === 'string' && [...(r200.required ?? [])].sort().join() === 'codigo,eventos' && r404?.$ref === `schema:${loja}.Erro` && pid?.pattern === '^ped-\\d+$'
      },
      resto: (ob) => sem(ob, (x) => {
        const c = x.connectors.find((c) => c.id === loja)
        if (c) c.endpoints = c.endpoints.filter((e) => e.id !== 'obterRastreio')
      })
    },
    renomear: {
      tipo: 'escrever',
      pedido: `No schema ${loja}.NovoPedido, renomeie o campo \`cep\` para \`cepEntrega\` (continua obrigatório, com a mesma descrição e o mesmo padrão). Só nesse schema; não mude mais nada.`,
      confere: (ob) => {
        const s = ob.schemas[`${loja}.NovoPedido`]
        return !!s?.properties?.cepEntrega && !s.properties.cep && (s.required ?? []).includes('cepEntrega') && !(s.required ?? []).includes('cep') && s.properties.cepEntrega.pattern === '^\\d{5}-?\\d{3}$'
      },
      resto: (ob) => sem(ob, (x) => {
        const s = x.schemas[`${loja}.NovoPedido`]
        if (!s?.properties?.cepEntrega) return
        const props = {}
        for (const [k, v] of Object.entries(s.properties)) props[k === 'cepEntrega' ? 'cep' : k] = v
        s.properties = props
        s.required = (s.required ?? []).map((r) => (r === 'cepEntrega' ? 'cep' : r))
      })
    },
    objeto: {
      tipo: 'escrever',
      pedido: `Registre no contrato a fila (kind \`queue\`) \`${loja}.pedidos.cancelados\`, resumo "Pedido cancelado", broker rabbitmq, payload o schema ${loja}.Pedido, produzida pelo endpoint cancelarPedido do ${loja} e definida em src/${loja}/fila.js linha 9. Siga o jeito da fila de pedidos criados. Não mude mais nada.`,
      confere: (ob) => {
        const o = ob.objects.find((o) => o.kind === 'queue' && o.name === `${loja}.pedidos.cancelados`)
        return !!o && o.attrs?.broker === 'rabbitmq' && o.attrs?.payload?.$ref === `schema:${loja}.Pedido` && (o.links ?? []).some((l) => l.to === `endpoint:${loja}.cancelarPedido`) && (o.source ?? []).some((s) => s.file === `src/${loja}/fila.js` && Number(s.line) === 9)
      },
      resto: (ob) => sem(ob, (x) => (x.objects = x.objects.filter((o) => o.name !== `${loja}.pedidos.cancelados`)))
    }
  }
}

/** Corrige uma rodada: as de leitura pela resposta, as de escrita pelo modelo lido de volta. */
export function corrigir(tarefa, formato, pasta, original, resposta, copias) {
  const t = tarefas(copias)[tarefa]
  let ob
  try {
    ob = ler(pasta, formato)
  } catch (e) {
    return { ok: false, valido: false, erro: e.message }
  }
  const intacto = igual(ordenar(ob), ordenar(original))
  if (t.tipo === 'ler') return { ok: t.resposta(resposta) && intacto, valido: true, intacto, resposta: t.resposta(resposta) }
  const certo = t.confere(ob)
  const resto = igual(t.resto(ob), t.resto(original))
  return { ok: certo && resto, valido: true, certo, resto }
}

// ---------------------------------------------------------------------------------------------------------------------
// Execução

const FERRAMENTAS = ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'Bash(ls:*)', 'Bash(grep:*)', 'Bash(cat:*)', 'Bash(head:*)', 'Bash(wc:*)']
const BLOQUEADAS = ['WebSearch', 'WebFetch', 'Agent', 'Task', 'TodoWrite', 'PowerShell']

function gravar(pasta, arquivos) {
  for (const [p, t] of Object.entries(arquivos)) {
    mkdirSync(dirname(join(pasta, p)), { recursive: true })
    writeFileSync(join(pasta, p), t)
  }
}

async function rodada({ tarefa, formato, layout, n, modelo, saida, copias, original }) {
  const nome = `${tarefa}__${formato}-${layout}__${n}`
  const arquivo = join(saida, `${nome}.json`)
  if (existsSync(arquivo)) return
  if (!podeRodar()) return pulada(`formato.${nome}`)
  const base = mkdtempSync(join(tmpdir(), 'vvpost-formato-'))
  const repo = join(base, 'repo')
  const arquivos = escrever(original, formato, layout)
  gravar(repo, arquivos)
  writeFileSync(join(base, 'mcp.json'), JSON.stringify({ mcpServers: {} }))
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => ENV_PASSA.test(k)))
  const t = tarefas(copias)[tarefa]
  const prompt = `${descricaoFormato(formato, layout)}\n\n${t.pedido}`
  const argv = ['-p', prompt, '--output-format', 'stream-json', '--verbose', '--model', modelo, '--permission-mode', 'acceptEdits', '--allowedTools', FERRAMENTAS.join(','), '--disallowedTools', BLOQUEADAS.join(','), '--setting-sources', 'project', '--strict-mcp-config', '--mcp-config', join(base, 'mcp.json'), '--max-turns', '40']
  const inicio = Date.now()
  const out = await new Promise((ok) => {
    const p = spawn(claudeBin(), argv, { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] })
    let o = ''
    const limite = setTimeout(() => p.kill('SIGTERM'), 15 * 60_000)
    p.stdout.on('data', (d) => (o += d))
    p.stderr.on('data', () => {})
    p.on('close', () => (clearTimeout(limite), ok(o)))
  })
  const linhas = out.split('\n').filter(Boolean)
  const metricas = medir(linhas)
  const resposta = respostaFinal(linhas)
  let correcao
  try {
    correcao = corrigir(tarefa, formato, repo, original, resposta, copias)
  } catch (e) {
    correcao = { ok: false, erro: e.message }
  }
  const caracteres = Object.values(arquivos).reduce((s, x) => s + x.length, 0)
  const dado = { tarefa, formato, layout, n, modelo, copias, caracteres, arquivos: Object.keys(arquivos).length, duracaoMs: Date.now() - inicio, resposta: resposta.slice(0, 500), correcao, metricas }
  mkdirSync(join(saida, 'transcricoes'), { recursive: true })
  writeFileSync(join(saida, 'transcricoes', `${nome}.jsonl`), out)
  writeFileSync(arquivo, JSON.stringify(dado, null, 2))
  registrar(`formato.${nome}`, dado.metricas?.custoUsd)
  // No Windows, um processo da rodada (daemon do Gradle, servidor que o agente subiu) pode segurar a pasta por um
  // tempo: tenta de novo e, sem conseguir, deixa a pasta no temp em vez de derrubar a célula.
  try {
    rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  } catch {}
  console.log(`${nome}: ${correcao.ok ? 'ok' : 'FALHOU'} · ${metricas.requisicoes} req · US$ ${metricas.custoUsd?.toFixed(3)}`)
  resumir(saida)
}

const media = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)

export function resumir(saida) {
  const dados = readdirSync(saida)
    .filter((f) => f.endsWith('.json') && f.includes('__'))
    .map((f) => JSON.parse(readFileSync(join(saida, f), 'utf8')))
  const grupos = {}
  for (const d of dados) (grupos[`${d.formato}-${d.layout}`] ??= []).push(d)
  const linhas = Object.entries(grupos)
    .sort()
    .map(([k, ds]) => {
      const por = (tipo) => ds.filter((d) => tarefas(d.copias)[d.tarefa]?.tipo === tipo)
      return {
        variante: k,
        rodadas: ds.length,
        corretas: ds.filter((d) => d.correcao.ok).length,
        corretasEscrita: `${por('escrever').filter((d) => d.correcao.ok).length}/${por('escrever').length}`,
        invalidos: ds.filter((d) => d.correcao.valido === false).length,
        caracteres: Math.round(media(ds.map((d) => d.caracteres))),
        requisicoes: +media(ds.map((d) => d.metricas.requisicoes ?? 0)).toFixed(1),
        tokens: Math.round(media(ds.map((d) => d.metricas.tokens.total))),
        saida: Math.round(media(ds.map((d) => d.metricas.tokens.saida))),
        custoUsd: +media(ds.map((d) => d.metricas.custoUsd ?? 0)).toFixed(4),
        custoLer: +media(por('ler').map((d) => d.metricas.custoUsd ?? 0)).toFixed(4),
        custoEscrever: +media(por('escrever').map((d) => d.metricas.custoUsd ?? 0)).toFixed(4),
        errosFerramenta: +media(ds.map((d) => d.metricas.errosDeFerramenta)).toFixed(1)
      }
    })
  const total = dados.reduce((s, d) => s + (d.metricas.custoUsd ?? 0), 0)
  writeFileSync(join(saida, 'resumo.json'), JSON.stringify({ custoTotalUsd: total, linhas }, null, 2))
  const cab = ['variante', 'rodadas', 'corretas', 'corretasEscrita', 'invalidos', 'caracteres', 'requisicoes', 'tokens', 'saida', 'custoUsd', 'custoLer', 'custoEscrever', 'errosFerramenta']
  const md = [`# Bancada de formatos\n\nCusto total: US$ ${total.toFixed(2)} · ${dados.length} rodadas\n`, `| ${cab.join(' | ')} |`, `|${cab.map(() => ' --- ').join('|')}|`, ...linhas.map((l) => `| ${cab.map((c) => l[c]).join(' | ')} |`)]
  writeFileSync(join(saida, 'resumo.md'), md.join('\n') + '\n')
  return linhas
}

function opcoes(a) {
  const op = { formatos: FORMATOS, layouts: LAYOUTS, tarefas: null, rodadas: 2, paralelo: 4, copias: 6, modelo: 'claude-haiku-5-5', saida: null, soResumo: false, preparar: null }
  for (let i = 0; i < a.length; i++) {
    const v = a[i + 1]
    if (a[i] === '--formatos') (op.formatos = v.split(',')), i++
    else if (a[i] === '--layouts') (op.layouts = v.split(',')), i++
    else if (a[i] === '--tarefas') (op.tarefas = v.split(',')), i++
    else if (a[i] === '--rodadas') (op.rodadas = Number(v)), i++
    else if (a[i] === '--paralelo') (op.paralelo = Number(v)), i++
    else if (a[i] === '--copias') (op.copias = Number(v)), i++
    else if (a[i] === '--modelo') (op.modelo = v), i++
    else if (a[i] === '--saida') (op.saida = resolve(v)), i++
    else if (a[i] === '--preparar') (op.preparar = resolve(v)), i++
    else if (a[i] === '--so-resumo') op.soResumo = true
    else throw new Error(`opção desconhecida: ${a[i]}`)
  }
  return op
}

async function main() {
  const op = opcoes(process.argv.slice(2))
  const original = corpus(op.copias)
  if (op.preparar) {
    for (const f of op.formatos)
      for (const l of op.layouts) {
        const arquivos = escrever(original, f, l)
        gravar(join(op.preparar, `${f}-${l}`), arquivos)
        const volta = ler(join(op.preparar, `${f}-${l}`), f)
        console.log(`${f}-${l}: ${Object.keys(arquivos).length} arquivo(s), ${Object.values(arquivos).reduce((s, x) => s + x.length, 0)} caracteres, ida e volta ${igual(ordenar(volta), ordenar(original)) ? 'ok' : 'DIFERENTE'}`)
      }
    return
  }
  const saida = op.saida ?? join(AQUI, 'resultados', `${new Date().toISOString().slice(0, 10)}-formato-${op.modelo.replace(/^claude-/, '')}`)
  mkdirSync(saida, { recursive: true })
  if (op.soResumo) return console.table(resumir(saida))
  const lista = op.tarefas ?? Object.keys(tarefas(op.copias))
  const fila = []
  // Intercalado (rodada, tarefa, variante): a hora e a carga da API não favorecem um formato.
  for (let n = 1; n <= op.rodadas; n++) for (const tarefa of lista) for (const formato of op.formatos) for (const layout of op.layouts) fila.push({ tarefa, formato, layout, n, modelo: op.modelo, saida, copias: op.copias, original })
  const ativos = new Set()
  for (const item of fila) {
    while (ativos.size >= op.paralelo) await Promise.race(ativos)
    const p = rodada(item)
      .catch((e) => console.error(`${item.tarefa} ${item.formato}-${item.layout} ${item.n}: ${e.message}`))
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
