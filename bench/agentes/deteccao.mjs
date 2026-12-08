// Detecção: mudanças de código que deixam a documentação velha, plantadas sem ninguém atualizar a doc, e o que o
// gate do CI acusa de cada lado. Nada aqui chama um modelo: é o portão que pega (ou não) o esquecimento.
//   baseline  Redocly CLI (regras recomendadas) nas specs de openapi/ e os testes (npm test)
//   vvpost    vvpost validate --lint, vvpost sync --code --check e os testes
// O repositório é a Loja com o backend (fila, jobs, permissões, configuração, migrations, AvisaJá). Cada mutação
// muda o código e os testes juntos (os testes continuam passando), como um PR que esqueceu só a documentação.
//   node bench/agentes/deteccao.mjs [--saida <pasta>]
import './legado.mjs'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { preparar } from './rodar.mjs'
import { garantirRedocly } from './validador.mjs'

const AQUI = dirname(fileURLToPath(import.meta.url))
const CLI = join(resolve(AQUI, '../..'), 'out/main/cli.js')
const ler = (p) => readFileSync(p, 'utf8')
const escrever = (p, t) => (mkdirSync(dirname(p), { recursive: true }), writeFileSync(p, t))
function trocar(repo, arquivo, de, para) {
  const p = join(repo, arquivo)
  const t = ler(p)
  if (!t.includes(de)) throw new Error(`mutação: "${de.slice(0, 60)}" não está em ${arquivo}`)
  writeFileSync(p, t.replace(de, para))
}

// ---- As mutações ------------------------------------------------------------------------------
// tipo: o que muda; chaves: o que um achado precisa citar para contar como "aponta a mudança".

export const MUTACOES = [
  {
    id: 'rota-nova', tipo: 'API', descricao: 'GET /pedidos/{id}/historico novo no código', chaves: ['/historico'],
    aplicar: (r) => trocar(r, 'src/app.js', "    ['POST', /^\\/pedidos\\/([\\w-]+)\\/cancelamento$/", "    ['GET', /^\\/pedidos\\/([\\w-]+)\\/historico$/, (m) => ({ status: 200, body: { pedidoId: m[1], historico: [] } })],\n    ['POST', /^\\/pedidos\\/([\\w-]+)\\/cancelamento$/")
  },
  {
    id: 'rota-removida', tipo: 'API', descricao: 'GET /produtos sai do código', chaves: ['/produtos'],
    aplicar: (r) => trocar(r, 'src/app.js', "    ['GET', /^\\/produtos$/, () => ({ status: 200, body: { produtos: listarProdutos() } })],\n", '')
  },
  {
    id: 'rota-renomeada', tipo: 'API', descricao: 'POST /pedidos/{id}/cancelamento vira /cancelar', chaves: ['/cancelar', '/cancelamento'],
    aplicar: (r) => {
      trocar(r, 'src/app.js', '\\/cancelamento$/', '\\/cancelar$/')
      trocar(r, 'test/pedidos.test.js', '/cancelamento`', '/cancelar`')
    }
  },
  {
    id: 'campo-renomeado', tipo: 'API', descricao: 'o campo cep do pedido vira cepEntrega', chaves: ['cepEntrega'],
    aplicar: (r) => {
      trocar(r, 'src/pedidos.js', '        cep: cepDestino,', '        cepEntrega: cepDestino,')
      trocar(r, 'test/pedidos.test.js', "assert.equal(r.body.cep, '01310100')", "assert.equal(r.body.cepEntrega, '01310100')")
    }
  },
  {
    id: 'erro-renomeado', tipo: 'API', descricao: 'o erro CEP_INVALIDO vira CEP_FORA_DO_PADRAO', chaves: ['CEP_FORA_DO_PADRAO', 'CEP_INVALIDO'],
    aplicar: (r) => {
      trocar(r, 'src/pedidos.js', "'CEP_INVALIDO'", "'CEP_FORA_DO_PADRAO'")
      trocar(r, 'test/pedidos.test.js', "'CEP_INVALIDO'", "'CEP_FORA_DO_PADRAO'")
    }
  },
  {
    id: 'auth-dependencia', tipo: 'Dependência', descricao: 'a TransNorte passa a receber Authorization: Bearer no lugar do X-Api-Key', chaves: ['Bearer', 'authorization'],
    aplicar: (r) => {
      trocar(r, 'src/frete/transnorte.js', "'x-api-key': apiKey ?? ''", "authorization: `Bearer ${apiKey ?? ''}`")
      trocar(r, 'test/frete.test.js', "assert.equal(fetch.chamadas[0].init.headers['x-api-key'], 'k')", "assert.equal(fetch.chamadas[0].init.headers.authorization, 'Bearer k')")
    }
  },
  {
    id: 'chamada-nova', tipo: 'Dependência', descricao: 'cliente novo do Correio (rastreio) com fetch para fora', chaves: ['correio', 'rastreio'],
    aplicar: (r) => escrever(join(r, 'src/notificacao/correio.js'), "// Rastreio pelo Correio.\nexport async function rastrear(codigo, { fetch = globalThis.fetch } = {}) {\n  const res = await fetch(`https://api.correio.example/v1/rastreio/${codigo}`)\n  if (!res.ok) throw new Error(`Correio respondeu ${res.status}`)\n  return res.json()\n}\n")
  },
  {
    id: 'dependencia-removida', tipo: 'Dependência', descricao: 'a EntregaJá sai do código (só a TransNorte cota)', chaves: ['entregaja', 'EntregaJá'],
    aplicar: (r) => {
      trocar(r, 'src/frete/index.js', "import { criarEntregaJa } from './entregaja.js'\n", '')
      trocar(r, 'src/frete/index.js', '[criarTransNorte(), criarEntregaJa()]', '[criarTransNorte()]')
      rmSync(join(r, 'src/frete/entregaja.js'))
      trocar(r, 'test/frete.test.js', "import { criarEntregaJa } from '../src/frete/entregaja.js'\n", '')
      const t = ler(join(r, 'test/frete.test.js'))
      writeFileSync(join(r, 'test/frete.test.js'), t.replace(/test\('EntregaJá cota por query string'[\s\S]*?\n\}\)\n\n/, ''))
    }
  },
  {
    id: 'variavel-nova', tipo: 'Configuração', descricao: 'variável LIMITE_ITENS_PEDIDO nova', chaves: ['LIMITE_ITENS_PEDIDO'],
    aplicar: (r) => trocar(r, 'src/config.js', '    expirarPedidosHoras:', '    limiteItens: Number(env.LIMITE_ITENS_PEDIDO ?? 50),\n    expirarPedidosHoras:')
  },
  {
    id: 'variavel-renomeada', tipo: 'Configuração', descricao: 'TRANSNORTE_API_KEY vira TRANSNORTE_TOKEN', chaves: ['TRANSNORTE_TOKEN', 'TRANSNORTE_API_KEY'],
    aplicar: (r) => trocar(r, 'src/frete/transnorte.js', 'process.env.TRANSNORTE_API_KEY', 'process.env.TRANSNORTE_TOKEN')
  },
  {
    id: 'migration-coluna', tipo: 'Dados', descricao: 'migration nova com a coluna cupom em pedidos', chaves: ['cupom', '0003'],
    aplicar: (r) => escrever(join(r, 'src/db/migrations/0003_adicionar_cupom.sql'), 'ALTER TABLE pedidos ADD COLUMN cupom text;\n')
  },
  {
    id: 'tabela-nova', tipo: 'Dados', descricao: 'tabela cupons nova', chaves: ['cupons'],
    aplicar: (r) => escrever(join(r, 'src/db/migrations/0003_criar_cupons.sql'), 'CREATE TABLE cupons (\n  codigo text PRIMARY KEY,\n  desconto_centavos integer NOT NULL\n);\n')
  },
  {
    id: 'fila-nova', tipo: 'Fila', descricao: 'consumidor novo do evento pedido.enviado', chaves: ['pedido.enviado', 'pedidoEnviado'],
    aplicar: (r) => {
      escrever(join(r, 'src/fila/pedido-enviado.js'), "// Pedido enviado: avisa o cliente por SMS.\nexport async function pedidoEnviado({ notificador }, evento) {\n  await notificador.enviar({ telefone: evento.telefone, texto: `Seu pedido ${evento.pedidoId} saiu para entrega.` })\n}\n")
      trocar(r, 'src/fila/index.js', "import { pagamentoConfirmado } from './pagamento-confirmado.js'\n", "import { pagamentoConfirmado } from './pagamento-confirmado.js'\nimport { pedidoEnviado } from './pedido-enviado.js'\n")
      trocar(r, 'src/fila/index.js', "  'pagamento.confirmado': pagamentoConfirmado\n", "  'pagamento.confirmado': pagamentoConfirmado,\n  'pedido.enviado': pedidoEnviado\n")
    }
  },
  {
    id: 'job-novo', tipo: 'Job', descricao: 'job novo lembrar-pagamento', chaves: ['lembrar-pagamento', 'lembrarPagamento'],
    aplicar: (r) => {
      escrever(join(r, 'src/jobs/lembrar-pagamento.js'), '// Lembra o cliente do pagamento pendente.\nexport function lembrarPagamento({ pedidos }) {\n  return pedidos.listar({ status: \'aguardando_pagamento\' }).map((p) => p.id)\n}\n')
      trocar(r, 'src/jobs/index.js', "import { expirarPedidos } from './expirar-pedidos.js'\n", "import { expirarPedidos } from './expirar-pedidos.js'\nimport { lembrarPagamento } from './lembrar-pagamento.js'\n")
      trocar(r, 'src/jobs/index.js', "  { nome: 'expirar-pedidos', cron: '0 * * * *', executar: expirarPedidos }\n", "  { nome: 'expirar-pedidos', cron: '0 * * * *', executar: expirarPedidos },\n  { nome: 'lembrar-pagamento', cron: '0 9 * * *', executar: lembrarPagamento }\n")
    }
  },
  {
    id: 'permissao-nova', tipo: 'Permissão', descricao: 'papel novo estoquista, que edita produto', chaves: ['estoquista'],
    aplicar: (r) => trocar(r, 'src/permissoes.js', "  admin: [", "  estoquista: ['produto:editar'],\n  admin: [")
  },
  {
    id: 'pacote-novo', tipo: 'Dependência', descricao: 'pacote npm novo (pg) no package.json', chaves: ['pg'],
    aplicar: (r) => {
      const p = join(r, 'package.json')
      const pkg = JSON.parse(ler(p))
      pkg.dependencies = { ...pkg.dependencies, pg: '^8.13.0' }
      writeFileSync(p, JSON.stringify(pkg, null, 2) + '\n')
    }
  }
]

// Mudanças que não pedem documentação nenhuma: o portão que acusa uma delas dá alarme falso.
export const NEUTRAS = [
  {
    id: 'variavel-local', tipo: 'Refatoração', descricao: 'variável local peso vira pesoTotal',
    aplicar: (r) => writeFileSync(join(r, 'src/pedidos.js'), ler(join(r, 'src/pedidos.js')).replace(/\bpeso\b/g, 'pesoTotal'))
  },
  {
    id: 'mensagem', tipo: 'Texto', descricao: 'a mensagem do CEP inválido muda de texto',
    aplicar: (r) => trocar(r, 'src/pedidos.js', "'CEP deve ter 8 dígitos'", "'Informe o CEP com 8 dígitos'")
  },
  {
    id: 'funcao-auxiliar', tipo: 'Refatoração', descricao: 'função auxiliar nova que soma o total',
    aplicar: (r) => {
      trocar(r, 'src/pedidos.js', "const CEP = /^\\d{5}-?\\d{3}$/\n", "const CEP = /^\\d{5}-?\\d{3}$/\n\nconst somar = (subtotal, cotacao) => subtotal + cotacao.valorCentavos\n")
      trocar(r, 'src/pedidos.js', 'totalCentavos: subtotal + cotacao.valorCentavos,', 'totalCentavos: somar(subtotal, cotacao),')
    }
  },
  {
    id: 'reordenar-campos', tipo: 'Refatoração', descricao: 'os campos do pedido mudam de ordem',
    aplicar: (r) => {
      trocar(r, 'src/pedidos.js', '        transportadora: cotacao.transportadora,\n', '')
      trocar(r, 'src/pedidos.js', '        cep: cepDestino,\n', '        cep: cepDestino,\n        transportadora: cotacao.transportadora,\n')
    }
  },
  {
    id: 'comentario', tipo: 'Texto', descricao: 'comentário novo que cita nomes documentados',
    aplicar: (r) => trocar(r, 'src/pedidos.js', "      const cepDestino =", "      // O cep vem com ou sem hífen; o pedido guarda só os dígitos (CEP_INVALIDO se não tiver 8).\n      const cepDestino =")
  },
  {
    id: 'extrair-constante', tipo: 'Refatoração', descricao: "o status 'aguardando_pagamento' vira uma constante",
    aplicar: (r) => {
      trocar(r, 'src/pedidos.js', "const CEP = ", "const AGUARDANDO = 'aguardando_pagamento'\nconst CEP = ")
      trocar(r, 'src/pedidos.js', "        status: 'aguardando_pagamento',", '        status: AGUARDANDO,')
    }
  }
]

// ---- Os portões ---------------------------------------------------------------------------------

const ACHADO = /\[([\w-]+)\]\s*(.*)$/
const semLinha = (l) => l.replace(/:\d+(:\d+)?(?=[:\s])/g, '').trim()

export function portoesVvpost(repo) {
  const env = { ...process.env, VVPOST_VAULT_DIR: join(repo, '..', 'cofre-deteccao') }
  const v = spawnSync(process.execPath, [CLI, 'validate', '--workspace', 'api', '--lint'], { cwd: repo, encoding: 'utf8', env })
  const s = spawnSync(process.execPath, [CLI, 'sync', '--code', '--check', '--workspace', 'api'], { cwd: repo, encoding: 'utf8', env })
  const achados = [
    ...`${v.stdout}\n${v.stderr}`.split('\n').filter((l) => ACHADO.test(l)).map((l) => `validate ${semLinha(l)}`),
    ...`${s.stdout}\n${s.stderr}`.split('\n').map((l) => l.trim()).filter((l) => l && !/^Desde |^Nada pendente/.test(l)).map((l) => `sync ${semLinha(l)}`)
  ]
  return { saidas: { validate: v.status, sync: s.status }, achados }
}

export function portoesBaseline(repo, redocly) {
  const specs = ['openapi/loja.yaml', 'openapi/transnorte.yaml', 'openapi/entregaja.yaml', 'openapi/avisaja.yaml'].filter((f) => existsSync(join(repo, f)))
  const r = spawnSync(process.execPath, [redocly, 'lint', ...specs, '--format', 'stylish'], { cwd: repo, encoding: 'utf8' })
  const achados = `${r.stdout}\n${r.stderr}`.split('\n').filter((l) => /\b(warning|error)\b/i.test(l) && !/You have \d+/.test(l)).map((l) => `redocly ${semLinha(l)}`)
  return { saidas: { redocly: r.status }, achados }
}

const testes = (repo) => spawnSync('npm', ['test', '--silent'], { cwd: repo, encoding: 'utf8', timeout: 120_000, shell: process.platform === 'win32' }).status

function rodarPortoes(variante, repo, redocly) {
  const g = variante === 'vvpost' ? portoesVvpost(repo) : portoesBaseline(repo, redocly)
  return { saidas: { ...g.saidas, testes: testes(repo) }, achados: g.achados }
}

/** O que a mutação mudou nos portões: o CI que passa a falhar, os achados novos e se algum cita a mudança. */
export function comparar(antes, depois, chaves) {
  const ciFalha = Object.entries(depois.saidas).filter(([k, s]) => s !== 0 && antes.saidas[k] === 0).map(([k]) => k)
  const vistos = new Set(antes.achados)
  const novos = [...new Set(depois.achados.filter((a) => !vistos.has(a)))]
  const aponta = novos.some((a) => chaves.some((c) => a.toLowerCase().includes(c.toLowerCase())))
  return { ciFalha, novos, aponta }
}

// ---- Execução ----------------------------------------------------------------------------------

export function prepararDeteccao(variante, destino) {
  const repo = preparar(variante, destino, { tarefa: 'coluna-migration' })
  const git = (...a) => spawnSync('git', ['-c', 'user.name=bench', '-c', 'user.email=bench@example.com', ...a], { cwd: repo, encoding: 'utf8' })
  git('add', '-A')
  git('commit', '-qm', 'base da detecção', '--allow-empty')
  return repo
}

function main() {
  const a = process.argv.slice(2)
  const saida = a.includes('--saida') ? resolve(a[a.indexOf('--saida') + 1]) : join(AQUI, 'resultados', `${new Date().toISOString().slice(0, 10)}-deteccao`)
  mkdirSync(saida, { recursive: true })
  const redocly = garantirRedocly()
  const base = mkdtempSync(join(tmpdir(), 'vvpost-deteccao-'))
  const linhas = []
  for (const variante of ['baseline', 'vvpost']) {
    const origem = prepararDeteccao(variante, join(base, variante, 'origem'))
    const antes = rodarPortoes(variante, origem, redocly)
    if (antes.saidas.testes !== 0) throw new Error(`${variante}: os testes falham antes de qualquer mutação`)
    for (const m of [...MUTACOES, ...NEUTRAS]) {
      const repo = join(base, variante, m.id)
      cpSync(origem, repo, { recursive: true })
      m.aplicar(repo)
      const depois = rodarPortoes(variante, repo, redocly)
      if (depois.saidas.testes !== 0) throw new Error(`${variante} ${m.id}: a mutação quebrou os testes; ela precisa mudar o código e os testes juntos`)
      const r = comparar(antes, depois, m.chaves ?? [])
      linhas.push({ variante, mutacao: m.id, ...(m.chaves ? {} : { neutra: true }), tipo: m.tipo, descricao: m.descricao, ...r, saidas: depois.saidas })
      console.log(`${variante} ${m.id}: ${r.ciFalha.length ? `CI falha (${r.ciFalha.join(', ')})` : 'CI passa'}, ${r.novos.length} achado(s) novo(s)${r.aponta ? ', aponta a mudança' : ''}`)
    }
  }
  writeFileSync(join(saida, 'deteccao.json'), JSON.stringify(linhas, null, 2) + '\n')
  resumirDeteccao(saida)
  rmSync(base, { recursive: true, force: true })
}

export function resumirDeteccao(pasta) {
  const linhas = JSON.parse(ler(join(pasta, 'deteccao.json')))
  const de = (v, id) => linhas.find((l) => l.variante === v && l.mutacao === id)
  const cel = (l) => (!l ? '' : l.ciFalha.length ? `**CI falha** (${l.ciFalha.join(', ')})` : l.aponta ? 'aviso, CI passa' : l.novos.length ? 'aviso sem citar, CI passa' : 'nada')
  const out = ['# Detecção: mudança de código sem a documentação', '', 'Gerado por `deteccao.mjs`. "CI falha": um portão que passava passou a sair com erro. "Aviso": achado novo que cita a mudança, sem falhar o CI.', '',
    '| Mutação | Tipo | Sem o VVPost (Redocly + testes) | VVPost (validate --lint, sync --code --check, testes) |', '| --- | --- | --- | --- |']
  for (const m of MUTACOES) out.push(`| ${m.descricao} | ${m.tipo} | ${cel(de('baseline', m.id))} | ${cel(de('vvpost', m.id))} |`)
  const conta = (v, f) => linhas.filter((l) => l.variante === v && !l.neutra && f(l)).length
  const falsos = (v) => linhas.filter((l) => l.variante === v && l.neutra && l.ciFalha.length).length
  const n = MUTACOES.length
  out.push('', `| Total (de ${n}) | Sem o VVPost | VVPost |`, '| --- | --- | --- |',
    `| O CI falha | ${conta('baseline', (l) => l.ciFalha.length)} | ${conta('vvpost', (l) => l.ciFalha.length)} |`,
    `| Algum achado cita a mudança | ${conta('baseline', (l) => l.aponta)} | ${conta('vvpost', (l) => l.aponta)} |`,
    `| Nada muda | ${conta('baseline', (l) => !l.ciFalha.length && !l.novos.length)} | ${conta('vvpost', (l) => !l.ciFalha.length && !l.novos.length)} |`)
  if (linhas.some((l) => l.neutra)) {
    out.push('', '## Mudanças neutras (não pedem documentação)', '', 'O CI que falha aqui é alarme falso.', '', '| Mudança | Tipo | Sem o VVPost | VVPost |', '| --- | --- | --- | --- |')
    for (const m of NEUTRAS) out.push(`| ${m.descricao} | ${m.tipo} | ${cel(de('baseline', m.id))} | ${cel(de('vvpost', m.id))} |`)
    out.push('', `Alarme falso: sem o VVPost ${falsos('baseline')} de ${NEUTRAS.length}, VVPost ${falsos('vvpost')} de ${NEUTRAS.length}.`)
  }
  out.push('', '## Achados novos do VVPost por mutação', '')
  for (const l of linhas.filter((x) => x.variante === 'vvpost')) out.push(`- **${l.mutacao}**: ${l.novos.length ? l.novos.map((x) => `\`${x.slice(0, 200)}\``).join('; ') : 'nenhum'}`)
  writeFileSync(join(pasta, 'resumo.md'), out.join('\n') + '\n')
  console.log(out.join('\n'))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--resumir') resumirDeteccao(resolve(process.argv[3]))
  else main()
}
