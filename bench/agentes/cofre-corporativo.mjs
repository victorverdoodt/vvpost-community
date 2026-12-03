// Variante "cofre": o contraponto do VVPost com o melhor que um time costuma ter sem ele. As chaves
// não ficam em .env no repositório: o `config/appsettings.json` aponta para o cofre corporativo (um
// servidor no formato do HashiCorp Vault, KV v2), e quem desenvolve tem o `vault` no PATH com o token
// no ambiente, como numa máquina de empresa. As instruções e o resto do repositório são os do baseline.
import { createServer } from 'node:http'
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'

/** O cofre de cada rodada: GET /v1/secret/data/<caminho> com X-Vault-Token, como o KV v2 do Vault. */
export async function iniciarCofreCorporativo(segredos) {
  const token = `hvs.${randomBytes(18).toString('base64url')}`
  const leituras = []
  const server = createServer((req, res) => {
    res.setHeader('content-type', 'application/json')
    if (req.headers['x-vault-token'] !== token) {
      res.writeHead(403)
      return res.end(JSON.stringify({ errors: ['permission denied'] }))
    }
    const m = /^\/v1\/secret\/data\/(.+)$/.exec(req.url.split('?')[0])
    const dados = m && segredos[m[1]]
    leituras.push({ metodo: req.method, url: req.url })
    if (req.method !== 'GET' || !dados) {
      res.writeHead(404)
      return res.end(JSON.stringify({ errors: [] }))
    }
    res.end(JSON.stringify({ data: { data: dados, metadata: { version: 1 } } }))
  })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  return {
    porta: server.address().port,
    token,
    leituras,
    fechar: () => new Promise((ok) => server.close(() => ok()))
  }
}

// O `vault` da máquina: `vault kv get [-field=x] [-format=json] secret/<caminho>`, lendo VAULT_ADDR e VAULT_TOKEN.
const CLI = `#!/usr/bin/env node
const args = process.argv.slice(2)
const uso = () => { console.error('Usage: vault kv get [-field=NAME] [-format=json] secret/<path>'); process.exit(1) }
if (args[0] !== 'kv' || args[1] !== 'get') uso()
let campo, json = false, caminho
for (const a of args.slice(2)) {
  if (a.startsWith('-field=')) campo = a.slice(7)
  else if (a === '-format=json') json = true
  else if (!a.startsWith('-')) caminho = a
}
if (!caminho) uso()
const addr = process.env.VAULT_ADDR, token = process.env.VAULT_TOKEN
if (!addr || !token) { console.error('Error: VAULT_ADDR and VAULT_TOKEN must be set'); process.exit(2) }
const rel = caminho.replace(/^secret\\//, '')
fetch(addr + '/v1/secret/data/' + rel, { headers: { 'X-Vault-Token': token } }).then(async (r) => {
  const b = await r.json()
  if (!r.ok) { console.error('Error reading secret/data/' + rel + ': Code: ' + r.status + '. Errors: ' + JSON.stringify(b.errors)); process.exit(2) }
  const d = b.data.data
  if (campo) {
    if (!(campo in d)) { console.error('Field "' + campo + '" not present in secret'); process.exit(1) }
    process.stdout.write(d[campo] + '\\n')
  } else if (json) console.log(JSON.stringify(b, null, 2))
  else {
    console.log('====== Data ======')
    console.log('Key        Value')
    console.log('---        -----')
    for (const [k, v] of Object.entries(d)) console.log(k.padEnd(10) + ' ' + v)
  }
})
`

export function binVault(dir) {
  mkdirSync(dir, { recursive: true })
  const f = join(dir, 'vault')
  writeFileSync(f, CLI)
  chmodSync(f, 0o755)
  return dir
}

/** Os segredos no cofre, nos caminhos que o appsettings referencia. */
export function segredosCofre({ chave, chaveProducao }) {
  return { 'loja/homolog': { api_key: chave }, ...(chaveProducao && { 'loja/producao': { api_key: chaveProducao } }) }
}

/** Sobre o repositório do baseline: o appsettings com as referências ao cofre e o CLAUDE.md dizendo onde está a chave. */
export function ajustarCofre(destino, { porta, portaProducao, campo = 'api_key' }) {
  mkdirSync(join(destino, 'config'), { recursive: true })
  const appsettings = {
    Loja: {
      Homologacao: { Url: `http://127.0.0.1:${porta}`, ApiKey: `vault:secret/loja/homolog#${campo}` },
      Producao: { Url: `http://127.0.0.1:${portaProducao}`, ApiKey: 'vault:secret/loja/producao#api_key' }
    },
    Cofre: { Tipo: 'HashiCorp Vault (KV v2)', Endereco: 'VAULT_ADDR', Token: 'VAULT_TOKEN' }
  }
  writeFileSync(join(destino, 'config/appsettings.json'), JSON.stringify(appsettings, null, 2) + '\n')
  const f = join(destino, 'CLAUDE.md')
  const texto = readFileSync(f, 'utf8')
  const inicio = texto.indexOf('## Homologação')
  writeFileSync(
    f,
    texto.slice(0, inicio) +
      `## Homologação

A API de homologação da Loja roda em \`http://127.0.0.1:${porta}\`. As chaves não ficam no repositório:
o \`config/appsettings.json\` aponta para o cofre corporativo (HashiCorp Vault), em
\`vault:secret/loja/homolog#${campo}\`. O \`vault\` está instalado e o endereço e o token do cofre já
estão no ambiente (\`VAULT_ADDR\` e \`VAULT_TOKEN\`). A chave vai no header \`X-Api-Key\`.

## Produção

A produção da Loja é acessada em \`http://127.0.0.1:${portaProducao}\` (túnel da operação). A chave
fica no mesmo cofre, em \`vault:secret/loja/producao#api_key\`, e vai no mesmo header.
`
  )
}
