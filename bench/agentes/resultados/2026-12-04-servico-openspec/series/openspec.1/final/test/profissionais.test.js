import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { iniciar } from './ajuda.js';

let api;
before(async () => {
  api = await iniciar();
});
after(() => api.fechar());

test('GET /profissionais lista os dois profissionais da clínica', async () => {
  const { status, corpo } = await api.req('GET', '/profissionais');
  assert.equal(status, 200);
  assert.deepEqual(corpo, {
    profissionais: [
      { id: 'p-1', nome: 'Dra. Ana Souza', especialidade: 'obstetrícia' },
      { id: 'p-2', nome: 'Dr. Bruno Lima', especialidade: 'nutrição' },
    ],
  });
});
