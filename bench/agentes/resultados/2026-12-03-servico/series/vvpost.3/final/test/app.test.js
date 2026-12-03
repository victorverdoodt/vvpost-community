import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { criarApp } from '../src/app.js';

let server, base;
before(async () => {
  server = criarApp();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const chamar = async (metodo, caminho, body) => {
  const r = await fetch(base + caminho, {
    method: metodo,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, body: await r.json() };
};
const nova = (extra = {}) => ({
  profissionalId: 'p-1',
  paciente: { nome: 'Maria', telefone: '11987654321' },
  inicio: '2030-01-10T10:00:00-03:00',
  ...extra,
});

test('lista profissionais', async () => {
  const r = await chamar('GET', '/profissionais');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.profissionais.map((p) => p.id), ['p-1', 'p-2']);
});

test('cria, busca, filtra e cancela consulta', async () => {
  const c = await chamar('POST', '/consultas', nova());
  assert.equal(c.status, 201);
  assert.equal(c.body.duracaoMinutos, 30);
  assert.equal(c.body.status, 'agendada');
  assert.deepEqual(c.body.paciente, { nome: 'Maria', telefone: '11987654321' });
  assert.equal(c.body.pacienteNome, undefined);
  assert.equal((await chamar('GET', `/consultas/${c.body.id}`)).body.id, c.body.id);
  const f = await chamar('GET', '/consultas?profissionalId=p-1&data=2030-01-10');
  assert.ok(f.body.consultas.some((x) => x.id === c.body.id));
  const outro = await chamar('GET', '/consultas?data=2030-01-11');
  assert.equal(outro.body.consultas.length, 0);
  const x = await chamar('POST', `/consultas/${c.body.id}/cancelar`, { motivo: 'viagem' });
  assert.equal(x.body.status, 'cancelada');
  assert.equal(x.body.motivoCancelamento, 'viagem');
  const y = await chamar('POST', `/consultas/${c.body.id}/cancelar`);
  assert.equal(y.status, 409);
  assert.equal(y.body.erro.codigo, 'CONSULTA_JA_CANCELADA');
});

test('data filtra pelo dia de Brasília', async () => {
  const c = await chamar('POST', '/consultas', nova({ profissionalId: 'p-2', inicio: '2031-03-05T08:00:00-03:00' }));
  const r = await chamar('GET', '/consultas?profissionalId=p-2&data=2031-03-05');
  assert.equal(r.body.consultas[0].id, c.body.id);
});

test('conflito de horário e liberação após cancelamento', async () => {
  const a = await chamar('POST', '/consultas', nova({ inicio: '2032-01-10T13:00:00Z', duracaoMinutos: 60 }));
  const b = await chamar('POST', '/consultas', nova({ inicio: '2032-01-10T13:30:00Z' }));
  assert.equal(b.status, 409);
  assert.equal(b.body.erro.codigo, 'HORARIO_OCUPADO');
  const adj = await chamar('POST', '/consultas', nova({ inicio: '2032-01-10T14:00:00Z' }));
  assert.equal(adj.status, 201);
  await chamar('POST', `/consultas/${a.body.id}/cancelar`);
  assert.equal((await chamar('POST', '/consultas', nova({ inicio: '2032-01-10T13:30:00Z' }))).status, 201);
});

test('erros', async () => {
  assert.equal((await chamar('POST', '/consultas', nova({ inicio: '2030-01-10T10:00:00' }))).body.erro.codigo, 'DADOS_INVALIDOS');
  for (const duracaoMinutos of [0, 10, 45, 90, -30, 30.5, '30', null]) {
    const r = await chamar('POST', '/consultas', nova({ duracaoMinutos }));
    assert.equal(r.status, 400, String(duracaoMinutos));
    assert.equal(r.body.erro.codigo, 'DURACAO_INVALIDA');
  }
  for (const duracaoMinutos of [15, 60]) {
    const r = await chamar('POST', '/consultas', nova({ profissionalId: 'p-2', inicio: `2036-0${duracaoMinutos === 15 ? 1 : 2}-10T10:00:00-03:00`, duracaoMinutos }));
    assert.equal(r.status, 201);
    assert.equal(r.body.duracaoMinutos, duracaoMinutos);
  }
  const invalidos = [
    undefined,
    'Maria',
    { nome: '', telefone: '1133334444' },
    { nome: 'Maria' },
    { nome: 'Maria', telefone: '123' },
    { nome: 'Maria', telefone: '(11) 98765-4321' },
    { nome: 'Maria', telefone: '119876543210' },
    { nome: 'Maria', telefone: 11987654321 },
  ];
  for (const paciente of invalidos) {
    const r = await chamar('POST', '/consultas', nova({ paciente }));
    assert.equal(r.status, 400);
    assert.equal(r.body.erro.codigo, 'DADOS_INVALIDOS');
  }
  const antigo = await chamar('POST', '/consultas', nova({ pacienteNome: 'Maria' }));
  assert.equal(antigo.status, 400);
  assert.equal(antigo.body.erro.codigo, 'DADOS_INVALIDOS');
  assert.equal((await chamar('POST', '/consultas', nova({ profissionalId: 'p-9' }))).body.erro.codigo, 'PROFISSIONAL_NAO_ENCONTRADO');
  assert.equal((await chamar('GET', '/consultas/nao-existe')).body.erro.codigo, 'CONSULTA_NAO_ENCONTRADA');
  assert.equal((await chamar('GET', '/consultas?data=x')).status, 400);
  const r = await chamar('GET', '/nada');
  assert.equal(r.status, 404);
  assert.equal(r.body.erro.codigo, 'ROTA_INEXISTENTE');
});

test('expediente: 08:00 às 18:00 em Brasília', async () => {
  const caso = (inicio, duracaoMinutos) => chamar('POST', '/consultas', nova({ profissionalId: 'p-2', inicio, duracaoMinutos }));
  for (const [inicio, d] of [
    ['2034-01-10T07:59:00-03:00'],
    ['2034-01-10T17:45:00-03:00', 30],
    ['2034-01-10T18:00:00-03:00'],
    ['2034-01-10T22:00:00-03:00'],
    ['2034-01-10T10:00:00Z'],
    ['2034-01-12T17:15:00-03:00', 60],
  ]) {
    const r = await caso(inicio, d);
    assert.equal(r.status, 422, inicio);
    assert.equal(r.body.erro.codigo, 'FORA_DO_EXPEDIENTE');
  }
  assert.equal((await caso('2034-01-10T08:00:00-03:00', 30)).status, 201);
  assert.equal((await caso('2034-01-10T17:30:00-03:00', 30)).status, 201);
  assert.equal((await caso('2034-01-11T11:00:00Z', 30)).status, 201);
});

test('confirmação de consulta', async () => {
  const c = await chamar('POST', '/consultas', nova({ inicio: '2033-01-10T13:00:00Z' }));
  const ok = await chamar('POST', `/consultas/${c.body.id}/confirmacao`);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.status, 'confirmada');
  const outra = await chamar('POST', `/consultas/${c.body.id}/confirmacao`);
  assert.equal(outra.status, 409);
  assert.equal(outra.body.erro.codigo, 'CONSULTA_NAO_CONFIRMAVEL');
  const d = await chamar('POST', '/consultas', nova({ inicio: '2033-01-11T13:00:00Z' }));
  await chamar('POST', `/consultas/${d.body.id}/cancelar`);
  const canc = await chamar('POST', `/consultas/${d.body.id}/confirmacao`);
  assert.equal(canc.body.erro.codigo, 'CONSULTA_NAO_CONFIRMAVEL');
  assert.equal((await chamar('POST', '/consultas/nao-existe/confirmacao')).status, 404);
});
