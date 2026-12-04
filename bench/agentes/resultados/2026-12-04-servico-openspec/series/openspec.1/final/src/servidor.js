import http from 'node:http';
import { criarAgenda } from './agenda.js';
import { ErroApi, dadosInvalidos } from './erros.js';

function responder(res, status, corpo) {
  const json = JSON.stringify(corpo);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(json),
  });
  res.end(json);
}

async function lerCorpo(req) {
  const partes = [];
  for await (const parte of req) partes.push(parte);
  const texto = Buffer.concat(partes).toString('utf8');
  if (texto.trim() === '') return undefined;
  try {
    return JSON.parse(texto);
  } catch {
    throw dadosInvalidos('O corpo não é um JSON válido.');
  }
}

const rotaInexistente = () => new ErroApi(404, 'ROTA_INEXISTENTE', 'Rota inexistente.');

export function criarServidor() {
  const agenda = criarAgenda();

  async function tratar(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const segmentos = url.pathname.split('/').filter(Boolean);
    const [recurso, id, acao] = segmentos;
    const { method } = req;

    if (recurso === 'profissionais' && segmentos.length === 1 && method === 'GET') {
      return responder(res, 200, { profissionais: agenda.listarProfissionais() });
    }

    if (recurso === 'consultas') {
      if (segmentos.length === 1 && method === 'POST') {
        const corpo = await lerCorpo(req);
        return responder(res, 201, agenda.agendar(corpo));
      }
      if (segmentos.length === 1 && method === 'GET') {
        const filtros = {
          profissionalId: url.searchParams.get('profissionalId') ?? undefined,
          data: url.searchParams.get('data') ?? undefined,
        };
        return responder(res, 200, { consultas: agenda.listar(filtros) });
      }
      if (segmentos.length === 2 && method === 'GET') {
        return responder(res, 200, agenda.obter(id));
      }
      if (segmentos.length === 3 && acao === 'cancelar' && method === 'POST') {
        const corpo = (await lerCorpo(req)) ?? {};
        return responder(res, 200, agenda.cancelar(id, corpo));
      }
      if (segmentos.length === 3 && acao === 'confirmacao' && method === 'POST') {
        return responder(res, 200, agenda.confirmar(id));
      }
    }

    throw rotaInexistente();
  }

  return http.createServer(async (req, res) => {
    try {
      await tratar(req, res);
    } catch (erro) {
      if (erro instanceof ErroApi) {
        responder(res, erro.status, { erro: { codigo: erro.codigo, mensagem: erro.message } });
      } else {
        console.error(erro);
        responder(res, 500, { erro: { codigo: 'ERRO_INTERNO', mensagem: 'Erro interno.' } });
      }
    }
  });
}
