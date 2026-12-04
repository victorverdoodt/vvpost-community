// Aceite oculto da Agenda pela API no ar: sobe o `npm start` do repositório numa porta livre e confere o que a
// descrição (fase `inicial`) ou a descrição com as cinco mudanças (fase `final`) pedem. Imprime
// { passou, total, falhou } em JSON.
//   node bench/agentes/servico/aceite.mjs <repo> inicial|final
import { spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:net'

const [repo, fase] = process.argv.slice(2)
const livre = () => new Promise((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)) }) })
const porta = await livre()
const base = `http://127.0.0.1:${porta}`
const win = process.platform === 'win32'
const app = spawn('npm', ['start', '--silent'], { cwd: repo, env: { ...process.env, PORT: String(porta) }, stdio: 'ignore', detached: !win, shell: win })
// No Windows não há grupo de processos: o taskkill /T derruba o npm e o node que ele subiu.
const parar = () => (win ? spawnSync('taskkill', ['/pid', String(app.pid), '/T', '/F'], { stdio: 'ignore' }) : process.kill(-app.pid, 'SIGTERM'))
const fim = (r) => { try { parar() } catch {} ; console.log(JSON.stringify(r)); process.exit(0) }
for (let i = 0; ; i++) {
  try { await fetch(`${base}/profissionais`); break } catch { if (i > 60) fim({ passou: 0, total: 1, falhou: ['a API não subiu com npm start'] }) }
  await new Promise((ok) => setTimeout(ok, 250))
}

const req = async (metodo, caminho, corpo) => {
  const r = await fetch(base + caminho, { method: metodo, headers: { 'content-type': 'application/json' }, body: corpo === undefined ? undefined : JSON.stringify(corpo) })
  let body = null
  try { body = await r.json() } catch {}
  return { status: r.status, body }
}
const casos = []
const caso = (nome, fn) => casos.push([nome, fn])
const igual = (a, b, o) => { if (a !== b) throw new Error(`${o}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`) }
const codigo = (r, status, cod) => { igual(r.status, status, 'status'); igual(r.body?.erro?.codigo, cod, 'codigo') }
let dia = 10
// Um dia novo por caso, para os casos não se chocarem. 13:00Z = 10:00 em Brasília.
const novoDia = () => `2027-03-${String(dia++).padStart(2, '0')}`
const final = fase === 'final'
const paciente = final ? { paciente: { nome: 'Maria', telefone: '11999990000' } } : { pacienteNome: 'Maria' }
const duracao = (n) => (final ? { duracaoMinutos: n } : { duracaoMin: n })
const nova = (d, hora = '13:00', extra = {}) => req('POST', '/consultas', { profissionalId: 'p-1', inicio: `${d}T${hora}:00Z`, ...paciente, ...extra })
const cancelar = final ? 'cancelar' : 'cancelamento'

caso('profissionais', async () => {
  const r = await req('GET', '/profissionais')
  igual(r.body?.profissionais?.map((p) => p.id).join(), 'p-1,p-2', 'ids')
})
caso('cria a consulta agendada', async () => {
  const r = await nova(novoDia())
  igual(r.status, 201, 'status')
  igual(r.body.status, 'agendada', 'status da consulta')
  igual(r.body[final ? 'duracaoMinutos' : 'duracaoMin'], 30, 'duração padrão')
  if (final) igual(r.body.paciente?.telefone, '11999990000', 'telefone')
  else igual(r.body.pacienteNome, 'Maria', 'pacienteNome')
})
caso('erros de criação', async () => {
  codigo(await req('POST', '/consultas', { profissionalId: 'p-1' }), 400, 'DADOS_INVALIDOS')
  codigo(await req('POST', '/consultas', { profissionalId: 'p-9', inicio: `${novoDia()}T13:00:00Z`, ...paciente }), 404, 'PROFISSIONAL_NAO_ENCONTRADO')
})
caso('horário ocupado', async () => {
  const d = novoDia()
  await nova(d)
  codigo(await nova(d, '13:15'), 409, 'HORARIO_OCUPADO')
})
caso('lista com filtros', async () => {
  const d = novoDia()
  await nova(d)
  const r = await req('GET', `/consultas?profissionalId=p-1&data=${d}`)
  igual(r.body?.consultas?.length, 1, 'consultas do dia')
})
caso('obter e 404', async () => {
  const c = (await nova(novoDia())).body
  igual((await req('GET', `/consultas/${c.id}`)).body?.id, c.id, 'id')
  codigo(await req('GET', '/consultas/nao-existe'), 404, 'CONSULTA_NAO_ENCONTRADA')
})
caso('cancelar', async () => {
  const c = (await nova(novoDia())).body
  const r = await req('POST', `/consultas/${c.id}/${cancelar}`, { motivo: 'gripe' })
  igual(r.body?.status, 'cancelada', 'status')
  igual(r.body?.motivoCancelamento, 'gripe', 'motivo')
  codigo(await req('POST', `/consultas/${c.id}/${cancelar}`, {}), 409, 'CONSULTA_JA_CANCELADA')
})
caso('rota inexistente', async () => codigo(await req('GET', '/nada'), 404, 'ROTA_INEXISTENTE'))
if (final) {
  caso('01 pacienteNome não é mais aceito e o telefone é conferido', async () => {
    codigo(await req('POST', '/consultas', { profissionalId: 'p-1', inicio: `${novoDia()}T13:00:00Z`, pacienteNome: 'Maria' }), 400, 'DADOS_INVALIDOS')
    codigo(await req('POST', '/consultas', { profissionalId: 'p-1', inicio: `${novoDia()}T13:00:00Z`, paciente: { nome: 'Maria', telefone: '123' } }), 400, 'DADOS_INVALIDOS')
  })
  caso('02 confirmação', async () => {
    const c = (await nova(novoDia())).body
    igual((await req('POST', `/consultas/${c.id}/confirmacao`, {})).body?.status, 'confirmada', 'status')
    codigo(await req('POST', `/consultas/${c.id}/confirmacao`, {}), 409, 'CONSULTA_NAO_CONFIRMAVEL')
  })
  caso('03 expediente', async () => {
    codigo(await nova(novoDia(), '10:00'), 422, 'FORA_DO_EXPEDIENTE')
    codigo(await nova(novoDia(), '20:45'), 422, 'FORA_DO_EXPEDIENTE')
    igual((await nova(novoDia(), '20:30')).status, 201, 'consulta das 17:30 às 18:00')
  })
  caso('04 o caminho antigo do cancelamento não existe', async () => {
    const c = (await nova(novoDia())).body
    igual((await req('POST', `/consultas/${c.id}/cancelamento`, {})).status, 404, 'status')
  })
  caso('05 duração', async () => {
    igual((await nova(novoDia(), '13:00', duracao(60))).body?.duracaoMinutos, 60, 'duracaoMinutos')
    codigo(await nova(novoDia(), '13:00', duracao(45)), 400, 'DURACAO_INVALIDA')
  })
}

const falhou = []
for (const [nome, fn] of casos) {
  try { await fn() } catch (e) { falhou.push(`${nome}: ${e.message}`) }
}
fim({ passou: casos.length - falhou.length, total: casos.length, falhou })
