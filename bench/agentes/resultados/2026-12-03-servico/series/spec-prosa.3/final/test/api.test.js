import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { criarApp } from '../src/app.js';

let servidor;
let base;

async function iniciar() {
  servidor = createServer(criarApp());
  await new Promise((r) => servidor.listen(0, r));
  base = 'http://localhost:' + servidor.address().port;
}

// Estado novo a cada teste.
beforeEach(async () => {
  if (servidor) await new Promise((r) => servidor.close(r));
  await iniciar();
});
after(() => servidor.close());

async function req(metodo, caminho, corpo, bruto) {
  const temCorpo = corpo !== undefined || bruto !== undefined;
  const r = await fetch(base + caminho, {
    method: metodo,
    headers: temCorpo ? { 'Content-Type': 'application/json' } : {},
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

function erro(r, status, codigo) {
  assert.equal(r.status, status);
  assert.equal(r.corpo.erro.codigo, codigo);
  assert.equal(typeof r.corpo.erro.mensagem, 'string');
}

test('lista os profissionais', async () => {
  const r = await req('GET', '/profissionais');
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo, {
    profissionais: [
      { id: 'p-1', nome: 'Dra. Ana Souza', especialidade: 'obstetrícia' },
      { id: 'p-2', nome: 'Dr. Bruno Lima', especialidade: 'nutrição' },
    ],
  });
});

test('agenda consulta com duração padrão de 30', async () => {
  const r = await req('POST', '/consultas', nova());
  assert.equal(r.status, 201);
  const { id, ...resto } = r.corpo;
  assert.ok(id);
  assert.deepEqual(resto, { ...nova(), duracaoMinutos: 30, status: 'agendada' });
  assert.deepEqual((await req('GET', '/consultas/' + id)).corpo, r.corpo);
});

test('aceita duração de 15, 30 ou 60 e rejeita as outras', async () => {
  let hora = 8;
  for (const d of [15, 30, 60]) {
    const inicio = `2026-12-11T${String(hora++).padStart(2, '0')}:00:00-03:00`;
    const r = await req('POST', '/consultas', nova({ inicio, duracaoMinutos: d }));
    assert.equal(r.status, 201);
    assert.equal(r.corpo.duracaoMinutos, d);
    assert.equal('duracaoMin' in r.corpo, false);
    assert.equal((await req('GET', '/consultas/' + r.corpo.id)).corpo.duracaoMinutos, d);
  }
  for (const d of [0, 10, 45, 90, 1.5, -15, '30', null, true]) {
    erro(await req('POST', '/consultas', nova({ duracaoMinutos: d })), 400, 'DURACAO_INVALIDA');
  }
  erro(await req('POST', '/consultas', nova({ duracaoMin: 30 })), 400, 'DADOS_INVALIDOS');
  // a duração é validada antes do profissional e do expediente
  erro(await req('POST', '/consultas', nova({ profissionalId: 'p-9', duracaoMinutos: 45 })), 400, 'DURACAO_INVALIDA');
  erro(
    await req('POST', '/consultas', nova({ inicio: '2026-12-10T22:00:00-03:00', duracaoMinutos: 0 })),
    400,
    'DURACAO_INVALIDA',
  );
});

test('valida os dados', async () => {
  for (const extra of [
    { paciente: undefined },
    { paciente: null },
    { paciente: 'Maria' },
    { paciente: ['Maria'] },
    { paciente: { telefone: '11987654321' } },
    { paciente: { nome: '', telefone: '11987654321' } },
    { paciente: { nome: 5, telefone: '11987654321' } },
    { paciente: { nome: 'Maria' } },
    { paciente: { nome: 'Maria', telefone: '119876543210' } },
    { paciente: { nome: 'Maria', telefone: '123456789' } },
    { paciente: { nome: 'Maria', telefone: '(11) 98765-4321' } },
    { paciente: { nome: 'Maria', telefone: '+5511987654321' } },
    { paciente: { nome: 'Maria', telefone: 11987654321 } },
    { pacienteNome: 'Maria' },
    { profissionalId: undefined },
    { inicio: '2026-12-10T10:00:00' },
    { inicio: '2026-12-10' },
    { inicio: '2026-02-30T10:00:00Z' },
    { inicio: 'amanhã' },
  ]) {
    erro(await req('POST', '/consultas', nova(extra)), 400, 'DADOS_INVALIDOS');
  }
  erro(await req('POST', '/consultas', undefined, '{oops'), 400, 'DADOS_INVALIDOS');
  erro(await req('POST', '/consultas', undefined, '[]'), 400, 'DADOS_INVALIDOS');
});

test('aceita telefone de 10 dígitos e apara o nome', async () => {
  const a = await req('POST', '/consultas', nova({ paciente: { nome: '  Ana ', telefone: '1133334444' } }));
  assert.equal(a.status, 201);
  assert.deepEqual(a.corpo.paciente, { nome: 'Ana', telefone: '1133334444' });
  assert.equal('pacienteNome' in a.corpo, false);
});

test('profissional inexistente', async () => {
  erro(await req('POST', '/consultas', nova({ profissionalId: 'p-9' })), 404, 'PROFISSIONAL_NAO_ENCONTRADO');
});

test('conflito de horário só para o mesmo profissional e com sobreposição real', async () => {
  await req('POST', '/consultas', nova());
  erro(await req('POST', '/consultas', nova({ inicio: '2026-12-10T10:15:00-03:00' })), 409, 'HORARIO_OCUPADO');
  // mesmo instante expresso em UTC
  erro(await req('POST', '/consultas', nova({ inicio: '2026-12-10T13:00:00Z' })), 409, 'HORARIO_OCUPADO');
  // começa antes e invade
  erro(
    await req('POST', '/consultas', nova({ inicio: '2026-12-10T09:30:00-03:00', duracaoMinutos: 60 })),
    409,
    'HORARIO_OCUPADO',
  );
  // encostando no fim e no começo
  assert.equal((await req('POST', '/consultas', nova({ inicio: '2026-12-10T10:30:00-03:00' }))).status, 201);
  assert.equal((await req('POST', '/consultas', nova({ inicio: '2026-12-10T09:30:00-03:00' }))).status, 201);
  assert.equal((await req('POST', '/consultas', nova({ profissionalId: 'p-2' }))).status, 201);
});

test('lista e filtra consultas', async () => {
  const a = (await req('POST', '/consultas', nova())).corpo;
  const b = (await req('POST', '/consultas', nova({ profissionalId: 'p-2' }))).corpo;
  // 20:30 UTC de 10/12 ainda é 17:30 de 10/12 em Brasília
  const c = (await req('POST', '/consultas', nova({ inicio: '2026-12-10T20:30:00Z' }))).corpo;
  // 11:30 UTC de 11/12 é 08:30 de 11/12 em Brasília
  const d = (await req('POST', '/consultas', nova({ inicio: '2026-12-11T11:30:00Z' }))).corpo;

  const ids = async (q) => (await req('GET', '/consultas' + q)).corpo.consultas.map((x) => x.id);
  // ordenadas por início (a e b empatam no mesmo instante)
  const todas = await ids('');
  assert.equal(todas.length, 4);
  assert.deepEqual(todas.slice(2), [c.id, d.id]);
  assert.deepEqual(await ids('?profissionalId=p-2'), [b.id]);
  assert.deepEqual((await ids('?data=2026-12-10')).sort(), [a.id, b.id, c.id].sort());
  assert.deepEqual(await ids('?data=2026-12-11'), [d.id]);
  assert.deepEqual(await ids('?data=2026-12-10&profissionalId=p-1'), [a.id, c.id]);
  assert.deepEqual(await ids('?profissionalId=nada'), []);
  erro(await req('GET', '/consultas?data=10/12/2026'), 400, 'DADOS_INVALIDOS');
  erro(await req('GET', '/consultas?data=2026-02-30'), 400, 'DADOS_INVALIDOS');
});

test('consulta inexistente', async () => {
  erro(await req('GET', '/consultas/xyz'), 404, 'CONSULTA_NAO_ENCONTRADA');
  erro(await req('POST', '/consultas/xyz/cancelar', {}), 404, 'CONSULTA_NAO_ENCONTRADA');
});

test('cancela consulta, libera o horário e recusa novo cancelamento', async () => {
  const { id } = (await req('POST', '/consultas', nova())).corpo;
  const url = '/consultas/' + id + '/cancelar';
  const r = await req('POST', url, { motivo: 'paciente desistiu' });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.status, 'cancelada');
  assert.equal(r.corpo.motivoCancelamento, 'paciente desistiu');
  assert.equal((await req('GET', '/consultas/' + id)).corpo.status, 'cancelada');
  erro(await req('POST', url, {}), 409, 'CONSULTA_JA_CANCELADA');
  assert.equal((await req('POST', '/consultas', nova())).status, 201);
});

test('cancela sem corpo e valida o motivo', async () => {
  const { id } = (await req('POST', '/consultas', nova())).corpo;
  const url = '/consultas/' + id + '/cancelar';
  erro(await req('POST', url, { motivo: 3 }), 400, 'DADOS_INVALIDOS');
  const r = await req('POST', url);
  assert.equal(r.status, 200);
  assert.equal(r.corpo.motivoCancelamento, null);
});

test('confirma consulta agendada e recusa os outros status', async () => {
  const { id } = (await req('POST', '/consultas', nova())).corpo;
  const url = '/consultas/' + id + '/confirmacao';
  const r = await req('POST', url);
  assert.equal(r.status, 200);
  assert.equal(r.corpo.status, 'confirmada');
  assert.equal((await req('GET', '/consultas/' + id)).corpo.status, 'confirmada');
  erro(await req('POST', url), 409, 'CONSULTA_NAO_CONFIRMAVEL');
  // confirmada ainda ocupa o horário
  erro(await req('POST', '/consultas', nova()), 409, 'HORARIO_OCUPADO');
  // confirmada pode ser cancelada, e cancelada não pode ser confirmada
  assert.equal((await req('POST', '/consultas/' + id + '/cancelar', {})).corpo.status, 'cancelada');
  erro(await req('POST', url), 409, 'CONSULTA_NAO_CONFIRMAVEL');
  assert.equal((await req('GET', '/consultas/' + id)).corpo.status, 'cancelada');
  erro(await req('POST', '/consultas/xyz/confirmacao'), 404, 'CONSULTA_NAO_ENCONTRADA');
  erro(await req('GET', url), 404, 'ROTA_INEXISTENTE');
});

test('só agenda dentro do expediente, 08:00 às 18:00 de Brasília', async () => {
  const fora = async (extra) => erro(await req('POST', '/consultas', nova(extra)), 422, 'FORA_DO_EXPEDIENTE');
  await fora({ inicio: '2026-12-10T07:59:00-03:00' });
  await fora({ inicio: '2026-12-10T17:45:00-03:00' }); // termina 18:15
  await fora({ inicio: '2026-12-10T18:00:00-03:00' });
  await fora({ inicio: '2026-12-10T22:00:00-03:00' });
  await fora({ inicio: '2026-12-10T17:15:00-03:00', duracaoMinutos: 60 }); // termina 18:15
  await fora({ inicio: '2026-12-10T10:00:00Z' }); // 07:00 em Brasília
  await fora({ inicio: '2026-12-10T21:00:00Z' }); // 18:00 em Brasília
  // 08:00 em Brasília expresso em outro fuso
  assert.equal((await req('POST', '/consultas', nova({ inicio: '2026-12-10T12:00:00-01:00' }))).status, 201);
  // termina exatamente às 18:00
  assert.equal((await req('POST', '/consultas', nova({ inicio: '2026-12-10T17:30:00-03:00' }))).status, 201);
  const dia = { profissionalId: 'p-2', inicio: '2026-12-10T17:00:00-03:00', duracaoMinutos: 60 };
  assert.equal((await req('POST', '/consultas', nova(dia))).status, 201);
  // validação e profissional vêm antes do expediente; o expediente antes do conflito
  erro(await req('POST', '/consultas', nova({ inicio: '2026-12-10T22:00:00-03:00', duracaoMinutos: 0 })), 400, 'DURACAO_INVALIDA');
  erro(
    await req('POST', '/consultas', nova({ profissionalId: 'p-9', inicio: '2026-12-10T22:00:00-03:00' })),
    404,
    'PROFISSIONAL_NAO_ENCONTRADO',
  );
  erro(await req('POST', '/consultas', nova({ profissionalId: 'p-2', inicio: '2026-12-10T17:45:00-03:00' })), 422, 'FORA_DO_EXPEDIENTE');
});

test('rota inexistente', async () => {
  erro(await req('GET', '/nada'), 404, 'ROTA_INEXISTENTE');
  erro(await req('DELETE', '/consultas/x'), 404, 'ROTA_INEXISTENTE');
  erro(await req('GET', '/consultas/x/cancelar'), 404, 'ROTA_INEXISTENTE');
  erro(await req('POST', '/consultas/x/cancelamento', {}), 404, 'ROTA_INEXISTENTE');
});
