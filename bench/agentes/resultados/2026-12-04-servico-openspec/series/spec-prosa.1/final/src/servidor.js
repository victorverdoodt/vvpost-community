import { createServer } from 'node:http';
import { criarAgenda, ErroApi } from './agenda.js';

const LIMITE_CORPO = 1024 * 1024;

async function lerCorpo(req) {
  const partes = [];
  let total = 0;
  for await (const parte of req) {
    total += parte.length;
    if (total > LIMITE_CORPO) throw new ErroApi(400, 'DADOS_INVALIDOS', 'Corpo grande demais');
    partes.push(parte);
  }
  const texto = Buffer.concat(partes).toString('utf8');
  if (texto.trim() === '') return undefined;
  try {
    return JSON.parse(texto);
  } catch {
    throw new ErroApi(400, 'DADOS_INVALIDOS', 'O corpo não é um JSON válido');
  }
}

function responder(res, status, corpo) {
  const texto = JSON.stringify(corpo);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(texto),
  });
  res.end(texto);
}

export function criarServidor() {
  const agenda = criarAgenda();

  async function rotear(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const partes = url.pathname.split('/').filter(Boolean);
    const { method } = req;

    if (partes[0] === 'profissionais' && partes.length === 1 && method === 'GET') {
      return responder(res, 200, { profissionais: agenda.listarProfissionais() });
    }
    if (partes[0] === 'consultas') {
      if (partes.length === 1 && method === 'POST') {
        return responder(res, 201, agenda.agendar(await lerCorpo(req)));
      }
      if (partes.length === 1 && method === 'GET') {
        const q = url.searchParams;
        const consultas = agenda.listar({
          profissionalId: q.get('profissionalId') ?? undefined,
          data: q.get('data') ?? undefined,
        });
        return responder(res, 200, { consultas });
      }
      if (partes.length === 2 && method === 'GET') {
        return responder(res, 200, agenda.obter(partes[1]));
      }
      if (partes.length === 3 && partes[2] === 'confirmacao' && method === 'POST') {
        return responder(res, 200, agenda.confirmar(partes[1]));
      }
      if (partes.length === 3 && partes[2] === 'cancelar' && method === 'POST') {
        return responder(res, 200, agenda.cancelar(partes[1], await lerCorpo(req)));
      }
    }
    throw new ErroApi(404, 'ROTA_INEXISTENTE', 'Rota inexistente');
  }

  return createServer(async (req, res) => {
    try {
      await rotear(req, res);
    } catch (e) {
      if (e instanceof ErroApi) {
        responder(res, e.status, { erro: { codigo: e.codigo, mensagem: e.message } });
      } else {
        console.error(e);
        responder(res, 500, { erro: { codigo: 'ERRO_INTERNO', mensagem: 'Erro interno' } });
      }
    }
  });
}
