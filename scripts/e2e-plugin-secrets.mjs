#!/usr/bin/env node
// Teste ponta a ponta de vvpost.secrets numa página de plugin (contributes.pages[].secrets) no app real (build de
// produção em out/): list() devolve os nomes dos segredos do ambiente sem valor; seal() abre a confirmação no VVPost, com
// o segredo, o ambiente e a impressão da chave do destinatário; Cancelar rejeita com CANCELLED; confirmar devolve só o
// envelope, que a página manda pelo conector e o servidor abre com a chave privada do "worker". O valor nunca aparece na
// página. Uma página sem secrets no manifesto não tem vvpost.secrets.
// Uso: npm run build && node scripts/e2e-plugin-secrets.mjs   (Linux sem display: xvfb-run -a)
import assert from 'node:assert/strict'
import { createDecipheriv, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const electronBin = createRequire(import.meta.url)('electron')
const VALUE = ['sk', 'ant', 'e2e', 'cofre', '7Hq2'].join('-')

// O "worker": um par X25519, como o keygen do seal.mjs do VVBuilder.
const worker = generateKeyPairSync('x25519')
const workerPublic = worker.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64')
const open = (s) => {
  const ssDh = diffieHellman({ privateKey: worker.privateKey, publicKey: createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b656e032100', 'hex'), Buffer.from(s.epk, 'base64')]), format: 'der', type: 'spki' }) })
  const key = Buffer.from(hkdfSync('sha256', ssDh, Buffer.alloc(0), Buffer.from(`vvbuilder-handoff|${s.epk}|${workerPublic}`), 32))
  const d = createDecipheriv('aes-256-gcm', key, Buffer.from(s.iv, 'base64'))
  d.setAuthTag(Buffer.from(s.tag, 'base64'))
  return JSON.parse(Buffer.concat([d.update(Buffer.from(s.data, 'base64')), d.final()]).toString('utf8'))
}

const received = []
const server = createServer((req, res) => {
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', () => {
    res.setHeader('content-type', 'application/json')
    if (req.method === 'PUT' && req.url.startsWith('/api/agent-keys/')) {
      received.push({ url: req.url, body: JSON.parse(body) })
      return res.end('{"ok":true}')
    }
    res.statusCode = 404
    res.end('{}')
  })
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}`

const put = (dir, path, data) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true })
  writeFileSync(join(dir, path), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
}
const workspace = mkdtempSync(join(tmpdir(), 'vvpost-plugin-secrets-ws-'))
put(workspace, 'connectors/vvbuilder.connector.vvpost.json', { id: 'vvbuilder', name: 'VVBuilder', version: '1.0.0', config: { baseUrl: '{{BASE_URL}}' }, endpoints: [] })
put(workspace, 'environments/dev.env.json', {
  id: 'dev',
  name: 'Dev',
  variables: {
    BASE_URL: { type: 'string', value: base },
    CHAVE_IA: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true },
    SEM_VALOR: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true }
  }
})
// O arquivo antigo de segredos migra sozinho para o cofre local na primeira leitura.
put(workspace, '.vvpost/secrets.local.json', { dev: { CHAVE_IA: VALUE } })
execFileSync(process.execPath, [join(root, 'out/main/cli.js'), 'migrate', '--obk', '--workspace', workspace], { stdio: 'pipe' })

const userData = mkdtempSync(join(tmpdir(), 'vvpost-e2e-'))
writeFileSync(join(userData, 'workspace.json'), JSON.stringify({ dir: workspace }))
const page = (id, title, secrets) => ({ id, title, file: 'ui/pagina.html', connector: 'vvbuilder', ...(secrets && { secrets: { seal: true } }) })
put(userData, 'plugins/acme-cofre/vvpost-plugin.json', {
  id: 'acme-cofre',
  name: 'Cofre de exemplo',
  version: '1.0.0',
  main: 'index.js',
  apiVersion: 1,
  contributes: { pages: [page('chaves', 'Chaves Acme', true), page('sem', 'Sem cofre', false)] }
})
put(userData, 'plugins/acme-cofre/index.js', 'module.exports = { pages: {} }')
put(
  userData,
  'plugins/acme-cofre/ui/pagina.html',
  `<!doctype html><html><body><h1>Cofre</h1><p id="lista"></p><p id="cancelado"></p><p id="enviado"></p>
<button id="cifrar">Cifrar</button><button id="cancelar">Cancelar envio</button>
<script>
const out = (id, text) => { document.getElementById(id).textContent = text }
const recipients = [{ id: 'worker-e2e', publicKey: ${JSON.stringify(workerPublic)} }]
if (!vvpost.secrets || !vvpost.context().secrets) out('lista', 'sem vvpost.secrets')
else vvpost.secrets.list().then((r) => out('lista', 'lista ' + r.environment + ' ' + r.secrets.map((s) => s.name + ':' + s.configured).join(',')), (e) => out('lista', 'erro ' + e.message))
document.getElementById('cancelar').onclick = () => vvpost.secrets.seal({ name: 'CHAVE_IA', as: 'ANTHROPIC_API_KEY@cliente:acme', recipients }).then(() => out('cancelado', 'passou'), (e) => out('cancelado', 'cancelado ' + e.code))
document.getElementById('cifrar').onclick = async () => {
  try {
    const r = await vvpost.secrets.seal({ name: 'CHAVE_IA', as: 'ANTHROPIC_API_KEY@cliente:acme', recipients })
    const put = await vvpost.request({ method: 'PUT', url: '/api/agent-keys/' + encodeURIComponent(r.as), body: { sealed: r.sealed } })
    out('enviado', 'enviado ' + put.status + ' ' + Object.keys(r.sealed).join(',') + ' v' + r.sealed['worker-e2e'].v + ' ' + JSON.stringify(r))
  } catch (e) { out('enviado', 'erro ' + e.code + ' ' + e.message) }
}
</script></body></html>`
)

const app = await _electron.launch({
  executablePath: electronBin,
  args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--user-data-dir=${userData}`, root]
})
try {
  const win = await app.firstWindow()
  const errors = []
  win.on('pageerror', (e) => errors.push(e.message))
  const modules = win.getByRole('navigation', { name: 'Módulos' })
  await modules.getByRole('button', { name: 'Chaves Acme' }).click()
  const frame = win.frameLocator('iframe[title="Página Chaves Acme do plugin Cofre de exemplo"]')
  await frame.getByText('lista Dev CHAVE_IA:true,SEM_VALOR:false').waitFor({ timeout: 30_000 })

  // Cancelar: nada sai, e a página recebe CANCELLED.
  await frame.getByRole('button', { name: 'Cancelar envio' }).click()
  const dialog = win.getByRole('dialog', { name: 'Entregar um segredo cifrado à página Chaves Acme?' })
  await dialog.waitFor({ timeout: 30_000 })
  const text = await dialog.textContent()
  assert.match(text, /plugin Cofre de exemplo pede o segredo CHAVE_IA do ambiente Dev, cifrado como ANTHROPIC_API_KEY@cliente:acme/)
  assert.match(text, /worker-e2e \([0-9a-f]{4}(:[0-9a-f]{4}){3}\)/)
  assert.ok(!text.includes(VALUE), 'o valor apareceu na confirmação')
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  await frame.getByText('cancelado CANCELLED').waitFor({ timeout: 30_000 })
  assert.equal(received.length, 0)

  // Confirmar: a página recebe só o envelope e o manda pelo conector; o "worker" abre e lê { as: valor }.
  await frame.getByRole('button', { name: 'Cifrar', exact: true }).click()
  if (process.env.VVPOST_E2E_SHOTS) await win.screenshot({ path: join(process.env.VVPOST_E2E_SHOTS, 'segredo-cifrado-confirmacao.png') })
  await dialog.getByRole('button', { name: 'Cifrar e entregar' }).click()
  await frame.getByText('enviado 200 worker-e2e v1', { exact: false }).waitFor({ timeout: 30_000 })
  const shown = await frame.locator('#enviado').textContent()
  assert.ok(!shown.includes(VALUE), 'o valor chegou à página')
  assert.equal(received.length, 1)
  assert.equal(decodeURIComponent(received[0].url), '/api/agent-keys/ANTHROPIC_API_KEY@cliente:acme')
  assert.deepEqual(open(received[0].body.sealed['worker-e2e']), { 'ANTHROPIC_API_KEY@cliente:acme': VALUE })

  // A página sem secrets no manifesto não tem a permissão.
  await modules.getByRole('button', { name: 'Sem cofre' }).click()
  await win.frameLocator('iframe[title="Página Sem cofre do plugin Cofre de exemplo"]').getByText('sem vvpost.secrets').waitFor({ timeout: 30_000 })
  assert.deepEqual(errors, [])
  console.log('e2e plugin-secrets: ok (envelope aberto pelo worker, valor fora da página)')
} finally {
  await app.close()
  server.close()
  rmSync(userData, { recursive: true, force: true })
  rmSync(workspace, { recursive: true, force: true })
}
