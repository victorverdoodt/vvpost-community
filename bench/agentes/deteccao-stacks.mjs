// Detecção em outras linguagens: as mesmas mudanças da Loja (deteccao.mjs) na Loja em Python, Java e .NET
// (stacks/), sem atualizar a documentação, e o que o gate do CI acusa de cada lado. A Loja dessas stacks só tem a
// API e as transportadoras (sem fila, jobs, permissões nem migrations); as mutações são as que cabem nela. Os
// testes de cada stack não rodam aqui (o portão medido é o da documentação): sem o VVPost o portão é o Redocly.
//   node bench/agentes/deteccao-stacks.mjs [--stacks python,java,dotnet] [--saida <pasta>]
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { comparar, portoesBaseline, portoesVvpost } from './deteccao.mjs'
import { preparar } from './rodar.mjs'
import { garantirRedocly } from './validador.mjs'

const AQUI = dirname(fileURLToPath(import.meta.url))
const ler = (p) => readFileSync(p, 'utf8')
function trocar(repo, arquivo, de, para) {
  const p = join(repo, arquivo)
  const t = ler(p)
  if (!t.includes(de)) throw new Error(`mutação: "${de.slice(0, 60)}" não está em ${arquivo}`)
  writeFileSync(p, t.replace(de, para))
}

// Por stack: o arquivo e o trecho exato de cada mudança.
const LOJAS = {
  python: {
    app: 'loja/app.py',
    pedidos: 'loja/pedidos.py',
    transnorte: 'loja/frete/transnorte.py',
    rotaProdutos: '            ("GET", re.compile(r"^/produtos$"), lambda m, b, q: (200, {"produtos": listar_produtos()})),\n',
    rotaNova: '            ("GET", re.compile(r"^/pedidos/([\\w-]+)/historico$"), lambda m, b, q: (200, {"historico": []})),\n',
    campo: ['"cep": cep_destino,', '"cepEntrega": cep_destino,'],
    auth: ['"x-api-key": self.api_key or ""', '"authorization": f"Bearer {self.api_key or \'\'}"'],
    entregaja: { arquivo: 'loja/frete/entregaja.py', trocas: [['loja/frete/__init__.py', 'from .entregaja import EntregaJa\n', ''], ['loja/frete/__init__.py', '[TransNorte(), EntregaJa()]', '[TransNorte()]']] },
    local: ['cep_destino', 'destino']
  },
  java: {
    app: 'src/main/java/loja/App.java',
    pedidos: 'src/main/java/loja/Pedidos.java',
    transnorte: 'src/main/java/loja/frete/TransNorte.java',
    rotaProdutos: '        new Entrada("GET", Pattern.compile("^/produtos$"), (m, b, q) -> new Resposta(200, Map.of("produtos", Produtos.listar()))),\n',
    rotaNova: '        new Entrada("GET", Pattern.compile("^/pedidos/([\\\\w-]+)/historico$"), (m, b, q) -> new Resposta(200, Map.of("historico", List.of()))),\n',
    campo: ['pedido.put("cep", cepDestino);', 'pedido.put("cepEntrega", cepDestino);'],
    auth: ['"x-api-key", apiKey == null ? "" : apiKey', '"authorization", "Bearer " + (apiKey == null ? "" : apiKey)'],
    entregaja: { arquivo: 'src/main/java/loja/frete/EntregaJa.java', trocas: [['src/main/java/loja/frete/Frete.java', 'List.of(new TransNorte(), new EntregaJa())', 'List.of(new TransNorte())']] },
    local: ['cepDestino', 'destino']
  },
  dotnet: {
    app: 'src/Loja/App.cs',
    pedidos: 'src/Loja/Pedidos.cs',
    transnorte: 'src/Loja/Frete/TransNorte.cs',
    rotaProdutos: '            ("GET", new Regex(@"^/produtos$"), (m, b, q) => new Resposta(200, new JsonObject { ["produtos"] = Produtos.Listar() })),\n',
    rotaNova: '            ("GET", new Regex(@"^/pedidos/([\\w-]+)/historico$"), (m, b, q) => new Resposta(200, new JsonObject { ["historico"] = new JsonArray() })),\n',
    campo: ['["cep"] = cepDestino,', '["cepEntrega"] = cepDestino,'],
    auth: ['["x-api-key"] = apiKey ?? ""', '["authorization"] = $"Bearer {apiKey}"'],
    entregaja: { arquivo: 'src/Loja/Frete/EntregaJa.cs', trocas: [['src/Loja/Frete/Frete.cs', '[new TransNorte(), new EntregaJa()]', '[new TransNorte()]']] },
    local: ['cepDestino', 'destino']
  }
}

export function mutacoesDaStack(stack) {
  const l = LOJAS[stack]
  return [
    { id: 'rota-nova', tipo: 'API', descricao: 'GET /pedidos/{id}/historico novo no código', chaves: ['/historico'], aplicar: (r) => trocar(r, l.app, l.rotaProdutos, l.rotaProdutos + l.rotaNova) },
    { id: 'rota-removida', tipo: 'API', descricao: 'GET /produtos sai do código', chaves: ['/produtos'], aplicar: (r) => trocar(r, l.app, l.rotaProdutos, '') },
    { id: 'rota-renomeada', tipo: 'API', descricao: 'POST /pedidos/{id}/cancelamento vira /cancelar', chaves: ['/cancelar', '/cancelamento'], aplicar: (r) => trocar(r, l.app, '/cancelamento$', '/cancelar$') },
    { id: 'campo-renomeado', tipo: 'API', descricao: 'o campo cep do pedido vira cepEntrega', chaves: ['cepEntrega'], aplicar: (r) => trocar(r, l.pedidos, ...l.campo) },
    { id: 'erro-renomeado', tipo: 'API', descricao: 'o erro CEP_INVALIDO vira CEP_FORA_DO_PADRAO', chaves: ['CEP_FORA_DO_PADRAO', 'CEP_INVALIDO'], aplicar: (r) => trocar(r, l.pedidos, '"CEP_INVALIDO"', '"CEP_FORA_DO_PADRAO"') },
    { id: 'auth-dependencia', tipo: 'Dependência', descricao: 'a TransNorte passa a receber Authorization: Bearer no lugar do X-Api-Key', chaves: ['Bearer', 'authorization', 'X-Api-Key'], aplicar: (r) => trocar(r, l.transnorte, ...l.auth) },
    {
      id: 'dependencia-removida', tipo: 'Dependência', descricao: 'a EntregaJá sai do código (só a TransNorte cota)', chaves: ['entregaja', 'EntregaJá'],
      aplicar: (r) => {
        rmSync(join(r, l.entregaja.arquivo))
        for (const [f, de, para] of l.entregaja.trocas) trocar(r, f, de, para)
      }
    },
    { id: 'variavel-renomeada', tipo: 'Configuração', descricao: 'TRANSNORTE_API_KEY vira TRANSNORTE_TOKEN', chaves: ['TRANSNORTE_TOKEN', 'TRANSNORTE_API_KEY'], aplicar: (r) => trocar(r, l.transnorte, '"TRANSNORTE_API_KEY"', '"TRANSNORTE_TOKEN"') }
  ]
}

export function neutrasDaStack(stack) {
  const l = LOJAS[stack]
  return [
    { id: 'mensagem', tipo: 'Texto', descricao: 'a mensagem do CEP inválido muda de texto', aplicar: (r) => trocar(r, l.pedidos, '"CEP deve ter 8 dígitos"', '"Informe o CEP com 8 dígitos"') },
    {
      id: 'variavel-local', tipo: 'Refatoração', descricao: `variável local ${l.local[0]} vira ${l.local[1]}`,
      aplicar: (r) => writeFileSync(join(r, l.pedidos), ler(join(r, l.pedidos)).replace(new RegExp(`\\b${l.local[0]}\\b`, 'g'), l.local[1]))
    }
  ]
}

function main() {
  const a = process.argv.slice(2)
  const stacks = a.includes('--stacks') ? a[a.indexOf('--stacks') + 1].split(',') : Object.keys(LOJAS)
  const saida = a.includes('--saida') ? resolve(a[a.indexOf('--saida') + 1]) : join(AQUI, 'resultados', `${new Date().toISOString().slice(0, 10)}-deteccao-stacks`)
  mkdirSync(saida, { recursive: true })
  const redocly = garantirRedocly()
  const base = mkdtempSync(join(tmpdir(), 'vvpost-deteccao-stacks-'))
  const linhas = []
  for (const stack of stacks) {
    for (const variante of ['baseline', 'vvpost']) {
      const origem = preparar(variante, join(base, stack, variante, 'origem'), { stack })
      const portoes = (repo) => (variante === 'vvpost' ? portoesVvpost(repo) : portoesBaseline(repo, redocly))
      const antes = portoes(origem)
      for (const m of [...mutacoesDaStack(stack), ...neutrasDaStack(stack)]) {
        const repo = join(base, stack, variante, m.id)
        cpSync(origem, repo, { recursive: true })
        m.aplicar(repo)
        const r = comparar(antes, portoes(repo), m.chaves ?? [])
        linhas.push({ stack, variante, mutacao: m.id, tipo: m.tipo, descricao: m.descricao, ...(m.chaves ? {} : { neutra: true }), ...r })
        console.log(`${stack} ${variante} ${m.id}: ${r.ciFalha.length ? `CI falha (${r.ciFalha.join(', ')})` : 'CI passa'}, ${r.novos.length} achado(s) novo(s)${r.aponta ? ', aponta a mudança' : ''}`)
      }
    }
  }
  writeFileSync(join(saida, 'deteccao-stacks.json'), JSON.stringify(linhas, null, 2) + '\n')
  resumirStacks(saida)
  rmSync(base, { recursive: true, force: true })
}

export function resumirStacks(pasta) {
  const linhas = JSON.parse(ler(join(pasta, 'deteccao-stacks.json')))
  const stacks = [...new Set(linhas.map((l) => l.stack))]
  const de = (s, v, id) => linhas.find((l) => l.stack === s && l.variante === v && l.mutacao === id)
  const cel = (l) => (!l ? '' : l.ciFalha.length ? '**falha**' : l.aponta ? 'aviso' : 'nada')
  const ids = [...new Set(linhas.map((l) => l.mutacao))]
  const out = ['# Detecção em Python, Java e .NET', '', 'Gerado por `deteccao-stacks.mjs`. Cada célula: sem o VVPost (Redocly) / VVPost (validate --lint, sync --code --check). "falha": o CI que passava sai com erro.', '',
    `| Mudança | ${stacks.join(' | ')} |`, `| --- | ${stacks.map(() => '---').join(' | ')} |`]
  for (const id of ids) {
    const l = linhas.find((x) => x.mutacao === id)
    out.push(`| ${l.neutra ? '(neutra) ' : ''}${l.descricao} | ${stacks.map((s) => `${cel(de(s, 'baseline', id))} / ${cel(de(s, 'vvpost', id))}`).join(' | ')} |`)
  }
  out.push('', '| Stack | Mudanças pegas, sem o VVPost | Mudanças pegas, VVPost | Alarme falso, VVPost |', '| --- | --- | --- | --- |')
  for (const s of stacks) {
    const conta = (v, f) => linhas.filter((l) => l.stack === s && l.variante === v && f(l)).length
    const n = linhas.filter((l) => l.stack === s && l.variante === 'vvpost' && !l.neutra).length
    const nn = linhas.filter((l) => l.stack === s && l.variante === 'vvpost' && l.neutra).length
    out.push(`| ${s} | ${conta('baseline', (l) => !l.neutra && l.ciFalha.length)} de ${n} | ${conta('vvpost', (l) => !l.neutra && l.ciFalha.length)} de ${n} | ${conta('vvpost', (l) => l.neutra && l.ciFalha.length)} de ${nn} |`)
  }
  out.push('', '## Achados novos do VVPost', '')
  for (const l of linhas.filter((x) => x.variante === 'vvpost')) out.push(`- **${l.stack} ${l.mutacao}**: ${l.novos.length ? l.novos.filter((x) => x.startsWith('sync -')).map((x) => `\`${x.slice(0, 180)}\``).join('; ') || 'só avisos do validate' : 'nenhum'}`)
  writeFileSync(join(pasta, 'resumo.md'), out.join('\n') + '\n')
  console.log(out.join('\n'))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--resumir') resumirStacks(resolve(process.argv[3]))
  else main()
}
