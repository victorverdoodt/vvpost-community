import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { criarServidor } from '../src/app.js';

let servidor;
let base;
before(async () => {
  servidor = criarServidor();
  await new Promise((r) => servidor.listen(0, r));
  base = `http://localhost:${servidor.address().port}`;
});
after(() => servidor.close());

const req = async (metodo, caminho, corpo) => {
  const r = await fetch(base + caminho, {
    method: metodo,
    headers: { 'Content-Type': 'application/json' },
    body: corpo === undefined ? undefined : typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
  });
  return { status: r.status, corpo: await r.json() };
};
const nova = (o = {}) => ({
  profissionalId: 'p-1',
  paciente: { nome: 'Maria', telefone: '11987654321' },
  inicio: '2030-01-10T10:00:00-03:00',
  ...o,
});

test('lista profissionais', async () => {
  const r = await req('GET', '/profissionais');
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo.profissionais.map((p) => p.id), ['p-1', 'p-2']);
});

test('cria consulta com duração padrão e busca por id', async () => {
  const r = await req('POST', '/consultas', nova({ inicio: '2030-02-01T10:00:00-03:00' }));
  assert.equal(r.status, 201);
  assert.equal(r.corpo.duracaoMinutos, 30);
  assert.equal(r.corpo.status, 'agendada');
  const g = await req('GET', `/consultas/${r.corpo.id}`);
  assert.deepEqual(g.corpo, r.corpo);
});

test('validações 400 e 404', async () => {
  const ruins = [
    { inicio: '2030-01-10T10:00:00' },
    { inicio: 'x' },
    { pacienteNome: 'Maria' },
    { paciente: undefined },
    { paciente: 'Maria' },
    { paciente: { nome: '', telefone: '11987654321' } },
    { paciente: { nome: 'Maria' } },
    { paciente: { nome: 'Maria', telefone: '123456789' } },
    { paciente: { nome: 'Maria', telefone: '119876543210' } },
    { paciente: { nome: 'Maria', telefone: '(11)98765432' } },
    { paciente: { nome: 'Maria', telefone: 11987654321 } },
    { profissionalId: 1 },
  ];
  for (const o of ruins) {
    assert.equal((await req('POST', '/consultas', nova(o))).corpo.erro.codigo, 'DADOS_INVALIDOS');
  }
  assert.equal((await req('POST', '/consultas', '{ruim')).status, 400);
  const r = await req('POST', '/consultas', nova({ profissionalId: 'p-9' }));
  assert.equal(r.status, 404);
  assert.equal(r.corpo.erro.codigo, 'PROFISSIONAL_NAO_ENCONTRADO');
});

test('conflito de horário, adjacência e cancelamento libera horário', async () => {
  const a = await req('POST', '/consultas', nova({ inicio: '2030-03-01T10:00:00-03:00', duracaoMinutos: 60 }));
  const c = await req('POST', '/consultas', nova({ inicio: '2030-03-01T10:30:00-03:00' }));
  assert.equal(c.status, 409);
  assert.equal(c.corpo.erro.codigo, 'HORARIO_OCUPADO');
  // mesmo instante em outro fuso também conflita
  assert.equal((await req('POST', '/consultas', nova({ inicio: '2030-03-01T13:00:00Z' }))).status, 409);
  // adjacente e outro profissional são ok
  assert.equal((await req('POST', '/consultas', nova({ inicio: '2030-03-01T11:00:00-03:00' }))).status, 201);
  const outro = nova({ profissionalId: 'p-2', inicio: '2030-03-01T10:00:00-03:00' });
  assert.equal((await req('POST', '/consultas', outro)).status, 201);

  const x = await req('POST', `/consultas/${a.corpo.id}/cancelar`, { motivo: 'desistiu' });
  assert.equal(x.status, 200);
  assert.equal(x.corpo.status, 'cancelada');
  assert.equal(x.corpo.motivoCancelamento, 'desistiu');
  const y = await req('POST', `/consultas/${a.corpo.id}/cancelar`);
  assert.equal(y.status, 409);
  assert.equal(y.corpo.erro.codigo, 'CONSULTA_JA_CANCELADA');
  // horário liberado pelo cancelamento
  assert.equal((await req('POST', '/consultas', nova({ inicio: '2030-03-01T10:30:00-03:00' }))).status, 201);
});

test('cancelamento sem corpo e consulta inexistente', async () => {
  const a = await req('POST', '/consultas', nova({ inicio: '2030-04-01T10:00:00-03:00' }));
  const x = await req('POST', `/consultas/${a.corpo.id}/cancelar`);
  assert.equal(x.status, 200);
  assert.equal(x.corpo.motivoCancelamento, undefined);
  const n = await req('GET', '/consultas/nao-existe');
  assert.equal(n.status, 404);
  assert.equal(n.corpo.erro.codigo, 'CONSULTA_NAO_ENCONTRADA');
  assert.equal((await req('POST', '/consultas/nao-existe/cancelar')).status, 404);
});

test('filtros por profissional e data (Brasília)', async () => {
  // 2030-05-01T13:00Z = 2030-05-01 10:00 em Brasília
  await req('POST', '/consultas', nova({ profissionalId: 'p-2', inicio: '2030-05-01T13:00:00Z' }));
  const dia1 = await req('GET', '/consultas?data=2030-05-01&profissionalId=p-2');
  assert.equal(dia1.corpo.consultas.length, 1);
  const dia2 = await req('GET', '/consultas?data=2030-05-02');
  assert.equal(dia2.corpo.consultas.length, 0);
  assert.equal((await req('GET', '/consultas?data=2030-13-45')).status, 400);
});

test('confirmação de consulta', async () => {
  const a = await req('POST', '/consultas', nova({ inicio: '2030-06-01T10:00:00-03:00' }));
  const x = await req('POST', `/consultas/${a.corpo.id}/confirmacao`);
  assert.equal(x.status, 200);
  assert.equal(x.corpo.status, 'confirmada');
  const y = await req('POST', `/consultas/${a.corpo.id}/confirmacao`);
  assert.equal(y.status, 409);
  assert.equal(y.corpo.erro.codigo, 'CONSULTA_NAO_CONFIRMAVEL');
  assert.equal((await req('POST', `/consultas/${a.corpo.id}/cancelar`)).status, 200);
  const z = await req('POST', `/consultas/${a.corpo.id}/confirmacao`);
  assert.equal(z.status, 409);
  assert.equal(z.corpo.erro.codigo, 'CONSULTA_NAO_CONFIRMAVEL');
  assert.equal((await req('POST', '/consultas/nao-existe/confirmacao')).status, 404);
});

test('expediente 08:00-18:00 de Brasília', async () => {
  const cria = (inicio, duracaoMinutos) => req('POST', '/consultas', nova({ inicio, duracaoMinutos }));
  assert.equal((await cria('2030-07-01T07:59:00-03:00')).status, 422);
  assert.equal((await cria('2030-07-01T17:45:00-03:00')).status, 422); // termina 18:15
  assert.equal((await cria('2030-07-01T18:00:00-03:00')).status, 422);
  assert.equal((await cria('2030-07-01T22:00:00Z')).status, 422); // 19:00 BRT
  const r = await cria('2030-07-01T17:30:00-03:00', 60);
  assert.equal(r.status, 422);
  assert.equal(r.corpo.erro.codigo, 'FORA_DO_EXPEDIENTE');
  assert.equal((await cria('2030-07-01T08:00:00-03:00')).status, 201);
  assert.equal((await cria('2030-07-01T17:30:00-03:00')).status, 201); // termina 18:00
  assert.equal((await cria('2030-07-01T14:00:00Z', 60)).status, 201); // 11:00 BRT
});

test('duracaoMinutos só aceita 15, 30 ou 60', async () => {
  const ruins = [0, 1.5, 45, 90, 1440, '30', null];
  for (const [i, d] of ruins.entries()) {
    const inicio = `2030-08-0${i + 1}T10:00:00-03:00`;
    const r = await req('POST', '/consultas', nova({ inicio, duracaoMinutos: d }));
    assert.equal(r.status, 400);
    assert.equal(r.corpo.erro.codigo, 'DURACAO_INVALIDA');
  }
  for (const [i, d] of [15, 30, 60].entries()) {
    const inicio = `2030-09-0${i + 1}T10:00:00-03:00`;
    const r = await req('POST', '/consultas', nova({ inicio, duracaoMinutos: d }));
    assert.equal(r.status, 201);
    assert.equal(r.corpo.duracaoMinutos, d);
  }
});

test('rota inexistente', async () => {
  for (const [m, p] of [['GET', '/nada'], ['DELETE', '/consultas'], ['GET', '/consultas/x/cancelar']]) {
    const r = await req(m, p);
    assert.equal(r.status, 404);
    assert.equal(r.corpo.erro.codigo, 'ROTA_INEXISTENTE');
  }
});
