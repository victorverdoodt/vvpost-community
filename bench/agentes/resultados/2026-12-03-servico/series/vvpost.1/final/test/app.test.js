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
  const r = await fetch(base + caminho, {
    method: metodo,
    headers: { 'content-type': 'application/json' },
    body: corpo === undefined ? undefined : typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
  });
  return { status: r.status, corpo: await r.json() };
}

const nova = (o = {}) => ({ profissionalId: 'p-1', paciente: { nome: 'Maria', telefone: '11987654321' }, inicio: '2030-01-10T10:00:00-03:00', ...o });

test('lista profissionais', async () => {
  const r = await chamar('GET', '/profissionais');
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo.profissionais.map((p) => p.id), ['p-1', 'p-2']);
});

test('agenda, detecta conflito, filtra e cancela', async () => {
  const a = await chamar('POST', '/consultas', nova());
  assert.equal(a.status, 201);
  assert.equal(a.corpo.duracaoMinutos, 30);
  assert.equal(a.corpo.status, 'agendada');
  assert.deepEqual(a.corpo.paciente, { nome: 'Maria', telefone: '11987654321' });

  assert.equal((await chamar('POST', '/consultas', nova({ inicio: '2030-01-10T10:29:00-03:00' }))).corpo.erro.codigo, 'HORARIO_OCUPADO');
  assert.equal((await chamar('POST', '/consultas', nova({ inicio: '2030-01-10T10:30:00-03:00' }))).status, 201);
  assert.equal((await chamar('POST', '/consultas', nova({ profissionalId: 'p-2' }))).status, 201);

  // 11:00 UTC = 08:00 em Brasília (o fuso do pedido não importa)
  await chamar('POST', '/consultas', nova({ inicio: '2030-01-10T11:00:00Z' }));
  const dia10 = await chamar('GET', '/consultas?data=2030-01-10&profissionalId=p-1');
  assert.equal(dia10.corpo.consultas.length, 3);
  assert.equal((await chamar('GET', '/consultas?data=2030-01-11')).corpo.consultas.length, 0);
  assert.equal((await chamar('GET', '/consultas?data=xx')).status, 400);

  assert.equal((await chamar('GET', `/consultas/${a.corpo.id}`)).corpo.id, a.corpo.id);
  const c = await chamar('POST', `/consultas/${a.corpo.id}/cancelar`, { motivo: 'doente' });
  assert.equal(c.corpo.status, 'cancelada');
  assert.equal(c.corpo.motivoCancelamento, 'doente');
  assert.equal((await chamar('POST', `/consultas/${a.corpo.id}/cancelar`)).corpo.erro.codigo, 'CONSULTA_JA_CANCELADA');
  assert.equal((await chamar('POST', '/consultas', nova())).status, 201); // horário liberado
});

test('confirmação', async () => {
  const a = await chamar('POST', '/consultas', nova({ inicio: '2031-02-10T10:00:00-03:00' }));
  const ok = await chamar('POST', `/consultas/${a.corpo.id}/confirmacao`);
  assert.equal(ok.status, 200);
  assert.equal(ok.corpo.status, 'confirmada');
  const dup = await chamar('POST', `/consultas/${a.corpo.id}/confirmacao`);
  assert.equal(dup.status, 409);
  assert.equal(dup.corpo.erro.codigo, 'CONSULTA_NAO_CONFIRMAVEL');
  await chamar('POST', `/consultas/${a.corpo.id}/cancelar`);
  assert.equal((await chamar('POST', `/consultas/${a.corpo.id}/confirmacao`)).corpo.erro.codigo, 'CONSULTA_NAO_CONFIRMAVEL');
  assert.equal((await chamar('POST', '/consultas/nao-existe/confirmacao')).status, 404);
});

test('erros', async () => {
  assert.equal((await chamar('POST', '/consultas', nova({ profissionalId: 'p-9' }))).corpo.erro.codigo, 'PROFISSIONAL_NAO_ENCONTRADO');
  for (const o of [{ inicio: '2030-01-10T10:00:00' }, { paciente: { nome: '', telefone: '11987654321' } }, { paciente: { nome: 'Maria' } }, { paciente: { nome: 'Maria', telefone: '123' } }, { paciente: { nome: 'Maria', telefone: '(11) 98765-4321' } }, { paciente: undefined }, { pacienteNome: 'Maria' }]) {
    const r = await chamar('POST', '/consultas', nova(o));
    assert.equal(r.status, 400);
    assert.equal(r.corpo.erro.codigo, 'DADOS_INVALIDOS');
  }
  for (const d of [0, 45, 61, -15, 30.5, '30', 'a', null]) {
    const r = await chamar('POST', '/consultas', nova({ duracaoMinutos: d }));
    assert.equal(r.status, 400);
    assert.equal(r.corpo.erro.codigo, 'DURACAO_INVALIDA');
  }
  assert.equal((await chamar('POST', '/consultas', '{ruim')).status, 400);
  assert.equal((await chamar('GET', '/consultas/nao-existe')).corpo.erro.codigo, 'CONSULTA_NAO_ENCONTRADA');
  assert.equal((await chamar('GET', '/xyz')).corpo.erro.codigo, 'ROTA_INEXISTENTE');
});

test('expediente: 08:00 às 18:00 em Brasília', async () => {
  const post = (o) => chamar('POST', '/consultas', nova({ profissionalId: 'p-2', ...o }));
  const cedo = await post({ inicio: '2032-03-10T07:59:00-03:00' });
  assert.equal(cedo.status, 422);
  assert.equal(cedo.corpo.erro.codigo, 'FORA_DO_EXPEDIENTE');
  assert.equal((await post({ inicio: '2032-03-10T17:31:00-03:00' })).status, 422);
  assert.equal((await post({ inicio: '2032-03-10T17:30:00-03:00', duracaoMinutos: 60 })).status, 422);
  assert.equal((await post({ inicio: '2032-03-10T22:30:00-03:00' })).status, 422);
  assert.equal((await post({ inicio: '2032-03-10T11:00:00Z' })).status, 201);
  assert.equal((await post({ inicio: '2032-03-10T17:30:00-03:00' })).status, 201);
});
