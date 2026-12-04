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

const chamar = async (metodo, caminho, corpo) => {
  const res = await fetch(base + caminho, {
    method: metodo,
    headers: { 'Content-Type': 'application/json' },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
  return { status: res.status, corpo: await res.json() };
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

test('cria consulta com duração padrão', async () => {
  const r = await chamar('POST', '/consultas', nova({ inicio: '2030-02-01T10:00:00-03:00' }));
  assert.equal(r.status, 201);
  assert.equal(r.corpo.duracaoMinutos, 30);
  assert.equal(r.corpo.status, 'agendada');
});

test('só aceita duração de 15, 30 ou 60 minutos', async () => {
  for (const duracaoMinutos of [0, 10, 45, 90, '30', null, 15.5]) {
    const r = await chamar('POST', '/consultas', nova({ duracaoMinutos }));
    assert.equal(r.status, 400, String(duracaoMinutos));
    assert.equal(r.corpo.erro.codigo, 'DURACAO_INVALIDA');
  }
  for (const [i, duracaoMinutos] of [15, 60].entries()) {
    const r = await chamar('POST', '/consultas', nova({ inicio: `2030-08-0${i + 1}T10:00:00-03:00`, duracaoMinutos }));
    assert.equal(r.status, 201);
    assert.equal(r.corpo.duracaoMinutos, duracaoMinutos);
  }
});

test('valida dados e profissional', async () => {
  const semFuso = await chamar('POST', '/consultas', nova({ inicio: '2030-02-01T10:00:00' }));
  assert.equal(semFuso.corpo.erro.codigo, 'DADOS_INVALIDOS');
  assert.equal((await chamar('POST', '/consultas', nova({ duracaoMinutos: 0 }))).status, 400);
  const invalidos = [
    { pacienteNome: 'Maria' },
    { paciente: undefined },
    { paciente: { nome: '', telefone: '11987654321' } },
    { paciente: { nome: 'Maria' } },
    { paciente: { nome: 'Maria', telefone: '123456789' } },
    { paciente: { nome: 'Maria', telefone: '119876543210' } },
    { paciente: { nome: 'Maria', telefone: '(11)98765432' } },
    { paciente: { nome: 'Maria', telefone: 11987654321 } },
  ];
  for (const extra of invalidos) {
    const r = await chamar('POST', '/consultas', nova(extra));
    assert.equal(r.status, 400);
    assert.equal(r.corpo.erro.codigo, 'DADOS_INVALIDOS');
  }
  const fixo = nova({ paciente: { nome: 'Ana', telefone: '1133334444' }, inicio: '2030-02-02T10:00:00-03:00' });
  const ok = await chamar('POST', '/consultas', fixo);
  assert.equal(ok.status, 201);
  assert.deepEqual(ok.corpo.paciente, { nome: 'Ana', telefone: '1133334444' });
  const r = await chamar('POST', '/consultas', nova({ profissionalId: 'p-9' }));
  assert.equal(r.status, 404);
  assert.equal(r.corpo.erro.codigo, 'PROFISSIONAL_NAO_ENCONTRADO');
});

test('conflito de horário e cancelamento libera o horário', async () => {
  const a = await chamar('POST', '/consultas', nova({ inicio: '2030-03-01T10:00:00-03:00' }));
  const sobre = nova({ inicio: '2030-03-01T10:15:00-03:00' });
  const r = await chamar('POST', '/consultas', sobre);
  assert.equal(r.status, 409);
  assert.equal(r.corpo.erro.codigo, 'HORARIO_OCUPADO');
  // adjacente não conflita; outro profissional não conflita
  assert.equal((await chamar('POST', '/consultas', nova({ inicio: '2030-03-01T10:30:00-03:00' }))).status, 201);
  assert.equal((await chamar('POST', '/consultas', { ...sobre, profissionalId: 'p-2' })).status, 201);

  const c = await chamar('POST', `/consultas/${a.corpo.id}/cancelar`, { motivo: 'desistiu' });
  assert.equal(c.status, 200);
  assert.equal(c.corpo.status, 'cancelada');
  assert.equal(c.corpo.motivoCancelamento, 'desistiu');
  const de_novo = await chamar('POST', `/consultas/${a.corpo.id}/cancelar`);
  assert.equal(de_novo.corpo.erro.codigo, 'CONSULTA_JA_CANCELADA');
  const remarcada = nova({ inicio: '2030-03-01T10:00:00-03:00' });
  assert.equal((await chamar('POST', '/consultas', remarcada)).status, 201);
});

test('busca por id e 404', async () => {
  const a = await chamar('POST', '/consultas', nova({ inicio: '2030-04-01T10:00:00-03:00' }));
  assert.deepEqual((await chamar('GET', `/consultas/${a.corpo.id}`)).corpo, a.corpo);
  assert.equal((await chamar('GET', '/consultas/xxx')).corpo.erro.codigo, 'CONSULTA_NAO_ENCONTRADA');
  assert.equal((await chamar('POST', '/consultas/xxx/cancelar')).status, 404);
});

test('filtros por profissional e data em Brasília', async () => {
  // 11:00 UTC de 06/05 = 08:00 de 06/05 em Brasília
  await chamar('POST', '/consultas', nova({ profissionalId: 'p-2', inicio: '2030-05-06T11:00:00Z' }));
  const dia6 = await chamar('GET', '/consultas?data=2030-05-06&profissionalId=p-2');
  assert.equal(dia6.corpo.consultas.length, 1);
  const dia5 = await chamar('GET', '/consultas?data=2030-05-05');
  assert.equal(dia5.corpo.consultas.length, 0);
  assert.equal((await chamar('GET', '/consultas?data=abc')).status, 400);
});

test('confirmação de consulta', async () => {
  const a = await chamar('POST', '/consultas', nova({ inicio: '2030-06-01T10:00:00-03:00' }));
  const r = await chamar('POST', `/consultas/${a.corpo.id}/confirmacao`);
  assert.equal(r.status, 200);
  assert.equal(r.corpo.status, 'confirmada');
  const de_novo = await chamar('POST', `/consultas/${a.corpo.id}/confirmacao`);
  assert.equal(de_novo.status, 409);
  assert.equal(de_novo.corpo.erro.codigo, 'CONSULTA_NAO_CONFIRMAVEL');

  const b = await chamar('POST', '/consultas', nova({ inicio: '2030-06-01T11:00:00-03:00' }));
  await chamar('POST', `/consultas/${b.corpo.id}/cancelar`);
  const cancelada = await chamar('POST', `/consultas/${b.corpo.id}/confirmacao`);
  assert.equal(cancelada.corpo.erro.codigo, 'CONSULTA_NAO_CONFIRMAVEL');

  assert.equal((await chamar('POST', '/consultas/xxx/confirmacao')).status, 404);
  assert.equal((await chamar('GET', `/consultas/${a.corpo.id}/confirmacao`)).status, 405);
});

test('expediente de 08:00 às 18:00 em Brasília', async () => {
  const agendar = (inicio, duracaoMinutos) =>
    chamar('POST', '/consultas', nova({ profissionalId: 'p-2', inicio, duracaoMinutos }));
  assert.equal((await agendar('2030-07-01T08:00:00-03:00', 30)).status, 201);
  assert.equal((await agendar('2030-07-01T17:30:00-03:00', 30)).status, 201);
  assert.equal((await agendar('2030-07-02T12:00:00Z', 30)).status, 201); // 09:00 em Brasília
  for (const [inicio, duracao] of [
    ['2030-07-01T07:59:00-03:00', 30],
    ['2030-07-01T17:31:00-03:00', 30],
    ['2030-07-01T18:00:00-03:00', 30],
    ['2030-07-01T17:30:00-03:00', 60],
    ['2030-07-03T09:00:00Z', 30], // 06:00 em Brasília
  ]) {
    const r = await agendar(inicio, duracao);
    assert.equal(r.status, 422, inicio);
    assert.equal(r.corpo.erro.codigo, 'FORA_DO_EXPEDIENTE');
  }
});

test('rota inexistente', async () => {
  const r = await chamar('GET', '/nada');
  assert.equal(r.status, 404);
  assert.equal(r.corpo.erro.codigo, 'ROTA_INEXISTENTE');
});
