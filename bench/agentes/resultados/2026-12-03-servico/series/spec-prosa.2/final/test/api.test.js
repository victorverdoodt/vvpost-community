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

async function chamar(metodo, caminho, corpo, bruto) {
  const r = await fetch(base + caminho, {
    method: metodo,
    headers: { 'content-type': 'application/json' },
    body: bruto ?? (corpo === undefined ? undefined : JSON.stringify(corpo)),
  });
  return { status: r.status, corpo: await r.json() };
}
const agendar = (extra = {}) =>
  chamar('POST', '/consultas', {
    profissionalId: 'p-1', paciente: { nome: 'Maria', telefone: '11999998888' }, inicio: '2026-12-03T10:00:00-03:00', ...extra,
  });
const erro = (r, status, codigo) => {
  assert.equal(r.status, status);
  assert.equal(r.corpo.erro.codigo, codigo);
  assert.equal(typeof r.corpo.erro.mensagem, 'string');
};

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

test('agenda com duração padrão e consulta por id', async () => {
  const r = await agendar({ paciente: { nome: 'Ana', telefone: '1133334444' } });
  assert.equal(r.status, 201);
  assert.equal(r.corpo.duracaoMinutos, 30);
  assert.equal('duracaoMin' in r.corpo, false);
  assert.equal(r.corpo.status, 'agendada');
  assert.equal(r.corpo.inicio, '2026-12-03T10:00:00-03:00');
  assert.deepEqual(Object.keys(r.corpo).sort(), ['duracaoMinutos', 'id', 'inicio', 'paciente', 'profissionalId', 'status']);
  assert.deepEqual(r.corpo.paciente, { nome: 'Ana', telefone: '1133334444' });
  const g = await chamar('GET', `/consultas/${r.corpo.id}`);
  assert.deepEqual(g.corpo, r.corpo);
});

test('validação e profissional inexistente', async () => {
  erro(await agendar({ paciente: { nome: '', telefone: '11999998888' } }), 400, 'DADOS_INVALIDOS');
  erro(await agendar({ paciente: { nome: 'Ana' } }), 400, 'DADOS_INVALIDOS');
  for (const telefone of ['123456789', '123456789012', '(11)99999-8888', '11 99999888', 11999998888, null]) {
    erro(await agendar({ paciente: { nome: 'Ana', telefone } }), 400, 'DADOS_INVALIDOS');
  }
  erro(await agendar({ paciente: 'Ana' }), 400, 'DADOS_INVALIDOS');
  erro(await agendar({ paciente: null }), 400, 'DADOS_INVALIDOS');
  erro(await agendar({ paciente: [] }), 400, 'DADOS_INVALIDOS');
  erro(await agendar({ paciente: undefined }), 400, 'DADOS_INVALIDOS');
  erro(await agendar({ pacienteNome: 'Maria' }), 400, 'DADOS_INVALIDOS');
  erro(await agendar({ inicio: '2026-12-03T10:00:00' }), 400, 'DADOS_INVALIDOS');
  erro(await agendar({ inicio: '2026-02-30T10:00:00-03:00' }), 400, 'DADOS_INVALIDOS');
  erro(await agendar({ inicio: 123 }), 400, 'DADOS_INVALIDOS');
  erro(await agendar({ duracaoMin: 30 }), 400, 'DADOS_INVALIDOS');
  for (const d of [0, '30', 1.5, 45, 90, null]) erro(await agendar({ duracaoMinutos: d }), 400, 'DURACAO_INVALIDA');
  erro(await chamar('POST', '/consultas', undefined, 'isto nao e json'), 400, 'DADOS_INVALIDOS');
  erro(await chamar('POST', '/consultas', []), 400, 'DADOS_INVALIDOS');
  erro(await agendar({ profissionalId: 'p-9' }), 404, 'PROFISSIONAL_NAO_ENCONTRADO');
});

test('conflito de horário, bordas e cancelamento libera o horário', async () => {
  const a = await agendar({ profissionalId: 'p-2', inicio: '2026-12-10T13:00:00Z', duracaoMinutos: 60 });
  assert.equal(a.status, 201);
  erro(await agendar({ profissionalId: 'p-2', inicio: '2026-12-10T13:59:00Z' }), 409, 'HORARIO_OCUPADO');
  erro(await agendar({ profissionalId: 'p-2', inicio: '2026-12-10T10:30:00-03:00' }), 409, 'HORARIO_OCUPADO');
  assert.equal((await agendar({ profissionalId: 'p-2', inicio: '2026-12-10T14:00:00Z' })).status, 201);
  assert.equal((await agendar({ profissionalId: 'p-2', inicio: '2026-12-10T12:30:00Z' })).status, 201);
  assert.equal((await agendar({ profissionalId: 'p-1', inicio: '2026-12-10T13:00:00Z' })).status, 201);
  await chamar('POST', `/consultas/${a.corpo.id}/cancelar`, {});
  assert.equal((await agendar({ profissionalId: 'p-2', inicio: '2026-12-10T13:15:00Z' })).status, 201);
});

test('filtros por profissional e por data em Brasília', async () => {
  const x = await agendar({ profissionalId: 'p-2', inicio: '2026-12-19T11:00:00Z' }); // 19/12 08:00 em Brasília
  const y = await agendar({ profissionalId: 'p-2', inicio: '2026-12-20T12:00:00Z' }); // 20/12 09:00
  const ids = async (q) => (await chamar('GET', `/consultas${q}`)).corpo.consultas.map((c) => c.id);
  assert.deepEqual(await ids('?data=2026-12-19&profissionalId=p-2'), [x.corpo.id]);
  assert.deepEqual(await ids('?data=2026-12-20'), [y.corpo.id]);
  assert.deepEqual(await ids('?data=2026-12-19&profissionalId=p-1'), []);
  assert.ok((await ids('')).length >= 2);
  assert.ok((await ids('?profissionalId=p-2')).includes(y.corpo.id));
  erro(await chamar('GET', '/consultas?data=19-12-2026'), 400, 'DADOS_INVALIDOS');
});

test('cancelamento', async () => {
  const c = await agendar({ inicio: '2027-01-05T10:00:00-03:00' });
  const r = await chamar('POST', `/consultas/${c.corpo.id}/cancelar`, { motivo: 'Paciente desistiu' });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.status, 'cancelada');
  assert.equal(r.corpo.motivoCancelamento, 'Paciente desistiu');
  assert.equal((await chamar('GET', `/consultas/${c.corpo.id}`)).corpo.status, 'cancelada');
  erro(await chamar('POST', `/consultas/${c.corpo.id}/cancelar`, {}), 409, 'CONSULTA_JA_CANCELADA');
  erro(await chamar('POST', '/consultas/nao-existe/cancelar', {}), 404, 'CONSULTA_NAO_ENCONTRADA');
  erro(await chamar('POST', `/consultas/${c.corpo.id}/cancelamento`, {}), 404, 'ROTA_INEXISTENTE');
  const d = await agendar({ inicio: '2027-01-06T10:00:00-03:00' });
  const sem = await chamar('POST', `/consultas/${d.corpo.id}/cancelar`);
  assert.equal(sem.status, 200);
  assert.equal(sem.corpo.motivoCancelamento, null);
  const e = await agendar({ inicio: '2027-01-07T10:00:00-03:00' });
  erro(await chamar('POST', `/consultas/${e.corpo.id}/cancelar`, { motivo: 5 }), 400, 'DADOS_INVALIDOS');
});

test('consulta inexistente e rotas inexistentes', async () => {
  erro(await chamar('GET', '/consultas/xyz'), 404, 'CONSULTA_NAO_ENCONTRADA');
  erro(await chamar('GET', '/nada'), 404, 'ROTA_INEXISTENTE');
  erro(await chamar('DELETE', '/consultas'), 404, 'ROTA_INEXISTENTE');
  erro(await chamar('GET', '/consultas/a/b/c'), 404, 'ROTA_INEXISTENTE');
});

test('confirma uma consulta agendada', async () => {
  const c = (await agendar({ inicio: '2027-01-10T10:00:00-03:00' })).corpo;
  const r = await chamar('POST', `/consultas/${c.id}/confirmacao`);
  assert.equal(r.status, 200);
  assert.equal(r.corpo.status, 'confirmada');
  assert.equal((await chamar('GET', `/consultas/${c.id}`)).corpo.status, 'confirmada');
});

test('confirmar consulta confirmada ou cancelada dá 409 e não muda o status', async () => {
  const a = (await agendar({ inicio: '2027-01-11T10:00:00-03:00' })).corpo;
  await chamar('POST', `/consultas/${a.id}/confirmacao`);
  erro(await chamar('POST', `/consultas/${a.id}/confirmacao`), 409, 'CONSULTA_NAO_CONFIRMAVEL');
  assert.equal((await chamar('GET', `/consultas/${a.id}`)).corpo.status, 'confirmada');
  const b = (await agendar({ inicio: '2027-01-12T10:00:00-03:00' })).corpo;
  await chamar('POST', `/consultas/${b.id}/cancelar`);
  erro(await chamar('POST', `/consultas/${b.id}/confirmacao`), 409, 'CONSULTA_NAO_CONFIRMAVEL');
  assert.equal((await chamar('GET', `/consultas/${b.id}`)).corpo.status, 'cancelada');
});

test('confirmar id inexistente dá 404; GET na rota dá ROTA_INEXISTENTE', async () => {
  erro(await chamar('POST', '/consultas/nao-existe/confirmacao'), 404, 'CONSULTA_NAO_ENCONTRADA');
  erro(await chamar('GET', '/consultas/x/confirmacao'), 404, 'ROTA_INEXISTENTE');
});

test('consulta confirmada ocupa o horário e pode ser cancelada', async () => {
  const c = (await agendar({ inicio: '2027-01-13T10:00:00-03:00' })).corpo;
  await chamar('POST', `/consultas/${c.id}/confirmacao`);
  erro(await agendar({ inicio: '2027-01-13T10:15:00-03:00' }), 409, 'HORARIO_OCUPADO');
  const r = await chamar('POST', `/consultas/${c.id}/cancelar`);
  assert.equal(r.corpo.status, 'cancelada');
  assert.equal((await agendar({ inicio: '2027-01-13T10:15:00-03:00' })).status, 201);
});

test('só agenda dentro do expediente, 08:00 às 18:00 em Brasília', async () => {
  const dia = '2027-02-01';
  assert.equal((await agendar({ inicio: `${dia}T08:00:00-03:00` })).status, 201);
  assert.equal((await agendar({ inicio: `${dia}T17:30:00-03:00` })).status, 201); // termina às 18:00
  assert.equal((await agendar({ profissionalId: 'p-2', inicio: `${dia}T14:00:00Z`, duracaoMinutos: 60 })).status, 201); // 11:00 BRT
  erro(await agendar({ inicio: `${dia}T07:59:00-03:00` }), 422, 'FORA_DO_EXPEDIENTE');
  erro(await agendar({ inicio: `${dia}T17:31:00-03:00` }), 422, 'FORA_DO_EXPEDIENTE');
  erro(await agendar({ inicio: `${dia}T17:30:00-03:00`, duracaoMinutos: 60 }), 422, 'FORA_DO_EXPEDIENTE');
  erro(await agendar({ inicio: `${dia}T18:00:00-03:00` }), 422, 'FORA_DO_EXPEDIENTE');
  erro(await agendar({ inicio: `${dia}T23:30:00-03:00`, duracaoMinutos: 60 }), 422, 'FORA_DO_EXPEDIENTE');
  // O fuso do pedido não importa: vale o horário de Brasília (11:00Z = 08:00; 10:59Z = 07:59).
  assert.equal((await agendar({ profissionalId: 'p-2', inicio: `${dia}T11:00:00Z` })).status, 201);
  erro(await agendar({ profissionalId: 'p-2', inicio: `${dia}T10:59:00Z` }), 422, 'FORA_DO_EXPEDIENTE');
  // Dado inválido e profissional desconhecido vêm antes do expediente.
  erro(await agendar({ inicio: `${dia}T06:00:00-03:00`, duracaoMinutos: 0 }), 400, 'DURACAO_INVALIDA');
  erro(await agendar({ profissionalId: 'p-9', inicio: `${dia}T06:00:00-03:00` }), 404, 'PROFISSIONAL_NAO_ENCONTRADO');
});
