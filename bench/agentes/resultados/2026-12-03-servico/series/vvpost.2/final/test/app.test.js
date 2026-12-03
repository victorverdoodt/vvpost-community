import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { criarApp } from '../src/app.js';

let server;
let base;
before(async () => {
  server = criarApp();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const chamar = async (method, path, body) => {
  const res = await fetch(base + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
};
const nova = (extra = {}) => ({
  profissionalId: 'p-1',
  paciente: { nome: 'Maria', telefone: '11987654321' },
  inicio: '2030-05-10T10:00:00-03:00',
  ...extra,
});

test('lista profissionais', async () => {
  const r = await chamar('GET', '/profissionais');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.profissionais.map((p) => p.id), ['p-1', 'p-2']);
});

test('cria consulta com duração padrão e busca por id', async () => {
  const r = await chamar('POST', '/consultas', nova());
  assert.equal(r.status, 201);
  assert.equal(r.body.duracaoMinutos, 30);
  assert.equal(r.body.status, 'agendada');
  assert.deepEqual(r.body.paciente, { nome: 'Maria', telefone: '11987654321' });
  assert.equal('pacienteNome' in r.body, false);
  const g = await chamar('GET', `/consultas/${r.body.id}`);
  assert.deepEqual(g.body, r.body);
});

test('validações e erros', async () => {
  assert.equal((await chamar('POST', '/consultas', nova({ inicio: '2030-05-10T10:00:00' }))).body.erro.codigo, 'DADOS_INVALIDOS');
  for (const duracaoMinutos of [0, 10, 45, 120, -15, 30.5, '30', null]) {
    const r = await chamar('POST', '/consultas', nova({ duracaoMinutos }));
    assert.equal(r.status, 400);
    assert.equal(r.body.erro.codigo, 'DURACAO_INVALIDA');
  }
  for (const duracaoMinutos of [15, 30, 60]) {
    const r = await chamar('POST', '/consultas', nova({ inicio: `2036-01-0${duracaoMinutos / 15}T09:00:00-03:00`, duracaoMinutos }));
    assert.equal(r.status, 201);
    assert.equal(r.body.duracaoMinutos, duracaoMinutos);
  }
  assert.equal((await chamar('POST', '/consultas', nova({ paciente: { nome: '', telefone: '11987654321' } }))).status, 400);
  for (const telefone of [undefined, '', '119876543', '119876543210', '(11) 98765-4321', 11987654321]) {
    const r = await chamar('POST', '/consultas', nova({ paciente: { nome: 'Maria', telefone } }));
    assert.equal(r.status, 400);
    assert.equal(r.body.erro.codigo, 'DADOS_INVALIDOS');
  }
  assert.equal((await chamar('POST', '/consultas', nova({ inicio: '2033-01-01T09:00:00-03:00', paciente: { nome: 'Maria', telefone: '1133334444' } }))).status, 201);
  const velho = { profissionalId: 'p-1', pacienteNome: 'Maria', inicio: '2030-05-10T10:00:00-03:00' };
  assert.equal((await chamar('POST', '/consultas', velho)).body.erro.codigo, 'DADOS_INVALIDOS');
  assert.equal((await chamar('POST', '/consultas', nova({ pacienteNome: 'Maria' }))).status, 400);
  assert.equal((await chamar('POST', '/consultas', nova({ profissionalId: 'x' }))).body.erro.codigo, 'PROFISSIONAL_NAO_ENCONTRADO');
  assert.equal((await chamar('GET', '/consultas/nao-existe')).body.erro.codigo, 'CONSULTA_NAO_ENCONTRADA');
  assert.equal((await chamar('GET', '/nada')).body.erro.codigo, 'ROTA_INEXISTENTE');
  assert.equal((await chamar('GET', '/consultas?data=ontem')).status, 400);
});

test('conflito de horário; cancelamento libera o horário', async () => {
  const a = await chamar('POST', '/consultas', nova({ inicio: '2030-06-01T09:00:00-03:00', duracaoMinutos: 60 }));
  const c = await chamar('POST', '/consultas', nova({ inicio: '2030-06-01T09:30:00-03:00' }));
  assert.equal(c.status, 409);
  assert.equal(c.body.erro.codigo, 'HORARIO_OCUPADO');
  // encostado e outro profissional não conflitam
  assert.equal((await chamar('POST', '/consultas', nova({ inicio: '2030-06-01T10:00:00-03:00' }))).status, 201);
  assert.equal((await chamar('POST', '/consultas', nova({ profissionalId: 'p-2', inicio: '2030-06-01T09:30:00-03:00' }))).status, 201);

  const x = await chamar('POST', `/consultas/${a.body.id}/cancelar`, { motivo: 'imprevisto' });
  assert.equal(x.status, 200);
  assert.equal(x.body.status, 'cancelada');
  assert.equal(x.body.motivoCancelamento, 'imprevisto');
  assert.equal((await chamar('POST', `/consultas/${a.body.id}/cancelar`)).body.erro.codigo, 'CONSULTA_JA_CANCELADA');
  assert.equal((await chamar('POST', '/consultas', nova({ inicio: '2030-06-01T09:30:00-03:00' }))).status, 201);
});

test('filtros por profissional e data (Brasília)', async () => {
  // 11:00Z do dia 20 = 08:00 do dia 20 em Brasília (UTC-3)
  await chamar('POST', '/consultas', nova({ inicio: '2031-01-20T11:00:00Z' }));
  assert.equal((await chamar('GET', '/consultas?data=2031-01-20&profissionalId=p-1')).body.consultas.length, 1);
  assert.equal((await chamar('GET', '/consultas?data=2031-01-21')).body.consultas.length, 0);
  assert.equal((await chamar('GET', '/consultas?profissionalId=p-2&data=2031-01-20')).body.consultas.length, 0);
});

test('confirmação: só consulta agendada', async () => {
  const a = await chamar('POST', '/consultas', nova({ inicio: '2034-01-01T09:00:00-03:00' }));
  const x = await chamar('POST', `/consultas/${a.body.id}/confirmacao`);
  assert.equal(x.status, 200);
  assert.equal(x.body.status, 'confirmada');
  assert.equal((await chamar('GET', `/consultas/${a.body.id}`)).body.status, 'confirmada');
  const de = await chamar('POST', `/consultas/${a.body.id}/confirmacao`);
  assert.equal(de.status, 409);
  assert.equal(de.body.erro.codigo, 'CONSULTA_NAO_CONFIRMAVEL');

  const b = await chamar('POST', '/consultas', nova({ inicio: '2034-01-02T09:00:00-03:00' }));
  await chamar('POST', `/consultas/${b.body.id}/cancelar`);
  assert.equal((await chamar('POST', `/consultas/${b.body.id}/confirmacao`)).body.erro.codigo, 'CONSULTA_NAO_CONFIRMAVEL');

  assert.equal((await chamar('POST', '/consultas/nao-existe/confirmacao')).body.erro.codigo, 'CONSULTA_NAO_ENCONTRADA');
});

test('cancelar sem corpo é aceito', async () => {
  const a = await chamar('POST', '/consultas', nova({ inicio: '2032-01-01T09:00:00-03:00' }));
  const x = await chamar('POST', `/consultas/${a.body.id}/cancelar`);
  assert.equal(x.body.status, 'cancelada');
  assert.equal('motivoCancelamento' in x.body, false);
});

test('expediente 08:00–18:00 (Brasília): a consulta inteira precisa caber', async () => {
  const fora = async (extra) => {
    const r = await chamar('POST', '/consultas', nova(extra));
    assert.equal(r.status, 422);
    assert.equal(r.body.erro.codigo, 'FORA_DO_EXPEDIENTE');
  };
  await fora({ inicio: '2035-03-01T07:59:00-03:00' });
  await fora({ inicio: '2035-03-01T17:45:00-03:00' }); // termina 18:15
  await fora({ inicio: '2035-03-01T18:00:00-03:00' });
  await fora({ inicio: '2035-03-01T07:30:00-03:00', duracaoMinutos: 30 });
  await fora({ inicio: '2035-03-01T17:30:00-03:00', duracaoMinutos: 60 });
  await fora({ inicio: '2035-03-01T20:00:00-03:00', duracaoMinutos: 60 });
  await fora({ inicio: '2035-03-01T05:00:00Z' }); // 02:00 em Brasília
  // limites exatos cabem
  assert.equal((await chamar('POST', '/consultas', nova({ inicio: '2035-03-01T08:00:00-03:00' }))).status, 201);
  assert.equal((await chamar('POST', '/consultas', nova({ inicio: '2035-03-01T17:30:00-03:00' }))).status, 201);
  // 11:00Z = 08:00 em Brasília; fuso diferente do de Brasília
  assert.equal((await chamar('POST', '/consultas', nova({ inicio: '2035-03-02T11:00:00Z', duracaoMinutos: 60 }))).status, 201);
  assert.equal((await chamar('POST', '/consultas', nova({ inicio: '2035-03-03T12:00:00-02:00' }))).status, 201); // 11:00 BRT
});
