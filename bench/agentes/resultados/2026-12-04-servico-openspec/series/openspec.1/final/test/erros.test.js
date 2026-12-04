import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { iniciar } from './ajuda.js';

let api;
before(async () => {
  api = await iniciar();
});
after(() => api.fechar());

test('rota desconhecida responde 404 ROTA_INEXISTENTE no formato padrão', async () => {
  const { status, corpo } = await api.req('GET', '/qualquer-coisa');
  assert.equal(status, 404);
  assert.equal(corpo.erro.codigo, 'ROTA_INEXISTENTE');
  assert.equal(typeof corpo.erro.mensagem, 'string');
  assert.ok(corpo.erro.mensagem.length > 0);
});

test('método não suportado responde 404 ROTA_INEXISTENTE', async () => {
  const { status, corpo } = await api.req('DELETE', '/consultas');
  assert.equal(status, 404);
  assert.equal(corpo.erro.codigo, 'ROTA_INEXISTENTE');
});

test('caminho com segmento extra responde 404 ROTA_INEXISTENTE', async () => {
  const { status, corpo } = await api.req('GET', '/profissionais/p-1');
  assert.equal(status, 404);
  assert.equal(corpo.erro.codigo, 'ROTA_INEXISTENTE');
});
