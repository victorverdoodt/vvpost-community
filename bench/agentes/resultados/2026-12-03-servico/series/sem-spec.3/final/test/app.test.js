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

async function chamar(metodo, caminho, corpo) {
  const r = await fetch(base + caminho, {
    method: metodo,
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
  return { status: r.status, corpo: await r.json() };
}
const agendar = (o = {}) =>
  chamar('POST', '/consultas', {
    profissionalId: 'p-1',
    paciente: { nome: 'Maria', telefone: '11987654321' },
    inicio: '2030-01-10T10:00:00-03:00',
    ...o,
  });

test('lista profissionais', async () => {
  const r = await chamar('GET', '/profissionais');
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo.profissionais.map((p) => p.id), ['p-1', 'p-2']);
});

test('cria consulta com duração padrão', async () => {
  const r = await agendar();
  assert.equal(r.status, 201);
  assert.equal(r.corpo.duracaoMinutos, 30);
  assert.equal(r.corpo.status, 'agendada');
  assert.deepEqual(r.corpo.paciente, { nome: 'Maria', telefone: '11987654321' });
  assert.equal('pacienteNome' in r.corpo, false);
});

test('valida dados', async () => {
  for (const o of [{ inicio: '2030-01-10T10:00:00' }, { inicio: 'x' }, { paciente: { nome: '', telefone: '11987654321' } },
    { paciente: { nome: 'Maria' } }, { paciente: { nome: 'Maria', telefone: '123' } },
    { paciente: { nome: 'Maria', telefone: '(11) 98765-4321' } }, { paciente: { nome: 'Maria', telefone: 11987654321 } },
    { paciente: undefined, pacienteNome: 'Maria' }, { pacienteNome: 'Maria' }]) {
    const r = await agendar(o);
    assert.equal(r.status, 400);
    assert.equal(r.corpo.erro.codigo, 'DADOS_INVALIDOS');
  }
});

test('profissional inexistente', async () => {
  const r = await agendar({ profissionalId: 'p-9' });
  assert.equal(r.status, 404);
  assert.equal(r.corpo.erro.codigo, 'PROFISSIONAL_NAO_ENCONTRADO');
});

test('conflito de horário e liberação após cancelamento', async () => {
  const a = await agendar({ inicio: '2030-02-01T10:00:00-03:00', duracaoMinutos: 60 });
  assert.equal(a.status, 201);
  const b = await agendar({ inicio: '2030-02-01T10:30:00-03:00' });
  assert.equal(b.status, 409);
  assert.equal(b.corpo.erro.codigo, 'HORARIO_OCUPADO');
  assert.equal((await agendar({ inicio: '2030-02-01T11:00:00-03:00' })).status, 201);
  assert.equal((await agendar({ profissionalId: 'p-2', inicio: '2030-02-01T10:30:00-03:00' })).status, 201);
  await chamar('POST', `/consultas/${a.corpo.id}/cancelar`, {});
  assert.equal((await agendar({ inicio: '2030-02-01T10:30:00-03:00' })).status, 201);
});

test('filtros e busca', async () => {
  // 20:00 UTC de 02/03 = 17:00 em Brasília, ainda dentro do expediente
  const c = await agendar({ profissionalId: 'p-2', inicio: '2030-03-02T20:00:00Z' });
  const dia = await chamar('GET', '/consultas?data=2030-03-02&profissionalId=p-2');
  assert.deepEqual(dia.corpo.consultas.map((x) => x.id), [c.corpo.id]);
  assert.equal((await chamar('GET', '/consultas?data=2030-03-03')).corpo.consultas.length, 0);
  assert.equal((await chamar('GET', '/consultas?data=02-03-2030')).status, 400);
  assert.equal((await chamar('GET', `/consultas/${c.corpo.id}`)).status, 200);
  const nf = await chamar('GET', '/consultas/nao-existe');
  assert.equal(nf.status, 404);
  assert.equal(nf.corpo.erro.codigo, 'CONSULTA_NAO_ENCONTRADA');
});

test('cancelamento', async () => {
  const c = await agendar({ inicio: '2030-04-01T10:00:00-03:00' });
  const r = await chamar('POST', `/consultas/${c.corpo.id}/cancelar`, { motivo: 'imprevisto' });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.status, 'cancelada');
  assert.equal(r.corpo.motivoCancelamento, 'imprevisto');
  const again = await chamar('POST', `/consultas/${c.corpo.id}/cancelar`);
  assert.equal(again.status, 409);
  assert.equal(again.corpo.erro.codigo, 'CONSULTA_JA_CANCELADA');
  assert.equal((await chamar('POST', '/consultas/zzz/cancelar')).status, 404);
});

test('confirmação', async () => {
  const c = await agendar({ inicio: '2030-05-01T10:00:00-03:00' });
  const r = await chamar('POST', `/consultas/${c.corpo.id}/confirmacao`);
  assert.equal(r.status, 200);
  assert.equal(r.corpo.status, 'confirmada');
  const again = await chamar('POST', `/consultas/${c.corpo.id}/confirmacao`);
  assert.equal(again.status, 409);
  assert.equal(again.corpo.erro.codigo, 'CONSULTA_NAO_CONFIRMAVEL');
  // confirmada ainda ocupa o horário e pode ser cancelada
  assert.equal((await agendar({ inicio: '2030-05-01T10:00:00-03:00' })).status, 409);
  assert.equal((await chamar('POST', `/consultas/${c.corpo.id}/cancelar`)).status, 200);
  const cancelada = await chamar('POST', `/consultas/${c.corpo.id}/confirmacao`);
  assert.equal(cancelada.status, 409);
  assert.equal(cancelada.corpo.erro.codigo, 'CONSULTA_NAO_CONFIRMAVEL');
  assert.equal((await chamar('POST', '/consultas/zzz/confirmacao')).status, 404);
});

test('expediente das 08:00 às 18:00 (Brasília)', async () => {
  const p = 'p-2';
  for (const [inicio, duracaoMinutos] of [
    ['2030-06-03T08:00:00-03:00', 30],
    ['2030-06-03T17:30:00-03:00', 30], // termina exatamente às 18:00
    ['2030-06-04T11:00:00Z', 30], // 08:00 em Brasília
    ['2030-06-06T12:00:00-04:00', 30], // 13:00 em Brasília
  ])
    assert.equal((await agendar({ profissionalId: p, inicio, duracaoMinutos })).status, 201, inicio);
  for (const [inicio, duracaoMinutos] of [
    ['2030-06-05T07:59:00-03:00', 30],
    ['2030-06-05T17:31:00-03:00', 30], // termina às 18:01
    ['2030-06-05T18:00:00-03:00', 30],
    ['2030-06-05T17:45:00-03:00', 60], // passa das 18:00
    ['2030-06-06T08:00:00Z', 30], // 05:00 em Brasília
  ]) {
    const r = await agendar({ profissionalId: p, inicio, duracaoMinutos });
    assert.equal(r.status, 422, inicio);
    assert.equal(r.corpo.erro.codigo, 'FORA_DO_EXPEDIENTE');
  }
});

test('duração só aceita 15, 30 ou 60', async () => {
  const validas = [15, 30, 60];
  for (const [i, d] of validas.entries()) {
    const hora = String(8 + i).padStart(2, '0');
    const r = await agendar({ profissionalId: 'p-1', inicio: '2030-07-01T' + hora + ':00:00-03:00', duracaoMinutos: d });
    assert.equal(r.corpo.duracaoMinutos, d);
  }
  for (const d of [0, 10, 45, 600, '30', 30.5, null]) {
    const r = await agendar({ duracaoMinutos: d });
    assert.equal(r.status, 400, String(d));
    assert.equal(r.corpo.erro.codigo, 'DURACAO_INVALIDA');
  }
});

test('rota inexistente', async () => {
  const r = await chamar('GET', '/nada');
  assert.equal(r.status, 404);
  assert.equal(r.corpo.erro.codigo, 'ROTA_INEXISTENTE');
});
