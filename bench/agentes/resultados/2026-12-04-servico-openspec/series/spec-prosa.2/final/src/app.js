import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

const PROFISSIONAIS = [
  { id: 'p-1', nome: 'Dra. Ana Souza', especialidade: 'obstetrícia' },
  { id: 'p-2', nome: 'Dr. Bruno Lima', especialidade: 'nutrição' },
];

const BRASILIA_MS = -3 * 3600 * 1000;
const ABERTURA_MIN = 8 * 60;
const FECHAMENTO_MIN = 18 * 60;
const DURACOES = [15, 30, 60];
const ISO_COM_FUSO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/i;
const TELEFONE = /^\d{10,11}$/;
const DATA =/^\d{4}-\d{2}-\d{2}$/;

class ErroHttp extends Error {
  constructor(status, codigo, mensagem) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}

const invalido = (mensagem) => new ErroHttp(400, 'DADOS_INVALIDOS', mensagem);

function diaExiste(texto) {
  const [ano, mes, dia] = texto.slice(0, 10).split('-').map(Number);
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  return d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia;
}

function instante(texto) {
  if (typeof texto !== 'string' || !ISO_COM_FUSO.test(texto) || !diaExiste(texto)) return NaN;
  return Date.parse(texto);
}

function diaEmBrasilia(ms) {
  return new Date(ms + BRASILIA_MS).toISOString().slice(0, 10);
}

async function lerCorpo(req, opcional) {
  const partes = [];
  for await (const parte of req) partes.push(parte);
  const texto = Buffer.concat(partes).toString('utf8');
  if (!texto.trim()) {
    if (opcional) return {};
    throw invalido('Corpo da requisição ausente.');
  }
  let corpo;
  try {
    corpo = JSON.parse(texto);
  } catch {
    throw invalido('Corpo da requisição não é um JSON válido.');
  }
  if (corpo === null || typeof corpo !== 'object' || Array.isArray(corpo)) {
    throw invalido('Corpo da requisição deve ser um objeto JSON.');
  }
  return corpo;
}

export function criarServidor() {
  const consultas = new Map();

  const buscar = (id) => {
    const consulta = consultas.get(id);
    if (!consulta) throw new ErroHttp(404, 'CONSULTA_NAO_ENCONTRADA', 'Consulta não encontrada.');
    return consulta;
  };

  function agendar(corpo) {
    const { profissionalId, paciente, inicio } = corpo;
    const duracaoMinutos = 'duracaoMinutos' in corpo ? corpo.duracaoMinutos : 30;
    if (typeof profissionalId !== 'string' || !profissionalId) throw invalido('profissionalId é obrigatório.');
    if ('pacienteNome' in corpo) throw invalido('pacienteNome não é aceito; use paciente.');
    if (paciente === null || typeof paciente !== 'object' || Array.isArray(paciente)) {
      throw invalido('paciente é obrigatório e deve ser um objeto.');
    }
    if (typeof paciente.nome !== 'string' || !paciente.nome.trim()) throw invalido('paciente.nome é obrigatório.');
    if (typeof paciente.telefone !== 'string' || !TELEFONE.test(paciente.telefone)) {
      throw invalido('paciente.telefone deve ter 10 ou 11 dígitos, só números.');
    }
    const inicioMs = instante(inicio);
    if (Number.isNaN(inicioMs)) throw invalido('inicio deve ser uma data ISO 8601 com fuso.');
    if (!DURACOES.includes(duracaoMinutos)) {
      throw new ErroHttp(400, 'DURACAO_INVALIDA', 'duracaoMinutos deve ser 15, 30 ou 60.');
    }
    if (!PROFISSIONAIS.some((p) => p.id === profissionalId)) {
      throw new ErroHttp(404, 'PROFISSIONAL_NAO_ENCONTRADO', 'Profissional não encontrado.');
    }
    const inicioMin = ((((inicioMs + BRASILIA_MS) % 86400000) + 86400000) % 86400000) / 60000;
    if (inicioMin < ABERTURA_MIN || inicioMin + duracaoMinutos > FECHAMENTO_MIN) {
      throw new ErroHttp(422, 'FORA_DO_EXPEDIENTE', 'A consulta deve caber entre 08:00 e 18:00 (Brasília).');
    }
    const fimMs = inicioMs + duracaoMinutos * 60000;
    for (const c of consultas.values()) {
      if (c.profissionalId !== profissionalId || c.status === 'cancelada') continue;
      const cIni = Date.parse(c.inicio);
      if (inicioMs < cIni + c.duracaoMinutos * 60000 && cIni < fimMs) {
        throw new ErroHttp(409, 'HORARIO_OCUPADO', 'O profissional já tem consulta nesse horário.');
      }
    }
    const consulta = {
      id: randomUUID(),
      profissionalId,
      paciente: { nome: paciente.nome, telefone: paciente.telefone },
      inicio,
      duracaoMinutos,
      status: 'agendada',
    };
    consultas.set(consulta.id, consulta);
    return consulta;
  }

  function listar(params) {
    const profissionalId = params.get('profissionalId');
    const data = params.get('data');
    if (data !== null && (!DATA.test(data) || !diaExiste(data))) {
      throw invalido('data deve estar no formato AAAA-MM-DD.');
    }
    return [...consultas.values()].filter(
      (c) =>
        (profissionalId === null || c.profissionalId === profissionalId) &&
        (data === null || diaEmBrasilia(Date.parse(c.inicio)) === data),
    );
  }

  async function cancelar(id, req) {
    const consulta = buscar(id);
    const corpo = await lerCorpo(req, true);
    if (corpo.motivo !== undefined && typeof corpo.motivo !== 'string') throw invalido('motivo deve ser texto.');
    if (consulta.status === 'cancelada') {
      throw new ErroHttp(409, 'CONSULTA_JA_CANCELADA', 'A consulta já está cancelada.');
    }
    consulta.status = 'cancelada';
    if (corpo.motivo !== undefined) consulta.motivoCancelamento = corpo.motivo;
    return consulta;
  }

  function confirmar(id) {
    const consulta = buscar(id);
    if (consulta.status !== 'agendada') {
      throw new ErroHttp(409, 'CONSULTA_NAO_CONFIRMAVEL', 'Só uma consulta agendada pode ser confirmada.');
    }
    consulta.status = 'confirmada';
    return consulta;
  }

  async function rotear(req) {
    const url = new URL(req.url, 'http://localhost');
    const caminho = url.pathname.replace(/\/+$/, '') || '/';
    const { method } = req;
    let m;
    if (caminho === '/profissionais' && method === 'GET') return [200, { profissionais: PROFISSIONAIS }];
    if (caminho === '/consultas' && method === 'POST') return [201, agendar(await lerCorpo(req))];
    if (caminho === '/consultas' && method === 'GET') return [200, { consultas: listar(url.searchParams) }];
    if ((m = caminho.match(/^\/consultas\/([^/]+)$/)) && method === 'GET') return [200, buscar(decodeURIComponent(m[1]))];
    if ((m = caminho.match(/^\/consultas\/([^/]+)\/cancelar$/)) && method === 'POST') {
      return [200, await cancelar(decodeURIComponent(m[1]), req)];
    }
    if ((m = caminho.match(/^\/consultas\/([^/]+)\/confirmacao$/)) && method === 'POST') {
      return [200, confirmar(decodeURIComponent(m[1]))];
    }
    throw new ErroHttp(404, 'ROTA_INEXISTENTE', 'Rota inexistente.');
  }

  return createServer(async (req, res) => {
    let status, corpo;
    try {
      [status, corpo] = await rotear(req);
    } catch (e) {
      if (e instanceof ErroHttp) {
        status = e.status;
        corpo = { erro: { codigo: e.codigo, mensagem: e.message } };
      } else if (e instanceof URIError) {
        status = 404;
        corpo = { erro: { codigo: 'ROTA_INEXISTENTE', mensagem: 'Rota inexistente.' } };
      } else {
        console.error(e);
        status = 500;
        corpo = { erro: { codigo: 'ERRO_INTERNO', mensagem: 'Erro interno.' } };
      }
    }
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(corpo));
  });
}
