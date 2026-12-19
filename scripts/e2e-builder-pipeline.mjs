import { chromium } from 'playwright-core'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({channel:'msedge', headless:true})
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(4000)
  page.on('pageerror', e => console.error(e.message))
  await page.evaluate(() => {
    const config = { versao:'1', ferramentas:{todos:{bloquear:['plugin:art/banned']}}, visual:{},
      etapas:['plan','code','fix'].map(etapa=>({etapa})),
      plugins:[{plugin:'art', ferramentas:[{ferramenta:'draw'},{ferramenta:'banned'}]}] }
    let pending = [{id:4,job_id:2,key:'code',title:'Teste',visual:{aprovar:true}}]
    window.vvpost = {
      onContext: cb => cb({route:'esteira'}),
      request: async ({method,url,body}) => {
        let data
        if (url === '/api/state') data = {repos:['demo','other'],agents:[{id:'codex'}]}
        else if (url.includes('pendentes')) {
          if (method==='POST' && body.aprovar && url.endsWith('/4?repo=demo')) pending=[]
          data = pending
        } else if (method==='GET') data = config
        else {
          if (!url.includes('simular')) Object.assign(config,structuredClone(body))
          data = {versao:'2'}
        }
        return {status:200,body:'ok',json:()=>structuredClone(data)}
      }
    }
    window.saved = config
  })
  await page.setContent(readFileSync(process.argv[2],'utf8'))
  const click = name => page.getByRole('button',{name,exact:true}).click()
  await click('Aprovar')
  assert.equal(await page.getByLabel('banned').isDisabled(), true)
  await page.getByLabel('draw').check()
  await click('+ Exigir draw')
  await page.getByLabel('Argumentos de art/draw').fill('--out\nhello world.png')
  await page.getByLabel('Pedir minha aprovação').check()
  await page.getByLabel('Arquivo obrigatório').fill('hello world.png')
  await page.getByLabel('Agente',{exact:true}).selectOption('codex')
  await click('Validar')
  assert.deepEqual(await page.evaluate(()=>saved.visual),{})
  await click('Salvar')
  await page.getByText('Salvo em demo').waitFor()
  await page.evaluate(()=>mostrar('esteira'))
  assert.equal(await page.getByLabel('Argumentos de art/draw').inputValue(),'--out\nhello world.png')
  assert.deepEqual(await page.evaluate(()=>saved.ferramentas), {todos:{bloquear:['plugin:art/banned']},code:{permitir:['plugin:art/draw']}})
  await page.evaluate(()=>{ saved.plugins=[]; return mostrar('esteira') })
  await page.getByText('Indisponível nos workers online').waitFor()
  await page.getByRole('checkbox',{name:'plugin:art/draw · offline'}).click()
  await click('Salvar')
  assert.equal(await page.evaluate(()=>saved.visual.code.executar),undefined)
  console.log('Editor visual OK')
} finally { await browser.close() }
