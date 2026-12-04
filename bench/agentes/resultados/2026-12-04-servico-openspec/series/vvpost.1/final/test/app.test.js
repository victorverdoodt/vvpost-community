import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { criarApp } from '../src/app.js';

let servidor;
let base;
before(async () => {
  servidor = criarApp();
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${servidor.address().port}`;
});
after(() => servidor.close());

async function chamar(metodo, caminho, corpo) {
  const res = await fetch(base + caminho, {
    method: metodo,
    headers: { 'content-type': 'application/json' },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
  return { status: res.status, corpo: await res.json() };
}

const nova = (extra = {}) => ({ profissionalId: 'p-1', paciente: { nome: 'Maria', telefone: '11987654321' }, inicio: '2026-03-10T10:00:00-03:00', ...extra });

test('lista profissionais', async () => {
  const r = await chamar('GET', '/profissionais');
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo.profissionais.map((p) => p.id), ['p-1', 'p-2']);
});

test('cria, busca e filtra consultas', async () => {
  const r = await chamar('POST', '/consultas', nova());
  assert.equal(r.status, 201);
  assert.equal(r.corpo.duracaoMinutos, 30);
  assert.equal(r.corpo.status, 'agendada');
  assert.deepEqual(r.corpo.paciente, { nome: 'Maria', telefone: '11987654321' });
  assert.equal(r.corpo.pacienteNome, undefined);
  assert.deepEqual(await chamar('GET', `/consultas/${r.corpo.id}`), { status: 200, corpo: r.corpo });
  const lista = await chamar('GET', '/consultas?profissionalId=p-1&data=2026-03-10');
  assert.ok(lista.corpo.consultas.some((c) => c.id === r.corpo.id));
  assert.equal((await chamar('GET', '/consultas?data=2026-03-11')).corpo.consultas.length, 0);
  assert.equal((await chamar('GET', '/consultas?profissionalId=p-2')).corpo.consultas.length, 0);
});

test('data usa o horário de Brasília', async () => {
  await chamar('POST', '/consultas', nova({ profissionalId: 'p-2', inicio: '2026-04-01T20:30:00Z' })); // 17:30 em Brasília (o expediente impede cruzar o dia UTC)
  assert.equal((await chamar('GET', '/consultas?profissionalId=p-2&data=2026-04-01')).corpo.consultas.length, 1);
  assert.equal((await chamar('GET', '/consultas?profissionalId=p-2&data=2026-04-02')).corpo.consultas.length, 0);
});

test('expediente: 08:00 às 18:00 de Brasília, consulta inteira dentro', async () => {
  const foraDoExpediente = async (extra) => {
    const r = await chamar('POST', '/consultas', nova(extra));
    assert.equal(r.status, 422);
    assert.equal(r.corpo.erro.codigo, 'FORA_DO_EXPEDIENTE');
  };
  await foraDoExpediente({ inicio: '2026-07-10T07:59:00-03:00' });
  await foraDoExpediente({ inicio: '2026-07-10T17:45:00-03:00' });
  await foraDoExpediente({ inicio: '2026-07-10T18:00:00-03:00' });
  await foraDoExpediente({ inicio: '2026-07-10T09:00:00Z' }); // 06:00 em Brasília
  await foraDoExpediente({ inicio: '2026-07-10T17:30:00-03:00', duracaoMinutos: 60 });
  assert.equal((await chamar('POST', '/consultas', nova({ inicio: '2026-07-10T08:00:00-03:00' }))).status, 201);
  assert.equal((await chamar('POST', '/consultas', nova({ inicio: '2026-07-10T17:30:00-03:00' }))).status, 201);
  assert.equal((await chamar('POST', '/consultas', nova({ inicio: '2026-07-10T20:00:00Z', profissionalId: 'p-2' }))).status, 201); // 17:00 em Brasília
});

test('validações', async () => {
  const invalidos = [{ inicio: '2026-03-10T10:00:00' }, { inicio: 'x' },{ paciente: { nome: '', telefone: '11987654321' } }, { paciente: { nome: 'Maria' } },
    { paciente: { nome: 'Maria', telefone: '123456789' } }, { paciente: { nome: 'Maria', telefone: '(11) 98765-4321' } },
    { paciente: { nome: 'Maria', telefone: '119876543210' } }, { paciente: undefined }, { pacienteNome: 'Maria' }, { profissionalId: undefined }];
  for (const extra of invalidos) {
    const r = await chamar('POST', '/consultas', nova(extra));
    assert.equal(r.status, 400);
    assert.equal(r.corpo.erro.codigo, 'DADOS_INVALIDOS');
  }
  for (const duracaoMinutos of [0, 20, 61, 90, '30', 30.5, null]) {
    const d = await chamar('POST', '/consultas', nova({ duracaoMinutos }));
    assert.equal(d.status, 400);
    assert.equal(d.corpo.erro.codigo, 'DURACAO_INVALIDA');
  }
  for (const duracaoMinutos of [15, 60]) {
    const d = await chamar('POST', '/consultas', nova({ inicio: `2026-08-${duracaoMinutos === 15 ? '10' : '11'}T10:00:00-03:00`, duracaoMinutos }));
    assert.equal(d.status, 201);
    assert.equal(d.corpo.duracaoMinutos, duracaoMinutos);
  }
  assert.equal((await chamar('GET', '/consultas?data=2026-13-40')).status, 400);
  const r = await chamar('POST', '/consultas', nova({ profissionalId: 'p-9' }));
  assert.equal(r.status, 404);
  assert.equal(r.corpo.erro.codigo, 'PROFISSIONAL_NAO_ENCONTRADO');
});

test('conflito de horário e cancelamento libera o horário', async () => {
  const primeira = nova({ inicio: '2026-05-10T09:00:00-03:00', duracaoMinutos: 60 });
  const a = await chamar('POST', '/consultas', primeira);
  const b = await chamar('POST', '/consultas', nova({ inicio: '2026-05-10T09:30:00-03:00' }));
  assert.equal(b.status, 409);
  assert.equal(b.corpo.erro.codigo, 'HORARIO_OCUPADO');
  assert.equal((await chamar('POST', '/consultas', nova({ inicio: '2026-05-10T10:00:00-03:00' }))).status, 201);
  assert.equal((await chamar('POST', '/consultas', nova({ profissionalId: 'p-2', inicio: primeira.inicio }))).status, 201);
  const c = await chamar('POST', `/consultas/${a.corpo.id}/cancelar`, { motivo: 'Imprevisto' });
  assert.equal(c.status, 200);
  assert.equal(c.corpo.status, 'cancelada');
  assert.equal(c.corpo.motivoCancelamento, 'Imprevisto');
  const d = await chamar('POST', `/consultas/${a.corpo.id}/cancelar`, {});
  assert.equal(d.status, 409);
  assert.equal(d.corpo.erro.codigo, 'CONSULTA_JA_CANCELADA');
  assert.equal((await chamar('POST', '/consultas', nova({ inicio: '2026-05-10T09:30:00-03:00' }))).status, 201);
});

test('confirma consulta agendada; outros status dão 409', async () => {
  const a = await chamar('POST', '/consultas', nova({ inicio: '2026-06-10T09:00:00-03:00' }));
  const r = await chamar('POST', `/consultas/${a.corpo.id}/confirmacao`);
  assert.equal(r.status, 200);
  assert.equal(r.corpo.status, 'confirmada');
  const again = await chamar('POST', `/consultas/${a.corpo.id}/confirmacao`);
  assert.equal(again.status, 409);
  assert.equal(again.corpo.erro.codigo, 'CONSULTA_NAO_CONFIRMAVEL');
  const b = await chamar('POST', '/consultas', nova({ inicio: '2026-06-11T09:00:00-03:00' }));
  await chamar('POST', `/consultas/${b.corpo.id}/cancelar`);
  assert.equal((await chamar('POST', `/consultas/${b.corpo.id}/confirmacao`)).corpo.erro.codigo, 'CONSULTA_NAO_CONFIRMAVEL');
  assert.equal((await chamar('POST', '/consultas/nope/confirmacao')).status, 404);
});

test('não encontrada e rota inexistente', async () => {
  assert.equal((await chamar('GET', '/consultas/nope')).corpo.erro.codigo, 'CONSULTA_NAO_ENCONTRADA');
  assert.equal((await chamar('POST', '/consultas/nope/cancelar')).status, 404);
  const r = await chamar('GET', '/xyz');
  assert.equal(r.status, 404);
  assert.equal(r.corpo.erro.codigo, 'ROTA_INEXISTENTE');
});
