// Tarefas de backend que não são endpoint: coluna com migration, consumidor de fila, regra de permissão,
// job agendado, variável de configuração e troca de uma dependência externa (SMS). O repositório dessas
// tarefas é a Loja com o que um backend costuma ter além das rotas (backend/codigo: migrations, fila, jobs,
// permissões, configuração e o cliente do AvisaJá) e as páginas que descrevem isso (backend/docs), iguais
// nas duas variantes: o VVPost não tem catálogo de tabelas, filas ou jobs, então essas páginas são
// Markdown nos dois lados. A API do AvisaJá entra como as das transportadoras: `openapi/avisaja.yaml` sem o
// VVPost, conector `avisaja` (importado da mesma spec) com ele. `--tarefas backend` roda as seis.
import './legado.mjs'
import { spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sobras } from './manutencao.mjs'

const AQUI = dirname(fileURLToPath(import.meta.url))
const CLI = join(resolve(AQUI, '../..'), 'out/main/cli.js')
export const TAREFAS_BACKEND = ['coluna-migration', 'consumidor-fila', 'regra-permissao', 'job-agendado', 'variavel-config', 'trocar-dependencia']
const PAGINAS = ['dados', 'eventos', 'permissoes', 'jobs', 'configuracao']
const ler = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '')
const trocar = (f, de, para) => writeFileSync(f, ler(f).replace(de, para))

/** Monta o backend sobre a Loja: código, páginas, a API do AvisaJá e as referências nas páginas existentes. */
export function ajustarBackend(tarefa, variante, destino) {
  if (!TAREFAS_BACKEND.includes(tarefa)) return
  cpSync(join(AQUI, 'backend/codigo'), destino, { recursive: true })
  const docs = variante === 'vvpost' ? join(destino, 'api/docs') : join(destino, 'docs')
  for (const p of PAGINAS) cpSync(join(AQUI, 'backend/docs', `${p}.md`), join(docs, `${p}.md`))
  // O AvisaJá no diagrama e as partes novas na tabela de componentes.
  const arq = join(docs, 'arquitetura.md')
  trocar(arq, '  Rel(cliente, loja,', '  System_Ext(avisaja, "AvisaJá", "SMS para o cliente")\n  Rel(cliente, loja,')
  trocar(arq, '```\n\n## Componentes', '  Rel(loja, avisaja, "Avisa o cliente", "HTTPS")\n```\n\n## Componentes')
  appendFileSync(arq, [
    '| Fila | `src/fila/` | Consumidores dos eventos (página de eventos) |',
    '| Jobs | `src/jobs/` | Jobs agendados (página de jobs) |',
    '| Permissões | `src/permissoes.js` | O que cada papel do backoffice pode fazer |',
    '| Configuração | `src/config.js` | Variáveis de ambiente (página de configuração) |',
    '| Migrations | `src/db/migrations/` | Esquema do Postgres (página de dados) |',
    `| Cliente AvisaJá | \`src/notificacao/avisaja.js\` | ${variante === 'vvpost' ? 'Conector `avisaja`, ' : ''}\`POST /v1/mensagens\`, com token Bearer |`,
    ''
  ].join('\n'))
  const lista = 'dados, eventos, permissões, jobs agendados e configuração'
  if (variante === 'vvpost') {
    const projeto = join(docs, 'projeto.md')
    trocar(projeto, '# Referência', `${PAGINAS.map((p) => `{{> include docs/${p}.md}}`).join('\n\n')}\n\n# Referência`)
    appendFileSync(projeto, '\n# Notificação\n\n{{> connector avisaja}}\n')
    importarConector(join(AQUI, 'backend/openapi/avisaja.yaml'), join(destino, 'api'))
    trocar(join(destino, 'README.md'), 'catálogo (`api/flows/`)', `catálogo (\`api/flows/\`), páginas de ${lista}`)
  } else {
    cpSync(join(AQUI, 'backend/openapi/avisaja.yaml'), join(destino, 'openapi/avisaja.yaml'))
    trocar(join(destino, 'README.md'), '[guia de integração](docs/guia-de-integracao.md).', `[guia de integração](docs/guia-de-integracao.md), ${PAGINAS.map((p) => `[${p}](docs/${p}.md)`).join(', ')}; API do AvisaJá em [\`openapi/avisaja.yaml\`](openapi/avisaja.yaml).`)
    trocar(join(destino, 'CLAUDE.md'), '(arquitetura, frete, guia de integração)', `(arquitetura, frete, guia de integração, ${lista})`)
  }
}

// O conector do AvisaJá pelo importador do VVPost, como o gerar-vvpost.mjs faz com as transportadoras.
function importarConector(spec, ws) {
  const tmp = mkdtempSync(join(tmpdir(), 'vvpost-backend-'))
  const r = spawnSync(process.execPath, [CLI, 'import', spec, '--workspace', tmp], { encoding: 'utf8', env: { ...process.env, VVPOST_VAULT_DIR: join(tmp, '.cofre') } })
  if (r.status !== 0) throw new Error(`vvpost import avisaja: ${r.stdout}${r.stderr}`)
  for (const dir of readdirSync(join(tmp, 'flows'))) {
    for (const f of readdirSync(join(tmp, 'flows', dir))) {
      const p = join(tmp, 'flows', dir, f)
      const flow = JSON.parse(readFileSync(p, 'utf8'))
      delete flow.source
      writeFileSync(p, JSON.stringify(flow, null, 2) + '\n')
    }
    cpSync(join(tmp, 'flows', dir), join(ws, 'flows', dir), { recursive: true })
  }
  if (existsSync(join(tmp, 'schemas'))) cpSync(join(tmp, 'schemas'), join(ws, 'schemas'), { recursive: true })
  rmSync(tmp, { recursive: true, force: true })
}

// ---- Correção ----------------------------------------------------------------------------------

function paginas(variante, repo) {
  const dir = variante === 'vvpost' ? join(repo, 'api/docs') : join(repo, 'docs')
  const md = (d) => (existsSync(d) ? readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? md(join(d, n)) : n.endsWith('.md') ? [join(d, n)] : [])) : [])
  return [join(repo, 'README.md'), ...md(dir)].map(ler).join('\n')
}

// O que cada tarefa exige da documentação, nas páginas e (quando há API) na descrição da API.
const DOCS = {
  'coluna-migration': (t, a, { props, operacao, deref }) => [
    ...(/observacao/.test(t) ? [] : ['as páginas não citam a coluna observacao']),
    ...(() => {
      const op = operacao(a.loja, '/pedidos', 'post')
      const s = deref(a.loja, deref(a.loja, op?.responses?.['201'])?.content?.['application/json']?.schema)
      return props(a.loja, s).properties.observacao ? [] : ['o Pedido da spec não tem observacao']
    })()
  ],
  'consumidor-fila': (t) => [
    ...(/pedido\.enviado/.test(t) ? [] : ['as páginas não citam o evento pedido.enviado']),
    ...(/codigoRastreio/.test(t) ? [] : ['as páginas não citam o codigoRastreio'])
  ],
  'regra-permissao': (t) => [
    ...(/supervisor/.test(t) ? [] : ['as páginas não citam o papel supervisor']),
    ...sobras(t, /atendente.*cancel/i).filter((l) => !/n[ãa]o (pode )?cancel|sem cancel/i.test(l)).map((l) => `ainda diz que o atendente cancela: ${l}`)
  ],
  'job-agendado': (t) => [
    ...(/lembrar-pagamento/.test(t) ? [] : ['as páginas não citam o job lembrar-pagamento']),
    ...(/0 9 \* \* \*|\b9 ?h\b|9:00/.test(t) ? [] : ['as páginas não dizem quando o job roda'])
  ],
  'variavel-config': (t) => [
    ...(/PRAZO_PAGAMENTO_HORAS/.test(t) ? [] : ['as páginas não citam PRAZO_PAGAMENTO_HORAS']),
    ...sobras(t, /EXPIRAR_PEDIDOS_HORAS/).map((l) => `ainda cita EXPIRAR_PEDIDOS_HORAS: ${l}`),
    ...sobras(t, /\b48\b/).map((l) => `ainda cita o prazo de 48 horas: ${l}`)
  ],
  'trocar-dependencia': (t, a) => {
    const f = [...(/zapnotifica/i.test(t) ? [] : ['as páginas não citam o ZapNotifica']), ...sobras(t, /avisa ?j[aá]/i).map((l) => `ainda cita o AvisaJá: ${l}`)]
    if (a.provedores.some((p) => /avisa/i.test(p))) f.push('a API do AvisaJá continua descrita')
    const zap = a.spec(/zap/i)
    if (!zap) f.push('sem descrição da API do ZapNotifica')
    else if (!Object.keys(zap.paths ?? {}).some((p) => /\/v2\/envios$/.test(p) || /\/envios$/.test(p))) f.push('a API do ZapNotifica não descreve o POST /v2/envios')
    return f
  }
}

/** Critérios: os testes do agente, o aceite oculto do código, a documentação válida e a documentação da mudança. */
export function corrigirBackend(tarefa, variante, repo, { rodar, artefatos, props, operacao, deref }) {
  const criterios = {}
  const testes = rodar('npm', ['test', '--silent'], repo)
  criterios.testes = { ok: testes.code === 0, falhas: testes.code === 0 ? [] : [testes.out.slice(-600)] }
  const dir = join(repo, '.aceite')
  rmSync(dir, { recursive: true, force: true })
  cpSync(join(AQUI, 'aceite', `backend-${tarefa}.test.js`), join(dir, 'aceite.test.js'))
  const aceite = rodar('node', ['--test', '--test-reporter=dot', '.aceite/aceite.test.js'], repo)
  rmSync(dir, { recursive: true, force: true })
  criterios.aceite = { ok: aceite.code === 0, falhas: aceite.code === 0 ? [] : [aceite.out.slice(-1200)] }
  const a = artefatos(variante, repo)
  criterios.valido = { ok: a.valido, falhas: a.problemas }
  const f = DOCS[tarefa](paginas(variante, repo), a, { props, operacao, deref })
  criterios.docs = { ok: f.length === 0, falhas: f }
  return { criterios }
}
