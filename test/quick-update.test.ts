import { expect, it } from 'vitest'
import { quickUpdate } from '../src/renderer/src/modules/extensions/quickUpdate'

const origin = { kind: 'catalog', registry: 'https://example.org/index', repository: 'https://example.org/plugin' }
const signature = { status: 'trusted', publicKey: 'author-key', fingerprintPq: 'pq' }
const permissions = { network: [], connectorCredentials: false, summary: [] }
const item = { id: 'plugin', source: { url: origin.registry }, repository: origin.repository, latest: '1.10.0', installed: '1.9.0', installedFromHere: true }
const plugin = { id: item.id, source: 'user', origin, version: item.installed, permissions, signature }
const preview = { origin, signature, plugin: { ...plugin, version: item.latest }, replaces: plugin.version, problems: [], canInstall: true }
function check(changes = {}, listing = {}) {
  return quickUpdate(...[{ ...item, ...listing }, plugin, { ...preview, ...changes }] as unknown as Parameters<typeof quickUpdate>)
}
it('a atualização verificada da mesma fonte não pede outro clique', () => {
  expect(check()).toBe(true)
})
it('mantém a revisão para mudança de acesso, assinatura, versão ou origem', () => {
  expect(check({signature:{...signature, status:'unsigned'}})).toBe(false)
  expect(check({signature:{...signature, publicKey:'another'}})).toBe(false)
  expect(check({signature:{...signature, fingerprintPq:undefined}})).toBe(false)
  expect(check({origin:{...origin, registry:'https://other.example'}})).toBe(false)
  expect(check({plugin:{...preview.plugin,permissions:{...permissions,connectorCredentials:true}}})).toBe(false)
  expect(check({plugin:{...preview.plugin,permissions:{...permissions,network:['example.org']}}})).toBe(false)
  expect(check({plugin:{...preview.plugin,version:'1.8.0'}},{latest:'1.8.0'})).toBe(false)
  expect(check({conflicts:['other']})).toBe(false)
  expect(check({canInstall:false})).toBe(false)
  expect(check({replaces:undefined})).toBe(false)
})
