import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createApp } from '../src/app.js';

let server;
let base;

before(async () => {
  server = createServer(createApp());
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function chamar(metodo, caminho, corpo) {
  const res = await fetch(base + caminho, {
    method: metodo,
    headers: { 'Content-Type': 'application/json' },
    body: corpo === undefined ? undefined : typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
  });
  return { status: res.status, corpo: await res.json() };
}

const nova = (extra = {}) => ({
  profissionalId: 'p-1', paciente: { nome: 'Maria', telefone: '11987654321' }, inicio: '2030-01-10T10:00:00-03:00', ...extra,
});

test('lista os profissionais', async () => {
  const { status, corpo } = await chamar('GET', '/profissionais');
  assert.equal(status, 200);
  assert.deepEqual(corpo.profissionais.map((p) => p.id), ['p-1', 'p-2']);
});

test('agenda consulta com duração padrão e busca por id', async () => {
  const { status, corpo } = await chamar('POST', '/consultas', nova({ inicio: '2030-02-01T09:00:00-03:00' }));
  assert.equal(status, 201);
  assert.equal(corpo.duracaoMinutos, 30);
  assert.equal(corpo.status, 'agendada');
  const get = await chamar('GET', `/consultas/${corpo.id}`);
  assert.deepEqual(get.corpo, corpo);
});

test('valida os dados', async () => {
  const invalidos = [{ paciente: { nome: '', telefone: '11987654321' } },
    { paciente: { nome: 'Maria' } }, { paciente: { nome: 'Maria', telefone: '123456789' } },
    { paciente: { nome: 'Maria', telefone: '(11) 98765-4321' } },
    { paciente: { nome: 'Maria', telefone: '119876543210' } }, { paciente: 'Maria' },
    { pacienteNome: 'Maria' }, { inicio: '2030-01-10T10:00:00' }, { inicio: 'x' },
    { profissionalId: 1 }];
  for (const extra of invalidos) {
    const r = await chamar('POST', '/consultas', nova(extra));
    assert.equal(r.status, 400, JSON.stringify(extra));
    assert.equal(r.corpo.erro.codigo, 'DADOS_INVALIDOS');
  }
  for (const duracaoMinutos of [0, 1.5, 45, 90, '30', null]) {
    const r = await chamar('POST', '/consultas', nova({ duracaoMinutos }));
    assert.equal(r.status, 400, String(duracaoMinutos));
    assert.equal(r.corpo.erro.codigo, 'DURACAO_INVALIDA');
  }
  assert.equal((await chamar('POST', '/consultas', nova({ inicio: '2035-01-10T09:00:00-03:00', duracaoMinutos: 15 }))).status, 201);
  assert.equal((await chamar('POST', '/consultas', '{ruim')).status, 400);
});

test('profissional inexistente', async () => {
  const r = await chamar('POST', '/consultas', nova({ profissionalId: 'p-9' }));
  assert.equal(r.status, 404);
  assert.equal(r.corpo.erro.codigo, 'PROFISSIONAL_NAO_ENCONTRADO');
});

test('conflito de horário, com cancelamento liberando o horário', async () => {
  const primeira = nova({ profissionalId: 'p-2', inicio: '2030-03-01T10:00:00-03:00', duracaoMinutos: 60 });
  const a = await chamar('POST', '/consultas', primeira);
  assert.equal(a.status, 201);
  const sobrepoe = nova({ profissionalId: 'p-2', inicio: '2030-03-01T10:30:00-03:00' });
  const b = await chamar('POST', '/consultas', sobrepoe);
  assert.equal(b.status, 409);
  assert.equal(b.corpo.erro.codigo, 'HORARIO_OCUPADO');
  // encostar no fim não sobrepõe; outro profissional também não
  const encosta = nova({ profissionalId: 'p-2', inicio: '2030-03-01T14:00:00Z' });
  assert.equal((await chamar('POST', '/consultas', encosta)).status, 201);
  assert.equal((await chamar('POST', '/consultas', { ...sobrepoe, profissionalId: 'p-1' })).status, 201);
  await chamar('POST', `/consultas/${a.corpo.id}/cancelar`, {});
  assert.equal((await chamar('POST', '/consultas', sobrepoe)).status, 201);
});

test('filtra por profissional e por data em Brasília', async () => {
  const c = await chamar('POST', '/consultas', nova({ profissionalId: 'p-2', inicio: '2031-05-10T13:00:00Z' }));
  const dia10 = await chamar('GET', '/consultas?data=2031-05-10&profissionalId=p-2');
  assert.deepEqual(dia10.corpo.consultas.map((x) => x.id), [c.corpo.id]);
  assert.equal((await chamar('GET', '/consultas?data=2031-05-11')).corpo.consultas.length, 0);
  assert.equal((await chamar('GET', '/consultas?data=ontem')).status, 400);
});

test('rejeita consulta fora do expediente (08:00-18:00 em Brasília)', async () => {
  const fora = ['2034-01-10T07:30:00-03:00', '2034-01-10T17:45:00-03:00', '2034-01-10T18:00:00-03:00', '2034-01-10T22:00:00Z'];
  for (const inicio of fora) {
    const r = await chamar('POST', '/consultas', nova({ inicio }));
    assert.equal(r.status, 422, inicio);
    assert.equal(r.corpo.erro.codigo, 'FORA_DO_EXPEDIENTE');
  }
  const longa = await chamar('POST', '/consultas', nova({ inicio: '2034-01-10T17:30:00-03:00', duracaoMinutos: 60 }));
  assert.equal(longa.status, 422);
  assert.equal((await chamar('POST', '/consultas', nova({ inicio: '2034-01-10T08:00:00-03:00' }))).status, 201);
  assert.equal((await chamar('POST', '/consultas', nova({ inicio: '2034-01-10T17:30:00-03:00' }))).status, 201);
});

test('cancelamento', async () => {
  const c = await chamar('POST', '/consultas', nova({ inicio: '2032-01-01T10:00:00-03:00' }));
  const r = await chamar('POST', `/consultas/${c.corpo.id}/cancelar`, { motivo: 'viagem' });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.status, 'cancelada');
  assert.equal(r.corpo.motivoCancelamento, 'viagem');
  const de = await chamar('POST', `/consultas/${c.corpo.id}/cancelar`);
  assert.equal(de.status, 409);
  assert.equal(de.corpo.erro.codigo, 'CONSULTA_JA_CANCELADA');
  const nf = await chamar('POST', '/consultas/nada/cancelar');
  assert.equal(nf.corpo.erro.codigo, 'CONSULTA_NAO_ENCONTRADA');
});

test('confirmação', async () => {
  const c = await chamar('POST', '/consultas', nova({ inicio: '2033-01-01T10:00:00-03:00' }));
  const r = await chamar('POST', `/consultas/${c.corpo.id}/confirmacao`);
  assert.equal(r.status, 200);
  assert.equal(r.corpo.status, 'confirmada');
  const de = await chamar('POST', `/consultas/${c.corpo.id}/confirmacao`);
  assert.equal(de.status, 409);
  assert.equal(de.corpo.erro.codigo, 'CONSULTA_NAO_CONFIRMAVEL');
  const x = await chamar('POST', '/consultas', nova({ inicio: '2033-02-01T10:00:00-03:00' }));
  await chamar('POST', `/consultas/${x.corpo.id}/cancelar`);
  assert.equal((await chamar('POST', `/consultas/${x.corpo.id}/confirmacao`)).corpo.erro.codigo, 'CONSULTA_NAO_CONFIRMAVEL');
  assert.equal((await chamar('POST', '/consultas/nada/confirmacao')).corpo.erro.codigo, 'CONSULTA_NAO_ENCONTRADA');
});

test('consulta e rota inexistentes', async () => {
  assert.equal((await chamar('GET', '/consultas/nada')).corpo.erro.codigo, 'CONSULTA_NAO_ENCONTRADA');
  const r = await chamar('GET', '/xyz');
  assert.equal(r.status, 404);
  assert.equal(r.corpo.erro.codigo, 'ROTA_INEXISTENTE');
});
