import { criarServidor } from '../src/servidor.js';

// Sobe um servidor em porta efêmera e devolve `req(metodo, caminho, corpo)` e `fechar()`.
export async function iniciar() {
  const servidor = criarServidor();
  await new Promise((ok) => servidor.listen(0, ok));
  const base = `http://localhost:${servidor.address().port}`;

  async function req(metodo, caminho, corpo, { bruto = false } = {}) {
    const init = { method: metodo };
    if (corpo !== undefined) {
      init.headers = { 'Content-Type': 'application/json' };
      init.body = bruto ? corpo : JSON.stringify(corpo);
    }
    const resposta = await fetch(base + caminho, init);
    return { status: resposta.status, corpo: await resposta.json() };
  }

  const fechar = () => new Promise((ok) => servidor.close(ok));
  return { req, fechar };
}

export const consultaValida = (extra = {}) => ({
  profissionalId: 'p-1',
  paciente: { nome: 'Maria', telefone: '11987654321' },
  inicio: '2026-12-10T09:00:00-03:00',
  ...extra,
});
