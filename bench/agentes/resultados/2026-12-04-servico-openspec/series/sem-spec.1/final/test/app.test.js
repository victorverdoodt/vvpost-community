import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { criarApp } from '../src/app.js';

async function iniciar() {
  const server = createServer(criarApp());
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}`;
  const req = async (metodo, caminho, corpo) => {
    const r = await fetch(base + caminho, {
      method: metodo,
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    return { status: r.status, corpo: await r.json() };
  };
  return { req, fechar: () => server.close() };
}

const nova = (extra = {}) => ({
  profissionalId: 'p-1',
  paciente: { nome: 'Maria', telefone: '11987654321' },
  inicio: '2026-12-10T10:00:00-03:00',
  ...extra,
});

test('lista profissionais', async () => {
  const { req, fechar } = await iniciar();
  const r = await req('GET', '/profissionais');
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo.profissionais.map((p) => p.id), ['p-1', 'p-2']);
  fechar();
});

test('cria consulta com duração padrão e valida erros', async () => {
  const { req, fechar } = await iniciar();
  const r = await req('POST', '/consultas', nova());
  assert.equal(r.status, 201);
  assert.equal(r.corpo.duracaoMinutos, 30);
  assert.equal(r.corpo.status, 'agendada');
  const semFuso = await req('POST', '/consultas', nova({ inicio: '2026-12-10T10:00:00' }));
  assert.equal(semFuso.corpo.erro.codigo, 'DADOS_INVALIDOS');
  for (const duracaoMinutos of [0, 45, '30', null]) {
    const inv = await req('POST', '/consultas', nova({ duracaoMinutos }));
    assert.equal(inv.status, 400);
    assert.equal(inv.corpo.erro.codigo, 'DURACAO_INVALIDA');
  }
  assert.equal((await req('POST', '/consultas', nova({ duracaoMinutos: 60, inicio: '2026-12-11T10:00:00-03:00' }))).corpo.duracaoMinutos, 60);
  const nf = await req('POST', '/consultas', nova({ profissionalId: 'p-9' }));
  assert.equal(nf.status, 404);
  assert.equal(nf.corpo.erro.codigo, 'PROFISSIONAL_NAO_ENCONTRADO');
  fechar();
});

test('valida paciente e rejeita pacienteNome', async () => {
  const { req, fechar } = await iniciar();
  const ok = await req('POST', '/consultas', nova());
  assert.deepEqual(ok.corpo.paciente, { nome: 'Maria', telefone: '11987654321' });
  assert.equal(ok.corpo.pacienteNome, undefined);
  const { paciente, ...resto } = nova();
  for (const corpo of [
    { ...resto, pacienteNome: 'Maria' },
    { ...nova(), pacienteNome: 'Maria' },
    { ...resto, paciente: { nome: 'Maria' } },
    { ...resto, paciente: { nome: 'Maria', telefone: '119876543' } },
    { ...resto, paciente: { nome: 'Maria', telefone: '119876543210' } },
    { ...resto, paciente: { nome: 'Maria', telefone: '(11) 98765-4321' } },
    { ...resto, paciente: { nome: '', telefone: '1132654321' } },
  ]) {
    const r = await req('POST', '/consultas', corpo);
    assert.equal(r.status, 400);
    assert.equal(r.corpo.erro.codigo, 'DADOS_INVALIDOS');
  }
  const fixo = nova({ inicio: '2026-12-11T10:00:00-03:00', paciente: { nome: 'Ana', telefone: '1132654321' } });
  assert.equal((await req('POST', '/consultas', fixo)).status, 201);
  fechar();
});

test('conflito de horário, e cancelada libera o horário', async () => {
  const { req, fechar } = await iniciar();
  const a = await req('POST', '/consultas', nova());
  const c = await req('POST', '/consultas', nova({ inicio: '2026-12-10T10:29:00-03:00' }));
  assert.equal(c.status, 409);
  assert.equal(c.corpo.erro.codigo, 'HORARIO_OCUPADO');
  assert.equal((await req('POST', '/consultas', nova({ inicio: '2026-12-10T10:30:00-03:00' }))).status, 201);
  assert.equal((await req('POST', '/consultas', nova({ profissionalId: 'p-2' }))).status, 201);
  await req('POST', `/consultas/${a.corpo.id}/cancelar`, {});
  assert.equal((await req('POST', '/consultas', nova())).status, 201);
  fechar();
});

test('filtros, busca e cancelamento', async () => {
  const { req, fechar } = await iniciar();
  // 11:00 UTC de 10/12 é 08:00 em Brasília; 21:00 UTC do dia 10 já passaria do expediente
  const a = await req('POST', '/consultas', nova({ inicio: '2026-12-10T11:00:00Z' }));
  await req('POST', '/consultas', nova({ profissionalId: 'p-2', inicio: '2026-12-11T15:00:00Z' }));
  assert.equal((await req('GET', '/consultas?data=2026-12-10')).corpo.consultas.length, 1);
  assert.equal((await req('GET', '/consultas?data=2026-12-11')).corpo.consultas.length, 1);
  assert.equal((await req('GET', '/consultas?profissionalId=p-2')).corpo.consultas.length, 1);
  assert.equal((await req('GET', '/consultas')).corpo.consultas.length, 2);
  assert.equal((await req('GET', '/consultas?data=abc')).status, 400);
  assert.equal((await req('GET', `/consultas/${a.corpo.id}`)).status, 200);
  assert.equal((await req('GET', '/consultas/x')).corpo.erro.codigo, 'CONSULTA_NAO_ENCONTRADA');
  const c = await req('POST', `/consultas/${a.corpo.id}/cancelar`, { motivo: 'imprevisto' });
  assert.equal(c.corpo.status, 'cancelada');
  assert.equal(c.corpo.motivoCancelamento, 'imprevisto');
  const d = await req('POST', `/consultas/${a.corpo.id}/cancelar`);
  assert.equal(d.status, 409);
  assert.equal(d.corpo.erro.codigo, 'CONSULTA_JA_CANCELADA');
  fechar();
});

test('confirmação', async () => {
  const { req, fechar } = await iniciar();
  const a = await req('POST', '/consultas', nova());
  const ok = await req('POST', `/consultas/${a.corpo.id}/confirmacao`);
  assert.equal(ok.status, 200);
  assert.equal(ok.corpo.status, 'confirmada');
  const repetida = await req('POST', `/consultas/${a.corpo.id}/confirmacao`);
  assert.equal(repetida.status, 409);
  assert.equal(repetida.corpo.erro.codigo, 'CONSULTA_NAO_CONFIRMAVEL');
  const b = await req('POST', '/consultas', nova({ inicio: '2026-12-10T12:00:00-03:00' }));
  await req('POST', `/consultas/${b.corpo.id}/cancelar`);
  const c = await req('POST', `/consultas/${b.corpo.id}/confirmacao`);
  assert.equal(c.corpo.erro.codigo, 'CONSULTA_NAO_CONFIRMAVEL');
  assert.equal((await req('POST', '/consultas/x/confirmacao')).corpo.erro.codigo, 'CONSULTA_NAO_ENCONTRADA');
  assert.equal((await req('POST', `/consultas/${a.corpo.id}/cancelar`)).corpo.status, 'cancelada');
  fechar();
});

test('rejeita consulta fora do expediente (08:00-18:00 de Brasília)', async () => {
  const { req, fechar } = await iniciar();
  for (const inicio of [
    '2026-12-10T07:30:00-03:00',
    '2026-12-10T17:45:00-03:00',
    '2026-12-10T18:00:00-03:00',
    '2026-12-10T21:00:00Z',
  ]) {
    const r = await req('POST', '/consultas', nova({ inicio }));
    assert.equal(r.status, 422, inicio);
    assert.equal(r.corpo.erro.codigo, 'FORA_DO_EXPEDIENTE');
  }
  assert.equal((await req('POST', '/consultas', nova({ inicio: '2026-12-10T08:00:00-03:00' }))).status, 201);
  assert.equal((await req('POST', '/consultas', nova({ inicio: '2026-12-10T17:30:00-03:00' }))).status, 201);
  fechar();
});

test('rota inexistente', async () => {
  const { req, fechar } = await iniciar();
  const r = await req('GET', '/nada');
  assert.equal(r.status, 404);
  assert.equal(r.corpo.erro.codigo, 'ROTA_INEXISTENTE');
  fechar();
});
