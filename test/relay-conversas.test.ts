import { it, expect } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ConversasExecucao, execucaoRelay } from '../src/main/relay/conversas'
import { RelayPedidos } from '../src/main/relay/pedidos'
import { RelayAgentes } from '../src/main/relay/agentes'

it('a execução 9 recebe a resposta sem contaminar a central, outro ambiente ou outra execução', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-thread-'))
  try {
    const arquivo = join(dir, 'fila.json')
    const queue = new RelayPedidos(arquivo)
    const threads = new ConversasExecucao(queue, dir)
    const agents = new RelayAgentes(null)
    const dots = agents.criar('Dots').agente.id
    const muse = agents.criar('Muse').agente.id
    agents.configurar(dots, 'Dots', ['api'], true)
    agents.configurar(muse, 'Muse', ['loja'], false)
    const raw = {relayThread:{execucao:9, repo:'loja', passo:'plan', criada:'2026-12-18', titulo:'C4'}}
    const job = execucaoRelay(raw, 'job:9', 'dev')!
    const view = {title:'Planejamento', messages:[{id:'plano', from:'Planner', text:'Esboço'}], actions:[{id:'aprovar',label:'Aprovar'}]}
    expect(execucaoRelay(raw,'job:8','dev')).toBeNull()
    expect(execucaoRelay({},'job:9','dev')).toBeNull()
    expect(threads.view('outra',job,view,false).compose).toBeUndefined()
    expect(threads.view('outra',job,view,true).compose?.to?.[0]?.value).toBe('relay')
    threads.enviar('api',job,view,'Detalhe o plano')
    const tela = () => threads.view('api',job,view,true)
    expect(tela().messages.at(-1)?.kind).toMatch(/Na fila/)
    expect(queue.proximo(undefined,{agents,identity:()=>dots})).toBeNull()
    const owner = {agents,identity:()=>muse}
    const primeiro = queue.proximo(undefined,owner)
    expect(primeiro).toMatchObject({thread:job, historico:[{de:'Planner',texto:'Esboço'}]})
    expect(tela().messages.at(-1)?.kind).toContain('Muse')
    queue.responder(1,{texto:'Analisando',final:false})
    threads.enviar('api',job,view,'Inclua os dados')
    expect(queue.proximo(1,owner)).toMatchObject({mensagens:[{texto:'Inclua os dados'}]})
    queue.responder(1,{texto:'Pronto',final:true})
    expect(tela().messages.filter(m => m.text === 'Pronto')).toHaveLength(1)
    expect(tela().messages.find(m=>m.text==='Inclua os dados')?.kind).toBe('Respondida por Muse')
    expect(tela().actions).toEqual(view.actions)
    for (const outro of [{...job,execucao:10},{...job,ambiente:'prod'},{...job,criada:'amanhã'}]) {
      expect(threads.view('api',outro,view,true).messages).toEqual(view.messages)
    }
    threads.enviar('api',job,view,'Qual formato?')
    queue.proximo(2,owner)
    queue.responder(2,{texto:'PDF?',final:true,pergunta:true,opcoes:[{id:'pdf',rotulo:'PDF'}]})
    const acao = tela().actions[0]!.id
    expect(() => threads.escolher('api',{...job,execucao:10},acao)).toThrow()
    threads.escolher('api',job,acao)
    expect(() => threads.escolher('api',job,acao)).toThrow()
    expect(queue.proximo(2,owner)).toMatchObject({mensagens:[{opcao:'pdf',texto:'PDF'}]})
    const novamente = new ConversasExecucao(new RelayPedidos(arquivo),dir)
    expect(novamente.view('api',job,view,false).messages).toEqual(tela().messages)
  } finally { rmSync(dir,{recursive:true,force:true}) }
})
