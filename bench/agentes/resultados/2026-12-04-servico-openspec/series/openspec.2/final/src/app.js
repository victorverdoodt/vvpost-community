import { createServer } from 'node:http';
import { criarAgenda, ErroApi } from './agenda.js';

const LIMITE_CORPO_BYTES = 1_000_000;

function responder(res, status, corpo) {
  const json = JSON.stringify(corpo);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(json) });
  res.end(json);
}

async function lerCorpo(req) {
  const partes = [];
  let total = 0;
  for await (const parte of req) {
    total += parte.length;
    if (total > LIMITE_CORPO_BYTES) throw new ErroApi(413, 'DADOS_INVALIDOS', 'Corpo grande demais.');
    partes.push(parte);
  }
  const texto = Buffer.concat(partes).toString('utf8');
  if (texto.trim() === '') return undefined;
  try {
    return JSON.parse(texto);
  } catch {
    throw new ErroApi(400, 'DADOS_INVALIDOS', 'JSON malformado.');
  }
}

export function criarServidor() {
  const agenda = criarAgenda();

  async function tratar(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const partes = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    const { method } = req;

    if (partes.length === 1 && partes[0] === 'profissionais' && method === 'GET') {
      return responder(res, 200, { profissionais: agenda.listarProfissionais() });
    }
    if (partes[0] === 'consultas') {
      if (partes.length === 1 && method === 'POST') {
        return responder(res, 201, agenda.agendar(await lerCorpo(req)));
      }
      if (partes.length === 1 && method === 'GET') {
        const filtros = {
          profissionalId: url.searchParams.get('profissionalId') ?? undefined,
          data: url.searchParams.get('data') ?? undefined,
        };
        return responder(res, 200, { consultas: agenda.listar(filtros) });
      }
      if (partes.length === 2 && method === 'GET') {
        return responder(res, 200, agenda.buscar(partes[1]));
      }
      if (partes.length === 3 && partes[2] === 'confirmacao' && method === 'POST') {
        return responder(res, 200, agenda.confirmar(partes[1]));
      }
      if (partes.length === 3 && partes[2] === 'cancelar' && method === 'POST') {
        return responder(res, 200, agenda.cancelar(partes[1], await lerCorpo(req)));
      }
    }
    throw new ErroApi(404, 'ROTA_INEXISTENTE', 'Rota inexistente.');
  }

  return createServer((req, res) => {
    tratar(req, res).catch((erro) => {
      if (erro instanceof ErroApi) {
        const status = erro.status === 413 ? 400 : erro.status;
        return responder(res, status, { erro: { codigo: erro.codigo, mensagem: erro.message } });
      }
      console.error(erro);
      responder(res, 500, { erro: { codigo: 'ERRO_INTERNO', mensagem: 'Erro interno.' } });
    });
  });
}
