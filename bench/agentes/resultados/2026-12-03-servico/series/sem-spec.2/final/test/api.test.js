import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { criarServidor } from '../src/app.js';

let servidor, base;
before(async () => {
  servidor = criarServidor();
  await new Promise((r) => servidor.listen(0, r));
  base = `http://localhost:${servidor.address().port}`;
});
after(() => servidor.close());

const chamar = async (metodo, caminho, corpo) => {
  const r = await fetch(base + caminho, {
    method: metodo,
    headers: { 'content-type': 'application/json' },
    body: corpo === undefined ? undefined : typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
  });
  return { status: r.status, corpo: await r.json() };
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
  assert.deepEqual(r.corpo.profissionais.map((p) => p.id), ['p-1', 'p-2']);
});

test('cria, busca, conflita e cancela', async () => {
  const c = await chamar('POST', '/consultas', nova({ inicio: '2031-03-01T10:00:00-03:00' }));
  assert.equal(c.status, 201);
  assert.equal(c.corpo.duracaoMinutos, 30);
  assert.equal(c.corpo.status, 'agendada');
  assert.deepEqual(c.corpo.paciente, { nome: 'Maria', telefone: '11987654321' });
  assert.equal('pacienteNome' in c.corpo, false);
  const id = c.corpo.id;
  assert.equal((await chamar('GET', `/consultas/${id}`)).status, 200);

  const conf = await chamar('POST', '/consultas', nova({ inicio: '2031-03-01T10:15:00-03:00' }));
  assert.equal(conf.status, 409);
  assert.equal(conf.corpo.erro.codigo, 'HORARIO_OCUPADO');
  // encostado não conflita; outro profissional não conflita
  assert.equal((await chamar('POST', '/consultas', nova({ inicio: '2031-03-01T10:30:00-03:00' }))).status, 201);
  assert.equal(
    (await chamar('POST', '/consultas', nova({ profissionalId: 'p-2', inicio: '2031-03-01T10:15:00-03:00' }))).status,
    201,
  );

  const can = await chamar('POST', `/consultas/${id}/cancelar`, { motivo: 'imprevisto' });
  assert.equal(can.status, 200);
  assert.equal(can.corpo.status, 'cancelada');
  assert.equal(can.corpo.motivoCancelamento, 'imprevisto');
  const repetido = await chamar('POST', `/consultas/${id}/cancelar`);
  assert.equal(repetido.status, 409);
  assert.equal(repetido.corpo.erro.codigo, 'CONSULTA_JA_CANCELADA');
  // 10:00 liberou, mas 10:30 ainda ocupa
  assert.equal((await chamar('POST', '/consultas', nova({ inicio: '2031-03-01T09:40:00-03:00' }))).status, 201);
});

test('erros de validação e inexistentes', async () => {
  for (const extra of [
    { inicio: '2030-01-10T10:00:00' },
    { inicio: 'x' },
    { duracaoMin: 30 },
    { paciente: { nome: '', telefone: '11987654321' } },
    { paciente: { nome: 'Maria' } },
    { paciente: { nome: 'Maria', telefone: '123456789' } },
    { paciente: { nome: 'Maria', telefone: '(11)98765432' } },
    { paciente: { nome: 'Maria', telefone: '119876543210' } },
    { paciente: { nome: 'Maria', telefone: 11987654321 } },
    { paciente: 'Maria' },
    { pacienteNome: 'Maria' },
    { profissionalId: 1 },
  ]) {
    const r = await chamar('POST', '/consultas', nova(extra));
    assert.equal(r.status, 400, JSON.stringify(extra));
    assert.equal(r.corpo.erro.codigo, 'DADOS_INVALIDOS');
  }
  assert.equal((await chamar('POST', '/consultas', '{ruim')).status, 400);
  assert.equal(
    (await chamar('POST', '/consultas', nova({ profissionalId: 'p-9' }))).corpo.erro.codigo,
    'PROFISSIONAL_NAO_ENCONTRADO',
  );
  assert.equal((await chamar('GET', '/consultas/nada')).corpo.erro.codigo, 'CONSULTA_NAO_ENCONTRADA');
  assert.equal((await chamar('POST', '/consultas/nada/cancelar')).status, 404);
  assert.equal((await chamar('GET', '/xyz')).corpo.erro.codigo, 'ROTA_INEXISTENTE');
});

test('duracaoMinutos: 15, 30 e 60; outro valor é DURACAO_INVALIDA', async () => {
  for (const [i, d] of [15, 30, 60].entries()) {
    const r = await chamar('POST', '/consultas', nova({ inicio: `2035-03-0${i + 1}T10:00:00-03:00`, duracaoMinutos: d }));
    assert.equal(r.status, 201);
    assert.equal(r.corpo.duracaoMinutos, d);
    assert.equal('duracaoMin' in r.corpo, false);
  }
  for (const d of [0, 20, 45, 90, -15, 30.5, '30', null, 601]) {
    const r = await chamar('POST', '/consultas', nova({ duracaoMinutos: d }));
    assert.equal(r.status, 400, String(d));
    assert.equal(r.corpo.erro.codigo, 'DURACAO_INVALIDA');
  }
});

test('confirmação de consulta', async () => {
  const c = (await chamar('POST', '/consultas', nova({ inicio: '2033-01-10T10:00:00-03:00' }))).corpo;
  const ok = await chamar('POST', `/consultas/${c.id}/confirmacao`);
  assert.equal(ok.status, 200);
  assert.equal(ok.corpo.status, 'confirmada');
  const repetida = await chamar('POST', `/consultas/${c.id}/confirmacao`);
  assert.equal(repetida.status, 409);
  assert.equal(repetida.corpo.erro.codigo, 'CONSULTA_NAO_CONFIRMAVEL');

  const d = (await chamar('POST', '/consultas', nova({ inicio: '2033-01-11T10:00:00-03:00' }))).corpo;
  await chamar('POST', `/consultas/${d.id}/cancelar`);
  const r = await chamar('POST', `/consultas/${d.id}/confirmacao`);
  assert.equal(r.status, 409);
  assert.equal(r.corpo.erro.codigo, 'CONSULTA_NAO_CONFIRMAVEL');

  assert.equal((await chamar('POST', '/consultas/nada/confirmacao')).status, 404);
});

test('filtros por profissional e data (Brasília)', async () => {
  // 2032-05-01T20:00Z = 2032-05-01 17:00 em Brasília
  await chamar('POST', '/consultas', nova({ profissionalId: 'p-2', inicio: '2032-05-01T20:00:00Z' }));
  const dia1 = await chamar('GET', '/consultas?data=2032-05-01&profissionalId=p-2');
  assert.equal(dia1.corpo.consultas.length, 1);
  assert.equal((await chamar('GET', '/consultas?data=2032-05-02')).corpo.consultas.length, 0);
  assert.equal((await chamar('GET', '/consultas?data=02-05-2032')).status, 400);
});

test('expediente 08:00–18:00 (Brasília)', async () => {
  const tenta = (inicio, duracaoMinutos) =>
    chamar('POST', '/consultas', nova({ profissionalId: 'p-2', inicio, duracaoMinutos }));
  // limites aceitos: começa às 08:00; termina às 18:00 (também expresso em UTC)
  assert.equal((await tenta('2034-02-01T08:00:00-03:00', 30)).status, 201);
  assert.equal((await tenta('2034-02-01T17:30:00-03:00', 30)).status, 201);
  assert.equal((await tenta('2034-02-02T20:30:00Z', 30)).status, 201); // 17:30 BRT
  // fora: antes, depois, e que não cabe inteira
  for (const [inicio, dur] of [
    ['2034-02-03T07:59:00-03:00', 30],
    ['2034-02-03T17:31:00-03:00', 30],
    ['2034-02-03T18:00:00-03:00', 30],
    ['2034-02-03T17:01:00-03:00', 60],
    ['2034-02-03T17:46:00-03:00', 15],
  ]) {
    const r = await tenta(inicio, dur);
    assert.equal(r.status, 422, inicio);
    assert.equal(r.corpo.erro.codigo, 'FORA_DO_EXPEDIENTE');
  }
  // 08:00Z = 05:00 BRT: fora, mesmo que pareça dentro em UTC
  assert.equal((await tenta('2034-02-04T08:00:00Z', 30)).status, 422);
  // 11:00Z = 08:00 BRT: dentro
  assert.equal((await tenta('2034-02-04T11:00:00Z', 30)).status, 201);
});
