// O mapa denso do projeto do VVPost para o braço `disco`: uma linha por conector, endpoint, schema, ambiente e página,
// num arquivo comum que qualquer agente lê com um Read, sem MCP. Só o que é derivado dos arquivos (nada escrito à
// mão); valores de variáveis secretas nunca entram, só o nome.
//   node bench/agentes/mapa.mjs <pasta do workspace> > MAPA.txt
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const lerJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')) } catch { return null } }
const arquivos = (dir, fim) => (existsSync(dir) ? readdirSync(dir).flatMap((n) => { const f = join(dir, n); return statSync(f).isDirectory() ? arquivos(f, fim) : n.endsWith(fim) ? [f] : [] }) : [])
const auth = (a) => (!a ? '' : a.type === 'bearer' ? `bearer ${a.token ?? ''}` : a.type === 'apiKey' || a.type === 'apikey' ? `apiKey ${a.in ?? 'header'} ${a.name ?? a.key ?? ''}=${a.value ?? ''}` : a.type)

export function mapa(ws) {
  ws = resolve(ws)
  const L = ['# Mapa do projeto do VVPost (gerado dos arquivos; não edite). Caminhos relativos a esta pasta.']
  const flows = arquivos(join(ws, 'flows'), '.flow.vvpost.json').map((f) => ({ f: relative(ws, f).replaceAll('\\', '/'), j: lerJson(f) })).filter((x) => x.j)
  const raiz = flows.filter((x) => !x.j.extends)
  L.push('', '## Conectores: id | nome | baseUrl | auth | arquivo')
  for (const { f, j } of raiz) L.push(`${j.id} | ${j.name ?? ''} | ${j.defaults?.baseUrl ?? ''} | ${auth(j.defaults?.auth)} | ${f}`)
  L.push('', '## Endpoints: id | MÉTODO caminho | respostas (status:schema) | arquivo')
  for (const { f, j } of flows.filter((x) => x.j.extends)) {
    const req = j.nodes?.find((n) => n.type === 'request')?.request ?? {}
    const resp = (j.examples ?? []).map((e) => `${e.status}${e.schema?.$ref ? ':' + String(e.schema.$ref).replace(/^schema:/, '') : ''}`).join(',')
    L.push(`${j.id} | ${req.method ?? ''} ${req.url ?? ''} | ${resp} | ${f}`)
  }
  const schemas = arquivos(join(ws, 'schemas'), '.schema.json').map((f) => relative(join(ws, 'schemas'), f).replace(/\.schema\.json$/, '').replaceAll('\\', '/'))
  L.push('', `## Schemas (schemas/<nome>.schema.json): ${schemas.join(', ')}`)
  L.push('', '## Ambientes: id | variáveis (* = secreta, valor só no cofre)')
  for (const f of arquivos(join(ws, 'environments'), '.env.json')) {
    const j = lerJson(f)
    if (j) L.push(`${j.id} | ${Object.entries(j.variables ?? {}).map(([k, v]) => `${k}${v?.isSecret ? '*' : ''}`).join(', ')} | ${relative(ws, f).replaceAll('\\', '/')}`)
  }
  L.push('', '## Páginas: arquivo | título | seções')
  for (const f of arquivos(join(ws, 'docs'), '.md')) {
    const t = readFileSync(f, 'utf8')
    const titulo = t.match(/^# (.+)$/m)?.[1] ?? ''
    const secoes = [...t.matchAll(/^## (.+)$/gm)].map((m) => m[1]).join('; ')
    L.push(`${relative(ws, f).replaceAll('\\', '/')} | ${titulo} | ${secoes}`)
  }
  return L.join('\n') + '\n'
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.stdout.write(mapa(process.argv[2] ?? '.'))
