import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { criarApp } from '../src/app.js';

let servidor;
let base;
before(async () => {
  servidor = criarApp();
  await new Promise((r) => servidor.listen(0, r));
  base = `http://localhost:${servidor.address().port}`;
});
after(() => servidor.close());

async function req(metodo, caminho, corpo, bruto) {
  const r = await fetch(base + caminho, {
    method: metodo,
    headers: { 'Content-Type': 'application/json' },
    body: bruto ?? (corpo === undefined ? undefined : JSON.stringify(corpo)),
  });
  return { status: r.status, corpo: await r.json() };
}
const nova = (extra = {}) => ({
  profissionalId: 'p-1',
  paciente: { nome: 'Maria', telefone: '11987654321' },
  inicio: '2026-12-10T10:00:00-03:00',
  ...extra,
});
const erro = (r, status, codigo) => {
  assert.equal(r.status, status);
  assert.equal(r.corpo.erro.codigo, codigo);
  assert.equal(typeof r.corpo.erro.mensagem, 'string');
};

test('lista profissionais', async () => {
  const r = await req('GET', '/profissionais');
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo.profissionais, [
    { id: 'p-1', nome: 'Dra. Ana Souza', especialidade: 'obstetrícia' },
    { id: 'p-2', nome: 'Dr. Bruno Lima', especialidade: 'nutrição' },
  ]);
});

test('agenda e busca consulta, duração padrão 30', async () => {
  const r = await req('POST', '/consultas', nova({ inicio: '2027-01-05T10:00:00-03:00' }));
  assert.equal(r.status, 201);
  assert.deepEqual(r.corpo, {
    id: r.corpo.id,
    profissionalId: 'p-1',
    paciente: { nome: 'Maria', telefone: '11987654321' },
    inicio: '2027-01-05T10:00:00-03:00',
    duracaoMinutos: 30,
    status: 'agendada',
  });
  const g = await req('GET', `/consultas/${r.corpo.id}`);
  assert.equal(g.status, 200);
  assert.deepEqual(g.corpo, r.corpo);
  erro(await req('GET', '/consultas/nao-existe'), 404, 'CONSULTA_NAO_ENCONTRADA');
});

test('telefone com 10 dígitos é aceito e nome é aparado', async () => {
  const paciente = { nome: ' Ana ', telefone: '1134567890' };
  const r = await req('POST', '/consultas', nova({ paciente, inicio: '2027-05-01T13:00:00Z' }));
  assert.equal(r.status, 201);
  assert.deepEqual(r.corpo.paciente, { nome: 'Ana', telefone: '1134567890' });
});

test('conflito de horário, encostada e outro profissional', async () => {
  assert.equal((await req('POST', '/consultas', nova({ inicio: '2027-02-01T13:00:00Z' }))).status, 201);
  erro(await req('POST', '/consultas', nova({ inicio: '2027-02-01T13:29:00Z' })), 409, 'HORARIO_OCUPADO');
  erro(await req('POST', '/consultas', nova({ inicio: '2027-02-01T12:45:00Z' })), 409, 'HORARIO_OCUPADO');
  assert.equal((await req('POST', '/consultas', nova({ inicio: '2027-02-01T13:30:00Z' }))).status, 201);
  assert.equal((await req('POST', '/consultas', nova({ inicio: '2027-02-01T12:30:00Z' }))).status, 201);
  const outro = nova({ profissionalId: 'p-2', inicio: '2027-02-01T13:00:00Z' });
  assert.equal((await req('POST', '/consultas', outro)).status, 201);
});

test('validação e profissional inexistente', async () => {
  erro(await req('POST', '/consultas', nova({ profissionalId: 'p-9' })), 404, 'PROFISSIONAL_NAO_ENCONTRADO');
  for (const extra of [
    { paciente: undefined },
    { paciente: 'Maria' },
    { paciente: null },
    { paciente: { telefone: '11987654321' } },
    { paciente: { nome: '', telefone: '11987654321' } },
    { paciente: { nome: 5, telefone: '11987654321' } },
    { paciente: { nome: 'Maria' } },
    { paciente: { nome: 'Maria', telefone: 11987654321 } },
    { paciente: { nome: 'Maria', telefone: '123456789' } },
    { paciente: { nome: 'Maria', telefone: '119876543210' } },
    { paciente: { nome: 'Maria', telefone: '(11) 98765-4321' } },
    { pacienteNome: 'Maria' },
    { inicio: '2026-12-10T10:00:00' },
    { inicio: 'ontem' },
    { inicio: '2026-13-40T10:00:00Z' },
    { duracaoMin: 30 },
    { profissionalId: undefined },
  ])
    erro(await req('POST', '/consultas', nova(extra)), 400, 'DADOS_INVALIDOS');
  erro(await req('POST', '/consultas', undefined, '{quebrado'), 400, 'DADOS_INVALIDOS');
  erro(await req('POST', '/consultas', undefined, '[]'), 400, 'DADOS_INVALIDOS');
  erro(await req('POST', '/consultas', undefined, ''), 400, 'DADOS_INVALIDOS');
});

test('filtros por profissional e data (Brasília)', async () => {
  // 2027-03-01T20:30Z = 17:30 em Brasília
  const tarde = await req('POST', '/consultas', nova({ inicio: '2027-03-01T20:30:00Z' }));
  const manha = await req('POST', '/consultas', nova({ profissionalId: 'p-2', inicio: '2027-03-01T12:00:00Z' }));
  const dia1 = (await req('GET', '/consultas?data=2027-03-01')).corpo.consultas;
  assert.deepEqual(dia1.map((c) => c.id), [manha.corpo.id, tarde.corpo.id]);
  assert.deepEqual((await req('GET', '/consultas?data=2027-03-02')).corpo.consultas, []);
  const p2 = (await req('GET', '/consultas?data=2027-03-01&profissionalId=p-2')).corpo.consultas;
  assert.deepEqual(p2.map((c) => c.id), [manha.corpo.id]);
  assert.ok((await req('GET', '/consultas')).corpo.consultas.length >= 2);
  erro(await req('GET', '/consultas?data=01/03/2027'), 400, 'DADOS_INVALIDOS');
  erro(await req('GET', '/consultas?data=2027-02-30'), 400, 'DADOS_INVALIDOS');
});

test('cancelamento', async () => {
  const c = (await req('POST', '/consultas', nova({ inicio: '2027-04-01T13:00:00Z' }))).corpo;
  const r = await req('POST', `/consultas/${c.id}/cancelar`, { motivo: 'paciente faltou' });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.status, 'cancelada');
  assert.equal(r.corpo.motivoCancelamento, 'paciente faltou');
  erro(await req('POST', `/consultas/${c.id}/cancelar`, {}), 409, 'CONSULTA_JA_CANCELADA');
  // horário liberado
  assert.equal((await req('POST', '/consultas', nova({ inicio: '2027-04-01T13:00:00Z' }))).status, 201);
  erro(await req('POST', '/consultas/zzz/cancelar', {}), 404, 'CONSULTA_NAO_ENCONTRADA');
  // caminho antigo não existe mais
  erro(await req('POST', `/consultas/${c.id}/cancelamento`, {}), 404, 'ROTA_INEXISTENTE');
  // sem corpo
  const d = (await req('POST', '/consultas', nova({ inicio: '2027-04-02T13:00:00Z' }))).corpo;
  const s = await req('POST', `/consultas/${d.id}/cancelar`);
  assert.equal(s.status, 200);
  assert.equal(s.corpo.status, 'cancelada');
  const e = (await req('POST', '/consultas', nova({ inicio: '2027-04-03T13:00:00Z' }))).corpo;
  erro(await req('POST', `/consultas/${e.id}/cancelar`, { motivo: 3 }), 400, 'DADOS_INVALIDOS');
});

test('confirmação', async () => {
  const c = (await req('POST', '/consultas', nova({ inicio: '2027-06-01T13:00:00Z' }))).corpo;
  const r = await req('POST', `/consultas/${c.id}/confirmacao`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo, { ...c, status: 'confirmada' });
  assert.equal((await req('GET', `/consultas/${c.id}`)).corpo.status, 'confirmada');
  erro(await req('POST', `/consultas/${c.id}/confirmacao`), 409, 'CONSULTA_NAO_CONFIRMAVEL');
  // confirmada ainda ocupa o horário
  erro(await req('POST', '/consultas', nova({ inicio: '2027-06-01T13:00:00Z' })), 409, 'HORARIO_OCUPADO');
  // confirmada pode ser cancelada
  const x = await req('POST', `/consultas/${c.id}/cancelar`, {});
  assert.equal(x.status, 200);
  assert.equal(x.corpo.status, 'cancelada');
  erro(await req('POST', `/consultas/${c.id}/confirmacao`), 409, 'CONSULTA_NAO_CONFIRMAVEL');
  erro(await req('POST', '/consultas/zzz/confirmacao'), 404, 'CONSULTA_NAO_ENCONTRADA');
});

test('expediente 08:00-18:00 de Brasília', async () => {
  const ok = async (inicio, duracaoMinutos) =>
    assert.equal((await req('POST', '/consultas', nova({ inicio, duracaoMinutos }))).status, 201);
  const fora = async (inicio, duracaoMinutos) =>
    erro(await req('POST', '/consultas', nova({ inicio, duracaoMinutos })), 422, 'FORA_DO_EXPEDIENTE');
  await ok('2027-07-01T08:00:00-03:00', 30);
  await ok('2027-07-01T17:30:00-03:00', 30); // termina exatamente às 18:00
  await ok('2027-07-02T11:00:00Z', 30); // 08:00 em Brasília, dado em UTC
  await fora('2027-07-01T07:59:00-03:00', 30);
  await fora('2027-07-01T17:31:00-03:00', 30);
  await fora('2027-07-01T18:00:00-03:00', 30);
  await fora('2027-07-01T17:15:00-03:00', 60); // atravessa o fechamento
  await fora('2027-07-01T17:50:00-03:00', 15);
  await fora('2027-07-03T10:00:00Z', 30); // 07:00 em Brasília
  await fora('2027-07-03T21:00:00Z', 30); // 18:00 em Brasília
  // 400 e 404 vêm antes do 422
  erro(await req('POST', '/consultas', nova({ inicio: '2027-07-01T07:00:00-03:00', duracaoMinutos: 0 })), 400, 'DURACAO_INVALIDA');
  erro(await req('POST', '/consultas', nova({ profissionalId: 'p-9', inicio: '2027-07-01T07:00:00-03:00' })), 404, 'PROFISSIONAL_NAO_ENCONTRADO');
});

test('duracaoMinutos aceita só 15, 30 ou 60 (padrão 30)', async () => {
  const sem = nova({ inicio: '2027-08-01T10:00:00-03:00' });
  delete sem.duracaoMinutos;
  const r = await req('POST', '/consultas', sem);
  assert.equal(r.status, 201);
  assert.equal(r.corpo.duracaoMinutos, 30);
  assert.equal('duracaoMin' in r.corpo, false);
  assert.equal((await req('GET', `/consultas/${r.corpo.id}`)).corpo.duracaoMinutos, 30);
  for (const [i, d] of [15, 60].entries()) {
    const x = await req('POST', '/consultas', nova({ inicio: `2027-08-0${i + 2}T10:00:00-03:00`, duracaoMinutos: d }));
    assert.equal(x.status, 201);
    assert.equal(x.corpo.duracaoMinutos, d);
  }
  for (const d of [0, 10, 45, 90, 1.5, '30', null, -15])
    erro(await req('POST', '/consultas', nova({ inicio: '2027-08-10T10:00:00-03:00', duracaoMinutos: d })), 400, 'DURACAO_INVALIDA');
});

test('rota inexistente', async () => {
  erro(await req('GET', '/nada'), 404, 'ROTA_INEXISTENTE');
  erro(await req('DELETE', '/consultas'), 404, 'ROTA_INEXISTENTE');
});
