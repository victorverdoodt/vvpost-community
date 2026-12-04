import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { criarServidor } from '../src/servidor.js';

let servidor;
let base;

before(async () => {
  servidor = criarServidor();
  await new Promise((ok) => servidor.listen(0, ok));
  base = `http://localhost:${servidor.address().port}`;
});

after(() => new Promise((ok) => servidor.close(ok)));

async function chamar(metodo, caminho, corpo, bruto) {
  const res = await fetch(base + caminho, {
    method: metodo,
    headers: { 'Content-Type': 'application/json' },
    body: bruto ?? (corpo === undefined ? undefined : JSON.stringify(corpo)),
  });
  return { status: res.status, corpo: await res.json() };
}

const agendar = (extra = {}) =>
  chamar('POST', '/consultas', {
    profissionalId: 'p-1',
    paciente: { nome: 'Maria', telefone: '11987654321' },
    inicio: '2030-01-10T10:00:00-03:00',
    ...extra,
  });

function erro(r, status, codigo) {
  assert.equal(r.status, status);
  assert.equal(r.corpo.erro.codigo, codigo);
  assert.equal(typeof r.corpo.erro.mensagem, 'string');
}

test('lista os profissionais', async () => {
  const r = await chamar('GET', '/profissionais');
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo, {
    profissionais: [
      { id: 'p-1', nome: 'Dra. Ana Souza', especialidade: 'obstetrícia' },
      { id: 'p-2', nome: 'Dr. Bruno Lima', especialidade: 'nutrição' },
    ],
  });
});

test('agenda com duração padrão e personalizada', async () => {
  const r = await agendar({ inicio: '2030-02-01T08:00:00-03:00' });
  assert.equal(r.status, 201);
  assert.equal(r.corpo.status, 'agendada');
  assert.equal(r.corpo.duracaoMinutos, 30);
  assert.equal(r.corpo.profissionalId, 'p-1');
  assert.deepEqual(r.corpo.paciente, { nome: 'Maria', telefone: '11987654321' });
  assert.ok(!('pacienteNome' in r.corpo));
  assert.equal(r.corpo.inicio, '2030-02-01T08:00:00-03:00');
  assert.ok(r.corpo.id);
  const longa = await agendar({ inicio: '2030-02-02T08:00:00-03:00', duracaoMinutos: 60 });
  assert.equal(longa.corpo.duracaoMinutos, 60);
});

test('conflito de horário, adjacência, outro profissional e cancelada', async () => {
  const inicio = '2030-03-01T10:00:00-03:00';
  const primeira = await agendar({ inicio });
  assert.equal(primeira.status, 201);
  erro(await agendar({ inicio: '2030-03-01T10:15:00-03:00' }), 409, 'HORARIO_OCUPADO');
  erro(await agendar({ inicio: '2030-03-01T13:00:00Z', duracaoMinutos: 15 }), 409, 'HORARIO_OCUPADO');
  erro(await agendar({ inicio: '2030-03-01T09:45:00-03:00' }), 409, 'HORARIO_OCUPADO');
  assert.equal((await agendar({ inicio: '2030-03-01T10:30:00-03:00' })).status, 201);
  assert.equal((await agendar({ inicio: '2030-03-01T09:30:00-03:00' })).status, 201);
  assert.equal((await agendar({ inicio, profissionalId: 'p-2' })).status, 201);

  await chamar('POST', `/consultas/${primeira.corpo.id}/cancelar`, {});
  assert.equal((await agendar({ inicio })).status, 201);
});

test('erros de validação e profissional inexistente', async () => {
  erro(await agendar({ profissionalId: 'p-9' }), 404, 'PROFISSIONAL_NAO_ENCONTRADO');
  for (const extra of [
    { profissionalId: undefined },
    { paciente: undefined },
    { paciente: null },
    { paciente: 'Maria' },
    { paciente: [] },
    { paciente: { telefone: '11987654321' } },
    { paciente: { nome: '   ', telefone: '11987654321' } },
    { paciente: { nome: 5, telefone: '11987654321' } },
    { paciente: { nome: 'Maria' } },
    { paciente: { nome: 'Maria', telefone: 11987654321 } },
    { paciente: { nome: 'Maria', telefone: '119876543' } },
    { paciente: { nome: 'Maria', telefone: '119876543210' } },
    { paciente: { nome: 'Maria', telefone: '(11) 98765-4321' } },
    { paciente: { nome: 'Maria', telefone: '+5511987654321' } },
    { pacienteNome: 'Maria' },
    { paciente: undefined, pacienteNome: 'Maria' },
    { inicio: undefined },
    { inicio: '2030-01-10T10:00:00' },
    { inicio: '2030-02-30T10:00:00Z' },
    { inicio: 'amanhã' },
  ]) {
    erro(await agendar(extra), 400, 'DADOS_INVALIDOS');
  }
  erro(await chamar('POST', '/consultas', undefined, '{quebrado'), 400, 'DADOS_INVALIDOS');
  erro(await chamar('POST', '/consultas', undefined, '[]'), 400, 'DADOS_INVALIDOS');
  erro(await chamar('POST', '/consultas', undefined, 'null'), 400, 'DADOS_INVALIDOS');
  erro(await chamar('POST', '/consultas'), 400, 'DADOS_INVALIDOS');
});

test('só aceita duração de 15, 30 ou 60 minutos, em duracaoMinutos', async () => {
  for (const [i, duracaoMinutos] of [15, 30, 60].entries()) {
    const r = await agendar({ inicio: `2035-05-0${i + 1}T09:00:00-03:00`, duracaoMinutos });
    assert.equal(r.status, 201);
    assert.equal(r.corpo.duracaoMinutos, duracaoMinutos);
    assert.ok(!('duracaoMin' in r.corpo));
  }
  for (const duracaoMinutos of [0, 1, 20, 45, 90, 600, 1441, -15, 15.5, '30', null, true, [30]]) {
    erro(await agendar({ duracaoMinutos }), 400, 'DURACAO_INVALIDA');
  }
  // o nome antigo é ignorado: vale o padrão de 30 minutos
  const antigo = await agendar({ inicio: '2035-05-04T09:00:00-03:00', duracaoMin: 60 });
  assert.equal(antigo.corpo.duracaoMinutos, 30);
  // dados inválidos vêm antes; a duração, antes do profissional
  erro(await agendar({ profissionalId: 'p-9', duracaoMinutos: 20 }), 400, 'DURACAO_INVALIDA');
  erro(await agendar({ inicio: 'amanhã', duracaoMinutos: 20 }), 400, 'DADOS_INVALIDOS');
});

test('paciente com telefone fixo, nome aparado e presente em todas as respostas', async () => {
  const r = await agendar({
    inicio: '2030-04-01T08:00:00-03:00',
    paciente: { nome: '  Joana  ', telefone: '1133334444' },
  });
  assert.equal(r.status, 201);
  assert.deepEqual(r.corpo.paciente, { nome: 'Joana', telefone: '1133334444' });
  const lida = await chamar('GET', `/consultas/${r.corpo.id}`);
  assert.deepEqual(lida.corpo.paciente, { nome: 'Joana', telefone: '1133334444' });
  const lista = (await chamar('GET', '/consultas')).corpo.consultas;
  assert.ok(lista.every((c) => c.paciente.telefone && !('pacienteNome' in c)));
  const cancelada = await chamar('POST', `/consultas/${r.corpo.id}/cancelar`, {});
  assert.deepEqual(cancelada.corpo.paciente, { nome: 'Joana', telefone: '1133334444' });
});

test('lista com filtros por profissional e por dia de Brasília', async () => {
  // 2031-05-09 e 2031-05-10, dentro do expediente (08:00 às 18:00 em Brasília).
  const a = (await agendar({ inicio: '2031-05-09T16:00:00Z' })).corpo;
  const b = (await agendar({ inicio: '2031-05-10T11:00:00Z' })).corpo;
  const c = (await agendar({ inicio: '2031-05-10T11:00:00Z', profissionalId: 'p-2' })).corpo;

  const dia9 = await chamar('GET', '/consultas?data=2031-05-09');
  assert.deepEqual(dia9.corpo.consultas.map((x) => x.id), [a.id]);
  const dia10 = await chamar('GET', '/consultas?data=2031-05-10');
  assert.deepEqual(dia10.corpo.consultas.map((x) => x.id).sort(), [b.id, c.id].sort());
  const so2 = await chamar('GET', '/consultas?data=2031-05-10&profissionalId=p-2');
  assert.deepEqual(so2.corpo.consultas.map((x) => x.id), [c.id]);

  const todas = (await chamar('GET', '/consultas')).corpo.consultas;
  const datas = todas.map((x) => Date.parse(x.inicio));
  assert.deepEqual(datas, [...datas].sort((x, y) => x - y));
  assert.ok(todas.every((x) => !('inicioMs' in x)));
});

test('filtro de data inválido', async () => {
  for (const data of ['10/05/2031', '2031-02-30', '2031-5-1', '']) {
    erro(await chamar('GET', `/consultas?data=${data}`), 400, 'DADOS_INVALIDOS');
  }
});

test('busca consulta por id', async () => {
  const criada = (await agendar({ inicio: '2032-01-01T10:00:00-03:00' })).corpo;
  const r = await chamar('GET', `/consultas/${criada.id}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo, criada);
  erro(await chamar('GET', '/consultas/nao-existe'), 404, 'CONSULTA_NAO_ENCONTRADA');
});

test('cancelamento com e sem motivo, repetido e inexistente', async () => {
  const x = (await agendar({ inicio: '2032-02-01T10:00:00-03:00' })).corpo;
  const r = await chamar('POST', `/consultas/${x.id}/cancelar`, { motivo: 'Paciente desistiu' });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.status, 'cancelada');
  assert.equal(r.corpo.motivoCancelamento, 'Paciente desistiu');
  assert.equal((await chamar('GET', `/consultas/${x.id}`)).corpo.status, 'cancelada');
  erro(await chamar('POST', `/consultas/${x.id}/cancelar`, {}), 409, 'CONSULTA_JA_CANCELADA');

  const y = (await agendar({ inicio: '2032-02-02T10:00:00-03:00' })).corpo;
  const semCorpo = await chamar('POST', `/consultas/${y.id}/cancelar`);
  assert.equal(semCorpo.status, 200);
  assert.equal(semCorpo.corpo.motivoCancelamento, null);

  const z = (await agendar({ inicio: '2032-02-03T10:00:00-03:00' })).corpo;
  erro(await chamar('POST', `/consultas/${z.id}/cancelar`, { motivo: 7 }), 400, 'DADOS_INVALIDOS');
  assert.equal((await chamar('GET', `/consultas/${z.id}`)).corpo.status, 'agendada');

  erro(await chamar('POST', '/consultas/nao-existe/cancelar', {}), 404, 'CONSULTA_NAO_ENCONTRADA');
});

test('confirma uma consulta agendada', async () => {
  const a = (await agendar({ inicio: '2033-03-01T10:00:00-03:00' })).corpo;
  const r = await chamar('POST', `/consultas/${a.id}/confirmacao`);
  assert.equal(r.status, 200);
  assert.equal(r.corpo.id, a.id);
  assert.equal(r.corpo.status, 'confirmada');
  assert.equal((await chamar('GET', `/consultas/${a.id}`)).corpo.status, 'confirmada');

  erro(await chamar('POST', `/consultas/${a.id}/confirmacao`), 409, 'CONSULTA_NAO_CONFIRMAVEL');
  assert.equal((await chamar('GET', `/consultas/${a.id}`)).corpo.status, 'confirmada');

  // confirmada ainda ocupa o horário
  erro(await agendar({ inicio: '2033-03-01T10:00:00-03:00' }), 409, 'HORARIO_OCUPADO');

  // e pode ser cancelada, liberando o horário
  const c = await chamar('POST', `/consultas/${a.id}/cancelar`, { motivo: 'Paciente desistiu' });
  assert.equal(c.status, 200);
  assert.equal(c.corpo.status, 'cancelada');
  assert.equal((await agendar({ inicio: '2033-03-01T10:00:00-03:00' })).status, 201);
});

test('não confirma consulta cancelada nem inexistente', async () => {
  const a = (await agendar({ inicio: '2033-03-02T10:00:00-03:00' })).corpo;
  await chamar('POST', `/consultas/${a.id}/cancelar`, {});
  erro(await chamar('POST', `/consultas/${a.id}/confirmacao`), 409, 'CONSULTA_NAO_CONFIRMAVEL');
  assert.equal((await chamar('GET', `/consultas/${a.id}`)).corpo.status, 'cancelada');
  erro(await chamar('POST', '/consultas/nao-existe/confirmacao'), 404, 'CONSULTA_NAO_ENCONTRADA');
});

test('rotas inexistentes', async () => {
  erro(await chamar('GET', '/consultas/x/confirmacao'), 404, 'ROTA_INEXISTENTE');
  erro(await chamar('GET', '/nada'), 404, 'ROTA_INEXISTENTE');
  erro(await chamar('DELETE', '/consultas/x'), 404, 'ROTA_INEXISTENTE');
  erro(await chamar('GET', '/consultas/x/cancelar'), 404, 'ROTA_INEXISTENTE');
  erro(await chamar('POST', '/consultas/x/cancelamento', {}), 404, 'ROTA_INEXISTENTE');
  erro(await chamar('POST', '/profissionais', {}), 404, 'ROTA_INEXISTENTE');
});

test('só agenda dentro do expediente, 08:00 às 18:00 de Brasília', async () => {
  const dentro = [
    { inicio: '2034-04-03T08:00:00-03:00' },
    { inicio: '2034-04-03T17:30:00-03:00' },
    { inicio: '2034-04-04T11:00:00Z', duracaoMinutos: 60 },
    { inicio: '2034-04-04T20:45:00Z', duracaoMinutos: 15 },
  ];
  for (const extra of dentro) assert.equal((await agendar(extra)).status, 201);

  const fora = [
    { inicio: '2034-04-05T07:59:00-03:00' },
    { inicio: '2034-04-05T17:31:00-03:00' },
    { inicio: '2034-04-05T17:30:00-03:00', duracaoMinutos: 60 },
    { inicio: '2034-04-05T18:00:00-03:00' },
    { inicio: '2034-04-05T22:00:00-03:00', duracaoMinutos: 60 },
    { inicio: '2034-04-05T10:00:00Z' },
    { inicio: '2034-04-05T21:30:00Z' },
  ];
  for (const extra of fora) erro(await agendar(extra), 422, 'FORA_DO_EXPEDIENTE');

  // dados inválidos e profissional inexistente vêm antes; nada é gravado fora do expediente
  erro(await agendar({ inicio: '2034-04-05T07:00:00-03:00', duracaoMinutos: 0 }), 400, 'DURACAO_INVALIDA');
  erro(await agendar({ inicio: '2034-04-05T07:00:00-03:00', profissionalId: 'p-9' }), 404, 'PROFISSIONAL_NAO_ENCONTRADO');
  assert.deepEqual((await chamar('GET', '/consultas?data=2034-04-05')).corpo.consultas, []);
});
