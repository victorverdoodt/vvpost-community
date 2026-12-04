import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarAgenda, ErroApi } from '../src/agenda.js';

const base = { profissionalId: 'p-1', paciente: { nome: 'Maria', telefone: '11999998888' }, inicio: '2026-12-10T09:00:00-03:00' };

function codigoDoErro(fn) {
  try {
    fn();
  } catch (e) {
    assert.ok(e instanceof ErroApi);
    return e.codigo;
  }
  assert.fail('deveria lançar ErroApi');
}

test('agenda com duração padrão de 30 minutos', () => {
  const c = criarAgenda().agendar(base);
  assert.equal(c.duracaoMinutos, 30);
  assert.equal('duracaoMin' in c, false);
  assert.equal(c.status, 'agendada');
});

test('sobreposição parcial gera HORARIO_OCUPADO', () => {
  const a = criarAgenda();
  a.agendar(base);
  assert.equal(codigoDoErro(() => a.agendar({ ...base, inicio: '2026-12-10T09:15:00-03:00' })), 'HORARIO_OCUPADO');
});

test('consultas adjacentes não conflitam', () => {
  const a = criarAgenda();
  a.agendar(base);
  a.agendar({ ...base, inicio: '2026-12-10T09:30:00-03:00' });
  a.agendar({ ...base, inicio: '2026-12-10T08:30:00-03:00' });
});

test('conflito é detectado entre fusos diferentes', () => {
  const a = criarAgenda();
  a.agendar(base);
  assert.equal(codigoDoErro(() => a.agendar({ ...base, inicio: '2026-12-10T12:10:00Z' })), 'HORARIO_OCUPADO');
});

test('outro profissional no mesmo horário não conflita', () => {
  const a = criarAgenda();
  a.agendar(base);
  a.agendar({ ...base, profissionalId: 'p-2' });
});

test('consulta cancelada libera o horário', () => {
  const a = criarAgenda();
  const c = a.agendar(base);
  a.cancelar(c.id);
  a.agendar(base);
});

test('validações de dados', () => {
  const a = criarAgenda();
  for (const ruim of [
    null,
    { ...base, paciente: { nome: ' ', telefone: '11999998888' } },
    { ...base, paciente: undefined },
    { ...base, paciente: 'Maria' },
    { ...base, paciente: [] },
    { ...base, paciente: { telefone: '11999998888' } },
    { ...base, paciente: { nome: 'Maria' } },
    { ...base, paciente: { nome: 'Maria', telefone: 11999998888 } },
    { ...base, paciente: { nome: 'Maria', telefone: '119999988' } },
    { ...base, paciente: { nome: 'Maria', telefone: '119999988889' } },
    { ...base, paciente: { nome: 'Maria', telefone: '(11) 99999-8888' } },
    { ...base, pacienteNome: 'Maria' },
    { ...base, inicio: '2026-12-10T09:00:00' },
    { ...base, inicio: '2026-13-40T09:00:00Z' },
  ]) {
    assert.equal(codigoDoErro(() => a.agendar(ruim)), 'DADOS_INVALIDOS');
  }
  assert.equal(codigoDoErro(() => a.agendar({ ...base, profissionalId: 'p-99' })), 'PROFISSIONAL_NAO_ENCONTRADO');
});

test('paciente com telefone de 10 ou 11 dígitos é aceito e devolvido como enviado', () => {
  const a = criarAgenda();
  const fixo = a.agendar({ ...base, paciente: { nome: 'João', telefone: '1133334444' } });
  assert.deepEqual(fixo.paciente, { nome: 'João', telefone: '1133334444' });
  const c = a.agendar({ ...base, inicio: '2026-12-10T10:00:00-03:00' });
  assert.deepEqual(c.paciente, { nome: 'Maria', telefone: '11999998888' });
  assert.equal('pacienteNome' in c, false);
  c.paciente.nome = 'alterado';
  assert.equal(a.buscar(c.id).paciente.nome, 'Maria');
});

test('filtro de data usa o dia de Brasília', () => {
  const a = criarAgenda();
  a.agendar({ ...base, inicio: '2026-12-10T20:00:00Z' });
  assert.equal(a.listar({ data: '2026-12-10' }).length, 1);
  assert.equal(a.listar({ data: '2026-12-11' }).length, 0);
  assert.equal(codigoDoErro(() => a.listar({ data: '10/12/2026' })), 'DADOS_INVALIDOS');
  assert.equal(codigoDoErro(() => a.listar({ data: '2026-02-30' })), 'DADOS_INVALIDOS');
});

test('filtros por profissional e combinados', () => {
  const a = criarAgenda();
  a.agendar(base);
  a.agendar({ ...base, profissionalId: 'p-2' });
  assert.equal(a.listar({ profissionalId: 'p-2' }).length, 1);
  assert.equal(a.listar({ profissionalId: 'p-2', data: '2026-12-11' }).length, 0);
  assert.equal(a.listar().length, 2);
});

test('cancelamento: motivo, repetição, inexistente e motivo inválido', () => {
  const a = criarAgenda();
  const c = a.agendar(base);
  assert.equal(codigoDoErro(() => a.cancelar(c.id, { motivo: 5 })), 'DADOS_INVALIDOS');
  const r = a.cancelar(c.id, { motivo: 'desistiu' });
  assert.equal(r.status, 'cancelada');
  assert.equal(r.motivoCancelamento, 'desistiu');
  assert.equal(codigoDoErro(() => a.cancelar(c.id)), 'CONSULTA_JA_CANCELADA');
  assert.equal(codigoDoErro(() => a.cancelar('x')), 'CONSULTA_NAO_ENCONTRADA');
  assert.equal(codigoDoErro(() => a.buscar('x')), 'CONSULTA_NAO_ENCONTRADA');
});

test('confirmação: agendada, repetida, cancelada, inexistente e cancelar confirmada', () => {
  const a = criarAgenda();
  const c = a.agendar(base);
  assert.equal(a.confirmar(c.id).status, 'confirmada');
  assert.equal(a.buscar(c.id).status, 'confirmada');
  assert.equal(codigoDoErro(() => a.confirmar(c.id)), 'CONSULTA_NAO_CONFIRMAVEL');
  assert.equal(codigoDoErro(() => a.confirmar('x')), 'CONSULTA_NAO_ENCONTRADA');

  assert.equal(a.cancelar(c.id).status, 'cancelada');
  assert.equal(codigoDoErro(() => a.confirmar(c.id)), 'CONSULTA_NAO_CONFIRMAVEL');
  assert.equal(a.buscar(c.id).status, 'cancelada');
});

test('consulta confirmada continua ocupando o horário', () => {
  const a = criarAgenda();
  a.confirmar(a.agendar(base).id);
  assert.equal(codigoDoErro(() => a.agendar(base)), 'HORARIO_OCUPADO');
});

test('expediente: consulta precisa caber entre 08:00 e 18:00 de Brasília', () => {
  const a = criarAgenda();
  const em = (inicio, extra) => () => a.agendar({ ...base, inicio, ...extra });
  a.agendar({ ...base, inicio: '2026-12-10T08:00:00-03:00' });
  a.agendar({ ...base, inicio: '2026-12-10T17:30:00-03:00' });
  a.agendar({ ...base, inicio: '2026-12-10T12:00:00Z', duracaoMinutos: 60 });
  assert.equal(codigoDoErro(em('2026-12-10T07:30:00-03:00')), 'FORA_DO_EXPEDIENTE');
  assert.equal(codigoDoErro(em('2026-12-10T17:45:00-03:00')), 'FORA_DO_EXPEDIENTE');
  assert.equal(codigoDoErro(em('2026-12-10T18:00:00-03:00')), 'FORA_DO_EXPEDIENTE');
  assert.equal(codigoDoErro(em('2026-12-10T08:00:00Z')), 'FORA_DO_EXPEDIENTE');
  assert.equal(codigoDoErro(em('2026-12-10T23:30:00-03:00', { duracaoMinutos: 60 })), 'FORA_DO_EXPEDIENTE');
});

test('expediente: vem depois do 404 do profissional e antes do conflito', () => {
  const a = criarAgenda();
  a.agendar(base);
  const fora = { ...base, inicio: '2026-12-10T07:00:00-03:00' };
  assert.equal(codigoDoErro(() => a.agendar({ ...fora, profissionalId: 'p-99' })), 'PROFISSIONAL_NAO_ENCONTRADO');
  assert.equal(codigoDoErro(() => a.agendar({ ...base, inicio: '2026-12-10T17:30:00-03:00', duracaoMinutos: 60 })), 'FORA_DO_EXPEDIENTE');
});

test('duracaoMinutos aceita 15, 30 e 60 e rejeita o resto com DURACAO_INVALIDA', () => {
  const a = criarAgenda();
  [15, 30, 60].forEach((duracaoMinutos, i) => {
    const c = a.agendar({ ...base, inicio: `2026-12-1${i}T09:00:00-03:00`, duracaoMinutos });
    assert.equal(c.duracaoMinutos, duracaoMinutos);
  });
  for (const duracaoMinutos of [0, 45, 90, 1440, 1.5, -15, '30', null]) {
    assert.equal(codigoDoErro(() => a.agendar({ ...base, duracaoMinutos })), 'DURACAO_INVALIDA');
  }
});
