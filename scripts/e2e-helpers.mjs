// Ajuda dos E2E: o conector como o workspace o dá, esteja ele num .connector.vvpost.json ou
// em fluxos (um fluxo-base e um fluxo de requisição por endpoint). Lê pelo pacote do CLI
// (out/main/cli.js), que exporta cada conector com endpoints e cenários, sem segredo.
import { execFileSync } from 'node:child_process'
import { createDecipheriv, createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const cliJs = join(dirname(fileURLToPath(import.meta.url)), '..', 'out/main/cli.js')

/** Os conectores do workspace, pelo id. */
export function connectorsOf(workspace) {
  const bundle = JSON.parse(execFileSync(process.execPath, [cliJs, 'export', '--workspace', workspace, '--out', '-'], { encoding: 'utf8' }))
  return Object.fromEntries((bundle.connectors ?? []).map((c) => [c.id, c]))
}

/** Um conector do workspace; falha se não existir. */
export function connectorOf(workspace, id) {
  const connector = connectorsOf(workspace)[id]
  if (!connector) throw new Error(`conector "${id}" não está no workspace ${workspace}`)
  return connector
}

/**
 * O cofre local de uma pasta (@vvpost/core/vault), aberto aqui com a chave em arquivo que os E2E
 * usam (scripts/e2e-all.mjs: VVPOST_VAULT_DIR e VVPOST_VAULT_KEYSTORE=file). Lê o formato por
 * fora do app, para o teste conferir o que ficou gravado.
 */
export function readVault(workspace) {
  const dir = process.env.VVPOST_VAULT_DIR
  if (!dir) throw new Error('VVPOST_VAULT_DIR não definido: rode pelo npm run test:e2e')
  // O nativo, como o fs.promises.realpath do cofre: no Windows expande o caminho curto (RUNNER~1).
  const id = createHash('sha256').update(realpathSync.native(workspace)).digest('hex').slice(0, 32)
  const file = join(dir, `${id}.vault.json`)
  if (!existsSync(file)) return {}
  const doc = JSON.parse(readFileSync(file, 'utf8'))
  const key = Buffer.from(readFileSync(join(dir, 'vault.key'), 'utf8').trim(), 'base64')
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(doc.iv, 'base64'))
  decipher.setAuthTag(Buffer.from(doc.tag, 'base64'))
  decipher.setAAD(Buffer.from(`vvpost-vault:${doc.dir}`))
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(doc.data, 'base64')), decipher.final()]).toString('utf8'))
}

/**
 * Abre (ou fecha) o explorador e espera a árvore. Sem escolha gravada, o app decide pela largura da
 * janela, e só relê essa decisão quando o workspace carrega: se o teste aumenta a janela antes disso,
 * o explorador abre sozinho nesse momento, que no runner do Windows chega segundos depois da janela.
 * Olhar a árvore e apertar Ctrl+Shift+E corria com essa abertura (o atalho fechava o que acabara de
 * abrir). Aqui: espera o workspace carregado (a barra de status mostra o Git), lê o estado no botão
 * da barra lateral (aria-pressed) e só clica se precisar; o clique grava a escolha, e nada mais muda.
 */
export async function setExplorer(win, open = true, L = (pt) => pt) {
  await win.getByText(new RegExp(`^Git: (?!${L('sem workspace')})`)).waitFor()
  const modules = L('Módulos')
  const explorer = L('Explorador')
  const button = win.getByRole('navigation', { name: modules }).getByRole('button', { name: explorer, exact: true })
  if ((await button.getAttribute('aria-pressed')) !== String(open)) await button.click()
  await win.locator(`nav[aria-label="${modules}"] button[aria-label="${explorer}"][aria-pressed="${open}"]`).waitFor()
  await win.getByRole('tree', { name: L('Arquivos do projeto') }).waitFor({ state: open ? 'visible' : 'hidden' })
}

/**
 * Clica e espera o efeito, num lugar que ainda se preenche (o explorador logo depois de abrir: catálogo, arquivos e Git
 * chegam em leituras separadas, segundos depois no runner do Windows). Uma seção que chega entre o apertar e o soltar do
 * mouse empurra o alvo: o soltar cai em outra linha e o clique se perde sem erro, porque o Playwright só confere o alvo
 * no apertar. Só clica de novo quando o alvo mudou de lugar durante o clique; parado e sem efeito, falha como antes.
 */
export async function clickUntil(target, effect, timeout = 10_000) {
  for (let attempt = 1; ; attempt++) {
    const before = await target.boundingBox()
    await target.click()
    const after = await target.boundingBox()
    const moved = !before || !after || before.x !== after.x || before.y !== after.y
    if (!moved || attempt === 5) return effect.waitFor({ timeout })
    try {
      return await effect.waitFor({ timeout: 2_000 })
    } catch {
      // o alvo andou e o efeito não veio: o clique caiu fora dele (a menos que o efeito tenha chegado agora)
      if (await effect.isVisible()) return
    }
  }
}

/**
 * Os textos da interface no idioma de um script que dirige o app (capturas e GIFs dos docs): em
 * português devolve o próprio texto; em inglês, o do catálogo do build (out/renderer, o chunk en-*.js),
 * e falha se o texto não tiver inglês, para o script não procurar um botão que não existe.
 */
export async function uiText(locale) {
  if (locale !== 'en') return (pt) => pt
  const assets = join(dirname(fileURLToPath(import.meta.url)), '..', 'out/renderer/assets')
  const chunk = readdirSync(assets).find((f) => /^en-[\w-]+\.js$/.test(f))
  if (!chunk) throw new Error('sem o catálogo inglês em out/renderer: rode npm run build antes')
  const catalog = (await import(pathToFileURL(join(assets, chunk)).href)).default
  return (pt) => {
    const en = catalog[pt]
    if (typeof en !== 'string') throw new Error(`"${pt}" não tem inglês no catálogo`)
    return en
  }
}

/**
 * O projeto de demonstração no idioma das capturas: examples/demo-workspace (português) ou
 * examples/demo-workspace-en (o mesmo projeto em inglês, com os mesmos ids). Devolve a pasta e os
 * nomes de arquivo, endpoint, fluxo e cenário que os scripts de captura procuram na tela.
 */
export function demoWorkspace(locale) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..')
  if (locale === 'en') {
    return {
      dir: join(root, 'examples/demo-workspace-en'),
      guide: 'integration-guide.md',
      project: 'project.md',
      diagram: 'charge.mmd',
      createCharge: 'Create charge',
      pixFlow: 'PIX charge',
      pixCustomer: 'Customer',
      pixCharge: 'Charge',
      failingScenario: 'Card declined (fails on purpose)',
      errorsHeading: '## Common errors',
      getChargeHeading: '## Get a charge'
    }
  }
  return {
    dir: join(root, 'examples/demo-workspace'),
    guide: 'guia-de-integracao.md',
    project: 'projeto.md',
    diagram: 'cobranca.mmd',
    createCharge: 'Criar cobrança',
    pixFlow: 'Cobrança PIX',
    pixCustomer: 'Cliente',
    pixCharge: 'Cobranca',
    failingScenario: 'Cartão recusado (falha de propósito)',
    errorsHeading: '## Erros comuns',
    getChargeHeading: '## Consultar uma cobrança'
  }
}
