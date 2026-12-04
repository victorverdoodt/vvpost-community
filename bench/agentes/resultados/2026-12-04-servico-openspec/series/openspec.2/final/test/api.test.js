import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { criarServidor } from '../src/app.js';

let servidor;
let url;

before(async () => {
  servidor = criarServidor();
  await new Promise((ok) => servidor.listen(0, ok));
  url = `http://localhost:${servidor.address().port}`;
});

after(() => new Promise((ok) => servidor.close(ok)));

async function chamar(metodo, caminho, corpo, bruto) {
  const res = await fetch(url + caminho, {
    method: metodo,
    headers: corpo !== undefined || bruto !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: bruto ?? (corpo === undefined ? undefined : JSON.stringify(corpo)),
  });
  return { status: res.status, corpo: await res.json() };
}

const consulta = (extra = {}) => ({
  profissionalId: 'p-1',
  paciente: { nome: 'Maria', telefone: '11999998888' },
  inicio: '2026-12-10T09:00:00-03:00',
  ...extra,
});

test('GET /profissionais', async () => {
  const r = await chamar('GET', '/profissionais');
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo, {
    profissionais: [
      { id: 'p-1', nome: 'Dra. Ana Souza', especialidade: 'obstetrícia' },
      { id: 'p-2', nome: 'Dr. Bruno Lima', especialidade: 'nutrição' },
    ],
  });
});

test('rota inexistente e método não suportado', async () => {
  for (const [m, c] of [['GET', '/nao-existe'], ['DELETE', '/consultas'], ['GET', '/consultas/a/cancelar']]) {
    const r = await chamar(m, c);
    assert.equal(r.status, 404);
    assert.equal(r.corpo.erro.codigo, 'ROTA_INEXISTENTE');
    assert.equal(typeof r.corpo.erro.mensagem, 'string');
  }
});

test('POST /consultas cria consulta com duração padrão', async () => {
  const r = await chamar('POST', '/consultas', consulta({ inicio: '2027-01-05T09:00:00-03:00' }));
  assert.equal(r.status, 201);
  assert.equal(r.corpo.duracaoMinutos, 30);
  assert.equal('duracaoMin' in r.corpo, false);
  assert.equal(r.corpo.status, 'agendada');
  assert.equal(typeof r.corpo.id, 'string');
  assert.deepEqual(r.corpo.paciente, { nome: 'Maria', telefone: '11999998888' });
  assert.equal('pacienteNome' in r.corpo, false);
  const g = await chamar('GET', `/consultas/${r.corpo.id}`);
  assert.equal(g.status, 200);
  assert.deepEqual(g.corpo, r.corpo);
});

test('POST /consultas aceita telefone de 10 dígitos', async () => {
  const r = await chamar('POST', '/consultas', consulta({
    inicio: '2027-01-07T09:00:00-03:00',
    paciente: { nome: 'João', telefone: '1133334444' },
  }));
  assert.equal(r.status, 201);
  assert.deepEqual(r.corpo.paciente, { nome: 'João', telefone: '1133334444' });
});

test('POST /consultas com duração informada', async () => {
  const r = await chamar('POST', '/consultas', consulta({ inicio: '2027-01-06T09:00:00-03:00', duracaoMinutos: 60 }));
  assert.equal(r.status, 201);
  assert.equal(r.corpo.duracaoMinutos, 60);
});

test('POST /consultas: erros de validação', async () => {
  for (const ruim of [
    consulta({ inicio: '2026-12-10T09:00:00' }),
    consulta({ paciente: undefined }),
    consulta({ paciente: { nome: 'Maria' } }),
    consulta({ paciente: { nome: '', telefone: '11999998888' } }),
    consulta({ paciente: { nome: 'Maria', telefone: '(11) 99999-8888' } }),
    consulta({ paciente: { nome: 'Maria', telefone: '119999888' } }),
    consulta({ paciente: { nome: 'Maria', telefone: '119999888877' } }),
    consulta({ pacienteNome: 'Maria' }),
    consulta({ paciente: undefined, pacienteNome: 'Maria' }),
  ]) {
    const r = await chamar('POST', '/consultas', ruim);
    assert.equal(r.status, 400);
    assert.equal(r.corpo.erro.codigo, 'DADOS_INVALIDOS');
  }
  const malformado = await chamar('POST', '/consultas', undefined, '{oops');
  assert.equal(malformado.status, 400);
  assert.equal(malformado.corpo.erro.codigo, 'DADOS_INVALIDOS');
  const vazio = await chamar('POST', '/consultas');
  assert.equal(vazio.status, 400);
  assert.equal(vazio.corpo.erro.codigo, 'DADOS_INVALIDOS');
});

test('POST /consultas: profissional inexistente', async () => {
  const r = await chamar('POST', '/consultas', consulta({ profissionalId: 'p-99' }));
  assert.equal(r.status, 404);
  assert.equal(r.corpo.erro.codigo, 'PROFISSIONAL_NAO_ENCONTRADO');
});

test('POST /consultas: conflitos de horário', async () => {
  const dia = '2027-02-01';
  assert.equal((await chamar('POST', '/consultas', consulta({ inicio: `${dia}T09:00:00-03:00` }))).status, 201);
  const conflito = await chamar('POST', '/consultas', consulta({ inicio: `${dia}T09:15:00-03:00` }));
  assert.equal(conflito.status, 409);
  assert.equal(conflito.corpo.erro.codigo, 'HORARIO_OCUPADO');
  assert.equal((await chamar('POST', '/consultas', consulta({ inicio: `${dia}T09:30:00-03:00` }))).status, 201);
  assert.equal(
    (await chamar('POST', '/consultas', consulta({ profissionalId: 'p-2', inicio: `${dia}T09:00:00-03:00` }))).status,
    201,
  );
});

test('horário de consulta cancelada pode ser reaproveitado', async () => {
  const dados = consulta({ inicio: '2027-03-01T09:00:00-03:00' });
  const c = await chamar('POST', '/consultas', dados);
  await chamar('POST', `/consultas/${c.corpo.id}/cancelar`);
  assert.equal((await chamar('POST', '/consultas', dados)).status, 201);
});

test('GET /consultas com filtros', async () => {
  const a = await chamar('POST', '/consultas', consulta({ profissionalId: 'p-2', inicio: '2027-04-10T20:00:00Z' }));
  const todas = await chamar('GET', '/consultas');
  assert.equal(todas.status, 200);
  assert.ok(todas.corpo.consultas.some((c) => c.id === a.corpo.id));

  const porProf = await chamar('GET', '/consultas?profissionalId=p-2');
  assert.ok(porProf.corpo.consultas.length > 0);
  assert.ok(porProf.corpo.consultas.every((c) => c.profissionalId === 'p-2'));

  const dia10 = await chamar('GET', '/consultas?data=2027-04-10');
  assert.deepEqual(dia10.corpo.consultas.map((c) => c.id), [a.corpo.id]);
  const dia11 = await chamar('GET', '/consultas?data=2027-04-11');
  assert.deepEqual(dia11.corpo.consultas, []);

  const ruim = await chamar('GET', '/consultas?data=10/12/2026');
  assert.equal(ruim.status, 400);
  assert.equal(ruim.corpo.erro.codigo, 'DADOS_INVALIDOS');
});

test('GET /consultas/{id} inexistente', async () => {
  const r = await chamar('GET', '/consultas/inexistente');
  assert.equal(r.status, 404);
  assert.equal(r.corpo.erro.codigo, 'CONSULTA_NAO_ENCONTRADA');
});

test('cancelamento: com motivo, repetido, sem corpo e inexistente', async () => {
  const c = await chamar('POST', '/consultas', consulta({ inicio: '2027-05-01T09:00:00-03:00' }));
  const r = await chamar('POST', `/consultas/${c.corpo.id}/cancelar`, { motivo: 'Paciente desistiu' });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.status, 'cancelada');
  assert.equal(r.corpo.motivoCancelamento, 'Paciente desistiu');

  const de_novo = await chamar('POST', `/consultas/${c.corpo.id}/cancelar`);
  assert.equal(de_novo.status, 409);
  assert.equal(de_novo.corpo.erro.codigo, 'CONSULTA_JA_CANCELADA');

  const d = await chamar('POST', '/consultas', consulta({ inicio: '2027-05-02T09:00:00-03:00' }));
  const semCorpo = await chamar('POST', `/consultas/${d.corpo.id}/cancelar`);
  assert.equal(semCorpo.status, 200);
  assert.equal(semCorpo.corpo.status, 'cancelada');

  const nao = await chamar('POST', '/consultas/xyz/cancelar');
  assert.equal(nao.status, 404);
  assert.equal(nao.corpo.erro.codigo, 'CONSULTA_NAO_ENCONTRADA');
});

test('cancelamento: caminho antigo /cancelamento não existe mais', async () => {
  const c = await chamar('POST', '/consultas', consulta({ inicio: '2027-05-03T09:00:00-03:00' }));
  const r = await chamar('POST', `/consultas/${c.corpo.id}/cancelamento`);
  assert.equal(r.status, 404);
  assert.equal(r.corpo.erro.codigo, 'ROTA_INEXISTENTE');
  const depois = await chamar('GET', `/consultas/${c.corpo.id}`);
  assert.equal(depois.corpo.status, 'agendada');
});

test('confirmação: agendada, repetida, cancelada e inexistente', async () => {
  const c = await chamar('POST', '/consultas', consulta({ inicio: '2027-06-01T09:00:00-03:00' }));
  const r = await chamar('POST', `/consultas/${c.corpo.id}/confirmacao`);
  assert.equal(r.status, 200);
  assert.equal(r.corpo.status, 'confirmada');
  assert.equal((await chamar('GET', `/consultas/${c.corpo.id}`)).corpo.status, 'confirmada');

  const de_novo = await chamar('POST', `/consultas/${c.corpo.id}/confirmacao`);
  assert.equal(de_novo.status, 409);
  assert.equal(de_novo.corpo.erro.codigo, 'CONSULTA_NAO_CONFIRMAVEL');

  const d = await chamar('POST', '/consultas', consulta({ inicio: '2027-06-02T09:00:00-03:00' }));
  await chamar('POST', `/consultas/${d.corpo.id}/cancelar`);
  const cancelada = await chamar('POST', `/consultas/${d.corpo.id}/confirmacao`);
  assert.equal(cancelada.status, 409);
  assert.equal(cancelada.corpo.erro.codigo, 'CONSULTA_NAO_CONFIRMAVEL');

  const nao = await chamar('POST', '/consultas/xyz/confirmacao');
  assert.equal(nao.status, 404);
  assert.equal(nao.corpo.erro.codigo, 'CONSULTA_NAO_ENCONTRADA');
});

test('POST /consultas fora do expediente responde 422 FORA_DO_EXPEDIENTE', async () => {
  const cedo = await chamar('POST', '/consultas', consulta({ inicio: '2027-07-01T07:30:00-03:00' }));
  assert.equal(cedo.status, 422);
  assert.equal(cedo.corpo.erro.codigo, 'FORA_DO_EXPEDIENTE');
  const tarde = await chamar('POST', '/consultas', consulta({ inicio: '2027-07-01T17:45:00-03:00' }));
  assert.equal(tarde.status, 422);
});

test('POST /consultas: duração fora de 15, 30 e 60 responde 400 DURACAO_INVALIDA', async () => {
  for (const duracaoMinutos of [0, 45, 1440, 2.5, '30', null]) {
    const r = await chamar('POST', '/consultas', consulta({ duracaoMinutos }));
    assert.equal(r.status, 400);
    assert.equal(r.corpo.erro.codigo, 'DURACAO_INVALIDA');
  }
});
