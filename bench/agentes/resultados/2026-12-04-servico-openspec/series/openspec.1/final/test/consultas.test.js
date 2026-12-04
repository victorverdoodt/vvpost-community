import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { iniciar, consultaValida } from './ajuda.js';

let api;
beforeEach(async () => {
  api = await iniciar();
});
afterEach(() => api.fechar());

const agendar = (extra) => api.req('POST', '/consultas', consultaValida(extra));

test('agenda com duração padrão de 30 minutos', async () => {
  const { status, corpo } = await agendar();
  assert.equal(status, 201);
  assert.equal(typeof corpo.id, 'string');
  assert.deepEqual(
    { ...corpo, id: undefined },
    {
      id: undefined,
      profissionalId: 'p-1',
      paciente: { nome: 'Maria', telefone: '11987654321' },
      inicio: '2026-12-10T09:00:00-03:00',
      duracaoMinutos: 30,
      status: 'agendada',
    },
  );
});

test('agenda com duração informada e ids únicos', async () => {
  const a = await agendar({ duracaoMinutos: 60 });
  const b = await agendar({ inicio: '2026-12-10T12:00:00-03:00' });
  assert.equal(a.corpo.duracaoMinutos, 60);
  assert.equal(a.corpo.duracaoMin, undefined);
  assert.notEqual(a.corpo.id, b.corpo.id);
});

test('rejeita dados inválidos com 400 DADOS_INVALIDOS', async () => {
  const invalidos = [
    consultaValida({ inicio: '2026-12-10T09:00:00' }),
    consultaValida({ inicio: '2026-02-30T09:00:00Z' }),
    consultaValida({ inicio: 123 }),
    consultaValida({ duracaoMin: 30 }),
    consultaValida({ duracaoMin: 30, duracaoMinutos: 30 }),
    consultaValida({ paciente: { nome: '', telefone: '11987654321' } }),
    consultaValida({ paciente: { telefone: '11987654321' } }),
    consultaValida({ paciente: { nome: 'Maria' } }),
    consultaValida({ paciente: { nome: 'Maria', telefone: '(11) 98765-4321' } }),
    consultaValida({ paciente: { nome: 'Maria', telefone: '119876543' } }),
    consultaValida({ paciente: { nome: 'Maria', telefone: '119876543210' } }),
    consultaValida({ paciente: { nome: 'Maria', telefone: 11987654321 } }),
    consultaValida({ paciente: 'Maria' }),
    consultaValida({ paciente: null }),
    consultaValida({ pacienteNome: 'Maria' }),
    { profissionalId: 'p-1', inicio: '2026-12-10T09:00:00Z' },
    { profissionalId: 'p-1', pacienteNome: 'Maria', inicio: '2026-12-10T09:00:00Z' },
    [],
  ];
  for (const corpo of invalidos) {
    const r = await api.req('POST', '/consultas', corpo);
    assert.equal(r.status, 400, JSON.stringify(corpo));
    assert.equal(r.corpo.erro.codigo, 'DADOS_INVALIDOS');
  }
});

test('aceita as durações 15, 30 e 60', async () => {
  const inicios = ['09:00', '10:00', '11:00'];
  for (const [i, duracaoMinutos] of [15, 30, 60].entries()) {
    const r = await agendar({ inicio: `2026-12-10T${inicios[i]}:00-03:00`, duracaoMinutos });
    assert.equal(r.status, 201);
    assert.equal(r.corpo.duracaoMinutos, duracaoMinutos);
  }
});

test('rejeita duração fora de 15, 30 e 60 com 400 DURACAO_INVALIDA', async () => {
  for (const duracaoMinutos of [0, 45, -15, 1.5, '30', null, 90]) {
    const r = await agendar({ duracaoMinutos });
    assert.equal(r.status, 400, String(duracaoMinutos));
    assert.equal(r.corpo.erro.codigo, 'DURACAO_INVALIDA');
  }
  assert.deepEqual((await api.req('GET', '/consultas')).corpo, { consultas: [] });
});

test('duracaoMinutos aparece nas demais rotas', async () => {
  const { corpo } = await agendar({ duracaoMinutos: 15 });
  const obtida = (await api.req('GET', `/consultas/${corpo.id}`)).corpo;
  assert.equal(obtida.duracaoMinutos, 15);
  assert.equal((await api.req('GET', '/consultas')).corpo.consultas[0].duracaoMinutos, 15);
  const conf = (await api.req('POST', `/consultas/${corpo.id}/confirmacao`)).corpo;
  assert.equal(conf.duracaoMinutos, 15);
  assert.equal(conf.duracaoMin, undefined);
  const canc = (await api.req('POST', `/consultas/${corpo.id}/cancelar`, {})).corpo;
  assert.equal(canc.duracaoMinutos, 15);
});

test('rejeita corpo ausente ou JSON malformado', async () => {
  const semCorpo = await api.req('POST', '/consultas');
  assert.equal(semCorpo.status, 400);
  assert.equal(semCorpo.corpo.erro.codigo, 'DADOS_INVALIDOS');
  const quebrado = await api.req('POST', '/consultas', '{ nao e json', { bruto: true });
  assert.equal(quebrado.status, 400);
  assert.equal(quebrado.corpo.erro.codigo, 'DADOS_INVALIDOS');
});

test('profissional desconhecido responde 404', async () => {
  const { status, corpo } = await agendar({ profissionalId: 'p-9' });
  assert.equal(status, 404);
  assert.equal(corpo.erro.codigo, 'PROFISSIONAL_NAO_ENCONTRADO');
});

test('sobreposição parcial responde 409 HORARIO_OCUPADO', async () => {
  await agendar();
  const { status, corpo } = await agendar({ inicio: '2026-12-10T09:15:00-03:00' });
  assert.equal(status, 409);
  assert.equal(corpo.erro.codigo, 'HORARIO_OCUPADO');
});

test('sobreposição considera fusos diferentes', async () => {
  await agendar();
  const { status } = await agendar({ inicio: '2026-12-10T12:10:00Z' });
  assert.equal(status, 409);
});

test('consulta adjacente é aceita', async () => {
  await agendar();
  assert.equal((await agendar({ inicio: '2026-12-10T09:30:00-03:00' })).status, 201);
  assert.equal((await agendar({ inicio: '2026-12-10T08:30:00-03:00' })).status, 201);
});

test('outro profissional no mesmo horário é aceito', async () => {
  await agendar();
  assert.equal((await agendar({ profissionalId: 'p-2' })).status, 201);
});

test('horário de consulta cancelada fica livre', async () => {
  const { corpo } = await agendar();
  await api.req('POST', `/consultas/${corpo.id}/cancelar`, {});
  assert.equal((await agendar()).status, 201);
});

test('GET /consultas lista e filtra por profissional', async () => {
  await agendar();
  await agendar({ profissionalId: 'p-2' });
  const todas = await api.req('GET', '/consultas');
  assert.equal(todas.status, 200);
  assert.equal(todas.corpo.consultas.length, 2);
  const so = await api.req('GET', '/consultas?profissionalId=p-1');
  assert.deepEqual(so.corpo.consultas.map((c) => c.profissionalId), ['p-1']);
  const nenhum = await api.req('GET', '/consultas?profissionalId=p-9');
  assert.deepEqual(nenhum.corpo, { consultas: [] });
});

test('GET /consultas filtra por data no horário de Brasília', async () => {
  await agendar({ inicio: '2026-12-11T05:00:00+14:00' }); // 12:00 de 10/12 em Brasília
  await agendar({ inicio: '2026-12-11T12:00:00Z', profissionalId: 'p-2' }); // 09:00 de 11/12
  const dia10 = await api.req('GET', '/consultas?data=2026-12-10');
  assert.equal(dia10.corpo.consultas.length, 1);
  assert.equal(dia10.corpo.consultas[0].inicio, '2026-12-11T05:00:00+14:00');
  const dia11 = await api.req('GET', '/consultas?data=2026-12-11');
  assert.equal(dia11.corpo.consultas.length, 1);
  assert.equal(dia11.corpo.consultas[0].profissionalId, 'p-2');
  const combinado = await api.req('GET', '/consultas?data=2026-12-11&profissionalId=p-1');
  assert.deepEqual(combinado.corpo, { consultas: [] });
});

test('GET /consultas com data inválida responde 400', async () => {
  for (const data of ['10/12/2026', '2026-13-01', '2026-02-30']) {
    const r = await api.req('GET', `/consultas?data=${encodeURIComponent(data)}`);
    assert.equal(r.status, 400, data);
    assert.equal(r.corpo.erro.codigo, 'DADOS_INVALIDOS');
  }
});

test('GET /consultas/{id} devolve a consulta ou 404', async () => {
  const { corpo } = await agendar();
  const achada = await api.req('GET', `/consultas/${corpo.id}`);
  assert.equal(achada.status, 200);
  assert.deepEqual(achada.corpo, corpo);
  const ausente = await api.req('GET', '/consultas/inexistente');
  assert.equal(ausente.status, 404);
  assert.equal(ausente.corpo.erro.codigo, 'CONSULTA_NAO_ENCONTRADA');
});

test('cancela com motivo', async () => {
  const { corpo } = await agendar();
  const r = await api.req('POST', `/consultas/${corpo.id}/cancelar`, { motivo: 'Paciente desistiu' });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.status, 'cancelada');
  assert.equal(r.corpo.motivoCancelamento, 'Paciente desistiu');
  const lida = await api.req('GET', `/consultas/${corpo.id}`);
  assert.equal(lida.corpo.status, 'cancelada');
});

test('o caminho antigo /cancelamento não cancela', async () => {
  const { corpo } = await agendar();
  const r = await api.req('POST', `/consultas/${corpo.id}/cancelamento`, {});
  assert.equal(r.status, 404);
  assert.equal(r.corpo.erro.codigo, 'ROTA_INEXISTENTE');
  const lida = await api.req('GET', `/consultas/${corpo.id}`);
  assert.equal(lida.corpo.status, 'agendada');
});

test('cancela sem corpo, com motivoCancelamento nulo', async () => {
  const { corpo } = await agendar();
  const r = await api.req('POST', `/consultas/${corpo.id}/cancelar`);
  assert.equal(r.status, 200);
  assert.equal(r.corpo.status, 'cancelada');
  assert.equal(r.corpo.motivoCancelamento, null);
});

test('cancelar duas vezes responde 409 CONSULTA_JA_CANCELADA', async () => {
  const { corpo } = await agendar();
  await api.req('POST', `/consultas/${corpo.id}/cancelar`, {});
  const r = await api.req('POST', `/consultas/${corpo.id}/cancelar`, {});
  assert.equal(r.status, 409);
  assert.equal(r.corpo.erro.codigo, 'CONSULTA_JA_CANCELADA');
});

test('cancelar id inexistente responde 404; motivo não textual responde 400', async () => {
  const ausente = await api.req('POST', '/consultas/nada/cancelar', {});
  assert.equal(ausente.status, 404);
  assert.equal(ausente.corpo.erro.codigo, 'CONSULTA_NAO_ENCONTRADA');
  const { corpo } = await agendar();
  const ruim = await api.req('POST', `/consultas/${corpo.id}/cancelar`, { motivo: 5 });
  assert.equal(ruim.status, 400);
  assert.equal(ruim.corpo.erro.codigo, 'DADOS_INVALIDOS');
});

test('confirma consulta agendada', async () => {
  const { corpo } = await agendar();
  const r = await api.req('POST', `/consultas/${corpo.id}/confirmacao`);
  assert.equal(r.status, 200);
  assert.equal(r.corpo.status, 'confirmada');
  assert.equal(r.corpo.id, corpo.id);
  const lida = await api.req('GET', `/consultas/${corpo.id}`);
  assert.equal(lida.corpo.status, 'confirmada');
});

test('confirmar consulta confirmada ou cancelada responde 409 CONSULTA_NAO_CONFIRMAVEL', async () => {
  const confirmada = (await agendar()).corpo;
  await api.req('POST', `/consultas/${confirmada.id}/confirmacao`);
  const dupla = await api.req('POST', `/consultas/${confirmada.id}/confirmacao`);
  assert.equal(dupla.status, 409);
  assert.equal(dupla.corpo.erro.codigo, 'CONSULTA_NAO_CONFIRMAVEL');
  const lidaConfirmada = await api.req('GET', `/consultas/${confirmada.id}`);
  assert.equal(lidaConfirmada.corpo.status, 'confirmada');

  const cancelada = (await agendar({ inicio: '2026-12-10T10:00:00-03:00' })).corpo;
  await api.req('POST', `/consultas/${cancelada.id}/cancelar`);
  const r = await api.req('POST', `/consultas/${cancelada.id}/confirmacao`);
  assert.equal(r.status, 409);
  assert.equal(r.corpo.erro.codigo, 'CONSULTA_NAO_CONFIRMAVEL');
  const lidaCancelada = await api.req('GET', `/consultas/${cancelada.id}`);
  assert.equal(lidaCancelada.corpo.status, 'cancelada');
});

test('confirmar id inexistente responde 404 CONSULTA_NAO_ENCONTRADA', async () => {
  const r = await api.req('POST', '/consultas/nada/confirmacao');
  assert.equal(r.status, 404);
  assert.equal(r.corpo.erro.codigo, 'CONSULTA_NAO_ENCONTRADA');
});

test('consulta confirmada ainda ocupa o horário e pode ser cancelada', async () => {
  const { corpo } = await agendar();
  await api.req('POST', `/consultas/${corpo.id}/confirmacao`);
  const conflito = await agendar({ inicio: '2026-12-10T09:15:00-03:00' });
  assert.equal(conflito.status, 409);
  assert.equal(conflito.corpo.erro.codigo, 'HORARIO_OCUPADO');
  const r = await api.req('POST', `/consultas/${corpo.id}/cancelar`);
  assert.equal(r.status, 200);
  assert.equal(r.corpo.status, 'cancelada');
});

test('aceita telefone fixo de 10 dígitos', async () => {
  const r = await agendar({ paciente: { nome: 'Maria', telefone: '1132654321' } });
  assert.equal(r.status, 201);
  assert.deepEqual(r.corpo.paciente, { nome: 'Maria', telefone: '1132654321' });
});

test('devolve paciente ao consultar, listar e cancelar', async () => {
  const { corpo } = await agendar();
  const esperado = { nome: 'Maria', telefone: '11987654321' };
  assert.deepEqual((await api.req('GET', `/consultas/${corpo.id}`)).corpo.paciente, esperado);
  assert.deepEqual((await api.req('GET', '/consultas')).corpo.consultas[0].paciente, esperado);
  const cancelada = await api.req('POST', `/consultas/${corpo.id}/cancelar`);
  assert.deepEqual(cancelada.corpo.paciente, esperado);
  assert.equal('pacienteNome' in cancelada.corpo, false);
});

const foraDoExpediente = async (extra) => {
  const { status, corpo } = await agendar(extra);
  assert.equal(status, 422);
  assert.equal(corpo.erro.codigo, 'FORA_DO_EXPEDIENTE');
};

test('aceita consulta que começa às 08:00 e que termina às 18:00', async () => {
  assert.equal((await agendar({ inicio: '2026-12-10T08:00:00-03:00' })).status, 201);
  assert.equal((await agendar({ inicio: '2026-12-10T17:30:00-03:00' })).status, 201);
});

test('recusa consulta fora do expediente', async () => {
  await foraDoExpediente({ inicio: '2026-12-10T07:30:00-03:00' });
  await foraDoExpediente({ inicio: '2026-12-10T17:45:00-03:00' });
  await foraDoExpediente({ inicio: '2026-12-10T19:00:00-03:00' });
  await foraDoExpediente({ inicio: '2026-12-10T17:30:00-03:00', duracaoMinutos: 60 });
  await foraDoExpediente({ inicio: '2026-12-10T23:30:00-03:00', duracaoMinutos: 60 });
});

test('expediente é avaliado em Brasília, não no fuso informado', async () => {
  await foraDoExpediente({ inicio: '2026-12-10T09:00:00Z' }); // 06:00 em Brasília
  assert.equal((await agendar({ inicio: '2026-12-10T12:00:00Z' })).status, 201); // 09:00
});

test('validações 400 e 404 vêm antes do 422, e o 422 não cria consulta', async () => {
  const fora = '2026-12-10T22:00:00-03:00';
  assert.equal((await agendar({ inicio: fora, profissionalId: 'p-9' })).status, 404);
  assert.equal((await agendar({ inicio: fora, duracaoMinutos: 0 })).status, 400);
  await foraDoExpediente({ inicio: fora });
  assert.deepEqual((await api.req('GET', '/consultas')).corpo, { consultas: [] });
});
