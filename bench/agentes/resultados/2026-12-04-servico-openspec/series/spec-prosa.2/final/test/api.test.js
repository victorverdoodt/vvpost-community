import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { criarServidor } from '../src/app.js';

let servidor, base;

async function fechar() {
  if (servidor) await new Promise((r) => servidor.close(r));
  servidor = null;
}

beforeEach(async () => {
  await fechar();
  servidor = criarServidor();
  await new Promise((r) => servidor.listen(0, r));
  base = 'http://localhost:' + servidor.address().port;
});
after(fechar);

async function req(metodo, caminho, corpo) {
  const r = await fetch(base + caminho, {
    method: metodo,
    headers: { 'Content-Type': 'application/json' },
    body: corpo === undefined ? undefined : typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
  });
  return { status: r.status, corpo: await r.json() };
}

const nova = (extra = {}) => ({
  profissionalId: 'p-1',
  paciente: { nome: 'Maria', telefone: '11912345678' },
  inicio: '2026-12-10T10:00:00-03:00',
  ...extra,
});

test('lista os profissionais', async () => {
  const r = await req('GET', '/profissionais');
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo.profissionais, [
    { id: 'p-1', nome: 'Dra. Ana Souza', especialidade: 'obstetrícia' },
    { id: 'p-2', nome: 'Dr. Bruno Lima', especialidade: 'nutrição' },
  ]);
});

test('agenda com duração padrão de 30 minutos', async () => {
  const r = await req('POST', '/consultas', nova());
  assert.equal(r.status, 201);
  assert.ok(r.corpo.id);
  assert.deepEqual({ ...r.corpo, id: undefined }, { ...nova(), id: undefined, duracaoMinutos: 30, status: 'agendada' });
});

test('aceita duração de 15, 30 e 60 minutos e devolve duracaoMinutos', async () => {
  for (const [i, duracaoMinutos] of [15, 30, 60].entries()) {
    const inicio = `2026-12-1${i}T10:00:00-03:00`;
    const r = await req('POST', '/consultas', nova({ inicio, duracaoMinutos }));
    assert.equal(r.status, 201);
    assert.equal(r.corpo.duracaoMinutos, duracaoMinutos);
    assert.equal((await req('GET', '/consultas/' + r.corpo.id)).corpo.duracaoMinutos, duracaoMinutos);
  }
  assert.ok((await req('GET', '/consultas')).corpo.consultas.every((c) => c.duracaoMinutos && !('duracaoMin' in c)));
});

test('duração fora de 15, 30 e 60 é DURACAO_INVALIDA', async () => {
  for (const duracaoMinutos of [0, 10, 45, 90, 120, 1.5, '30', null, true]) {
    const r = await req('POST', '/consultas', nova({ duracaoMinutos }));
    assert.equal(r.status, 400, String(duracaoMinutos));
    assert.equal(r.corpo.erro.codigo, 'DURACAO_INVALIDA');
  }
});

test('o nome antigo duracaoMin é ignorado', async () => {
  const r = await req('POST', '/consultas', nova({ duracaoMin: 60 }));
  assert.equal(r.status, 201);
  assert.equal(r.corpo.duracaoMinutos, 30);
  assert.equal(r.corpo.duracaoMin, undefined);
});

test('aceita telefone de 10 e de 11 dígitos e devolve o paciente', async () => {
  const fixo = await req('POST', '/consultas', nova({ paciente: { nome: 'Rita', telefone: '1134567890' } }));
  assert.equal(fixo.status, 201);
  assert.deepEqual(fixo.corpo.paciente, { nome: 'Rita', telefone: '1134567890' });
  assert.equal(fixo.corpo.pacienteNome, undefined);
  const lido = await req('GET', '/consultas/' + fixo.corpo.id);
  assert.deepEqual(lido.corpo.paciente, { nome: 'Rita', telefone: '1134567890' });
});

test('conflito de horário, com encostar permitido e outro profissional livre', async () => {
  await req('POST', '/consultas', nova());
  const conflito = await req('POST', '/consultas', nova({ inicio: '2026-12-10T10:15:00-03:00' }));
  assert.equal(conflito.status, 409);
  assert.equal(conflito.corpo.erro.codigo, 'HORARIO_OCUPADO');
  // mesmo instante expresso em UTC
  assert.equal((await req('POST', '/consultas', nova({ inicio: '2026-12-10T13:00:00Z' }))).status, 409);
  assert.equal((await req('POST', '/consultas', nova({ inicio: '2026-12-10T10:30:00-03:00' }))).status, 201);
  assert.equal((await req('POST', '/consultas', nova({ inicio: '2026-12-10T09:30:00-03:00' }))).status, 201);
  assert.equal((await req('POST', '/consultas', nova({ profissionalId: 'p-2' }))).status, 201);
});

test('profissional inexistente', async () => {
  const r = await req('POST', '/consultas', nova({ profissionalId: 'p-9' }));
  assert.equal(r.status, 404);
  assert.equal(r.corpo.erro.codigo, 'PROFISSIONAL_NAO_ENCONTRADO');
});

test('dados inválidos', async () => {
  const casos = [
    '{quebrado',
    '[]',
    nova({ paciente: { nome: '', telefone: '11912345678' } }),
    nova({ paciente: undefined }),
    nova({ paciente: 'Maria' }),
    nova({ paciente: null }),
    nova({ paciente: { nome: 'Maria' } }),
    nova({ paciente: { nome: 'Maria', telefone: '119123456' } }),
    nova({ paciente: { nome: 'Maria', telefone: '119123456789' } }),
    nova({ paciente: { nome: 'Maria', telefone: '(11) 91234-5678' } }),
    nova({ paciente: { nome: 'Maria', telefone: '+5511912345678' } }),
    nova({ paciente: { nome: 'Maria', telefone: 11912345678 } }),
    nova({ pacienteNome: 'Maria' }),
    nova({ profissionalId: undefined }),
    nova({ inicio: '2026-12-10T10:00:00' }),
    nova({ inicio: '2026-02-30T10:00:00Z' }),
    nova({ inicio: 'amanhã' }),
  ];
  for (const corpo of casos) {
    const r = await req('POST', '/consultas', corpo);
    assert.equal(r.status, 400, JSON.stringify(corpo));
    assert.equal(r.corpo.erro.codigo, 'DADOS_INVALIDOS');
  }
});

test('lista e filtra por profissional e data (Brasília)', async () => {
  await req('POST', '/consultas', nova({ inicio: '2026-12-10T10:00:00-03:00' }));
  await req('POST', '/consultas', nova({ profissionalId: 'p-2', inicio: '2026-12-10T10:00:00-03:00' }));
  // 17:00 UTC é 14:00 em Brasília, ainda dia 10
  await req('POST', '/consultas', nova({ inicio: '2026-12-10T17:00:00Z' }));
  await req('POST', '/consultas', nova({ inicio: '2026-12-11T12:00:00-03:00' }));
  assert.equal((await req('GET', '/consultas')).corpo.consultas.length, 4);
  assert.equal((await req('GET', '/consultas?profissionalId=p-2')).corpo.consultas.length, 1);
  assert.equal((await req('GET', '/consultas?data=2026-12-10')).corpo.consultas.length, 3);
  assert.equal((await req('GET', '/consultas?data=2026-12-10&profissionalId=p-1')).corpo.consultas.length, 2);
  assert.equal((await req('GET', '/consultas?data=2026-12-12')).corpo.consultas.length, 0);
  const ruim = await req('GET', '/consultas?data=10/12/2026');
  assert.equal(ruim.status, 400);
  assert.equal(ruim.corpo.erro.codigo, 'DADOS_INVALIDOS');
});

test('busca por id', async () => {
  const { corpo: c } = await req('POST', '/consultas', nova());
  assert.deepEqual((await req('GET', '/consultas/' + c.id)).corpo, c);
  const r = await req('GET', '/consultas/nao-existe');
  assert.equal(r.status, 404);
  assert.equal(r.corpo.erro.codigo, 'CONSULTA_NAO_ENCONTRADA');
});

test('cancela, recusa novo cancelamento e libera o horário', async () => {
  const { corpo: c } = await req('POST', '/consultas', nova());
  const url = '/consultas/' + c.id + '/cancelar';
  const r = await req('POST', url, { motivo: 'paciente desistiu' });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.status, 'cancelada');
  assert.equal(r.corpo.motivoCancelamento, 'paciente desistiu');
  assert.equal((await req('GET', '/consultas/' + c.id)).corpo.status, 'cancelada');
  const deNovo = await req('POST', url, {});
  assert.equal(deNovo.status, 409);
  assert.equal(deNovo.corpo.erro.codigo, 'CONSULTA_JA_CANCELADA');
  assert.equal((await req('POST', '/consultas', nova())).status, 201);
});

test('cancela sem corpo e valida o motivo', async () => {
  const { corpo: c } = await req('POST', '/consultas', nova());
  const url = '/consultas/' + c.id + '/cancelar';
  assert.equal((await req('POST', url, { motivo: 5 })).status, 400);
  const r = await req('POST', url);
  assert.equal(r.status, 200);
  assert.equal(r.corpo.motivoCancelamento, undefined);
  assert.equal((await req('POST', '/consultas/x/cancelar', {})).corpo.erro.codigo, 'CONSULTA_NAO_ENCONTRADA');
});

test('confirma consulta agendada e recusa os outros estados', async () => {
  const { corpo: c } = await req('POST', '/consultas', nova());
  const url = '/consultas/' + c.id + '/confirmacao';
  const r = await req('POST', url);
  assert.equal(r.status, 200);
  assert.equal(r.corpo.status, 'confirmada');
  assert.equal((await req('GET', '/consultas/' + c.id)).corpo.status, 'confirmada');
  const deNovo = await req('POST', url);
  assert.equal(deNovo.status, 409);
  assert.equal(deNovo.corpo.erro.codigo, 'CONSULTA_NAO_CONFIRMAVEL');
  assert.equal((await req('POST', '/consultas', nova())).corpo.erro.codigo, 'HORARIO_OCUPADO');
  const canc = await req('POST', '/consultas/' + c.id + '/cancelar');
  assert.equal(canc.status, 200);
  assert.equal(canc.corpo.status, 'cancelada');
  assert.equal((await req('POST', url)).corpo.erro.codigo, 'CONSULTA_NAO_CONFIRMAVEL');
});

test('confirmar id inexistente', async () => {
  const r = await req('POST', '/consultas/x/confirmacao');
  assert.equal(r.status, 404);
  assert.equal(r.corpo.erro.codigo, 'CONSULTA_NAO_ENCONTRADA');
});

test('só agenda dentro do expediente de 08:00 às 18:00 (Brasília)', async () => {
  const agendar = (inicio, duracaoMinutos) => req('POST', '/consultas', nova({ inicio, duracaoMinutos }));
  assert.equal((await agendar('2026-12-10T08:00:00-03:00')).status, 201);
  assert.equal((await agendar('2026-12-10T17:30:00-03:00')).status, 201);
  assert.equal((await agendar('2026-12-10T11:00:00Z')).status, 409);
  const fora = [
    ['2026-12-10T07:59:00-03:00'],
    ['2026-12-10T17:45:00-03:00'],
    ['2026-12-10T18:00:00-03:00'],
    ['2026-12-10T21:00:00Z'],
    ['2026-12-10T04:00:00-06:00'],
    ['2026-12-10T17:15:00-03:00', 60],
    ['2026-12-10T23:30:00-03:00', 60],
  ];
  for (const [inicio, duracaoMinutos] of fora) {
    const r = await agendar(inicio, duracaoMinutos);
    assert.equal(r.status, 422, inicio);
    assert.equal(r.corpo.erro.codigo, 'FORA_DO_EXPEDIENTE');
  }
  const ateAsDezoito = nova({ profissionalId: 'p-2', inicio: '2026-12-10T17:00:00-03:00', duracaoMinutos: 60 });
  assert.equal((await req('POST', '/consultas', ateAsDezoito)).status, 201);
  const semProf = await req('POST', '/consultas', nova({ profissionalId: 'p-9', inicio: '2026-12-10T03:00:00-03:00' }));
  assert.equal(semProf.status, 404);
});

test('rota inexistente', async () => {
  for (const [m, p] of [['GET', '/nada'], ['DELETE', '/consultas'], ['GET', '/consultas/a/cancelar'], ['POST', '/consultas/a/cancelamento']]) {
    const r = await req(m, p);
    assert.equal(r.status, 404, m + ' ' + p);
    assert.equal(r.corpo.erro.codigo, 'ROTA_INEXISTENTE');
  }
});
