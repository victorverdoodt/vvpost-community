import http from 'node:http';
import { randomUUID } from 'node:crypto';

const PROFISSIONAIS = [
  { id: 'p-1', nome: 'Dra. Ana Souza', especialidade: 'obstetrícia' },
  { id: 'p-2', nome: 'Dr. Bruno Lima', especialidade: 'nutrição' },
];

const DURACAO_PADRAO_MIN = 30;
const DURACOES_VALIDAS_MIN = [15, 30, 60];
const BRASILIA_OFFSET_MS = -3 * 60 * 60 * 1000; // UTC-3, sem horário de verão
const ABERTURA_MIN = 8 * 60; // 08:00 em Brasília
const FECHAMENTO_MIN = 18 * 60; // 18:00 em Brasília
const MAX_BODY_BYTES = 1024 * 1024;

const RE_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;

class ErroApi extends Error {
  constructor(status, codigo, mensagem) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}

const dadosInvalidos = (msg) => new ErroApi(400, 'DADOS_INVALIDOS', msg);

function parseInicio(valor) {
  if (typeof valor !== 'string' || !RE_ISO.test(valor)) return null;
  const ms = Date.parse(valor);
  return Number.isNaN(ms) ? null : ms;
}

function diaEmBrasilia(ms) {
  return new Date(ms + BRASILIA_OFFSET_MS).toISOString().slice(0, 10);
}

function dentroDoExpediente(inicioMs, fimMs) {
  if (diaEmBrasilia(inicioMs) !== diaEmBrasilia(fimMs - 1)) return false;
  const dia = Math.floor((inicioMs + BRASILIA_OFFSET_MS) / 86_400_000) * 86_400_000 - BRASILIA_OFFSET_MS;
  const ini = (inicioMs - dia) / 60_000;
  const fim = (fimMs - dia) / 60_000;
  return ini >= ABERTURA_MIN && fim <= FECHAMENTO_MIN;
}

function dataValida(s) {
  if (!RE_DATA.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

async function lerCorpo(req, { opcional = false } = {}) {
  const partes = [];
  let total = 0;
  for await (const parte of req) {
    total += parte.length;
    if (total > MAX_BODY_BYTES) throw dadosInvalidos('Corpo da requisição grande demais.');
    partes.push(parte);
  }
  const texto = Buffer.concat(partes).toString('utf8');
  if (texto.trim() === '') {
    if (opcional) return {};
    throw dadosInvalidos('Corpo da requisição ausente.');
  }
  let json;
  try {
    json = JSON.parse(texto);
  } catch {
    throw dadosInvalidos('Corpo da requisição não é um JSON válido.');
  }
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    throw dadosInvalidos('O corpo deve ser um objeto JSON.');
  }
  return json;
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
  /** @type {Map<string, object>} */
  const consultas = new Map();
  // início/fim em ms, guardados à parte para não vazar na resposta
  const intervalos = new Map();

  function criarConsulta(corpo) {
    const { profissionalId, paciente, inicio, duracaoMinutos } = corpo;
    if (typeof profissionalId !== 'string' || profissionalId.trim() === '') {
      throw dadosInvalidos('profissionalId é obrigatório.');
    }
    if ('pacienteNome' in corpo) {
      throw dadosInvalidos('pacienteNome não é mais aceito; use paciente: { nome, telefone }.');
    }
    if (paciente === null || typeof paciente !== 'object' || Array.isArray(paciente)) {
      throw dadosInvalidos('paciente é obrigatório: { nome, telefone }.');
    }
    if (typeof paciente.nome !== 'string' || paciente.nome.trim() === '') {
      throw dadosInvalidos('paciente.nome é obrigatório.');
    }
    if (typeof paciente.telefone !== 'string' || !/^\d{10,11}$/.test(paciente.telefone)) {
      throw dadosInvalidos('paciente.telefone é obrigatório, só dígitos, com 10 ou 11 dígitos.');
    }
    const inicioMs = parseInicio(inicio);
    if (inicioMs === null) {
      throw dadosInvalidos('inicio deve ser uma data ISO 8601 com fuso horário.');
    }
    let duracao = DURACAO_PADRAO_MIN;
    if (duracaoMinutos !== undefined) {
      if (!DURACOES_VALIDAS_MIN.includes(duracaoMinutos)) {
        throw new ErroApi(400, 'DURACAO_INVALIDA', `duracaoMinutos deve ser ${DURACOES_VALIDAS_MIN.join(', ')}.`);
      }
      duracao = duracaoMinutos;
    }
    if (!PROFISSIONAIS.some((p) => p.id === profissionalId)) {
      throw new ErroApi(404, 'PROFISSIONAL_NAO_ENCONTRADO', 'Profissional não encontrado.');
    }
    const fimMs = inicioMs + duracao * 60_000;
    if (!dentroDoExpediente(inicioMs, fimMs)) {
      throw new ErroApi(422, 'FORA_DO_EXPEDIENTE', 'A consulta deve caber entre 08:00 e 18:00 (Brasília).');
    }
    for (const [id, c] of consultas) {
      if (c.profissionalId !== profissionalId || c.status === 'cancelada') continue;
      const iv = intervalos.get(id);
      if (inicioMs < iv.fim && iv.inicio < fimMs) {
        throw new ErroApi(409, 'HORARIO_OCUPADO', 'O horário sobrepõe outra consulta do profissional.');
      }
    }
    const consulta = {
      id: randomUUID(),
      profissionalId,
      paciente: { nome: paciente.nome, telefone: paciente.telefone },
      inicio,
      duracaoMinutos: duracao,
      status: 'agendada',
    };
    consultas.set(consulta.id, consulta);
    intervalos.set(consulta.id, { inicio: inicioMs, fim: fimMs });
    return consulta;
  }

  function listar(url) {
    const profissionalId = url.searchParams.get('profissionalId');
    const data = url.searchParams.get('data');
    if (data !== null && !dataValida(data)) {
      throw dadosInvalidos('data deve estar no formato AAAA-MM-DD.');
    }
    const lista = [...consultas.values()].filter(
      (c) =>
        (profissionalId === null || c.profissionalId === profissionalId) &&
        (data === null || diaEmBrasilia(intervalos.get(c.id).inicio) === data),
    );
    return { consultas: lista };
  }

  function buscar(id) {
    const c = consultas.get(id);
    if (!c) throw new ErroApi(404, 'CONSULTA_NAO_ENCONTRADA', 'Consulta não encontrada.');
    return c;
  }

  function cancelar(id, corpo) {
    const c = buscar(id);
    const { motivo } = corpo;
    if (motivo !== undefined && typeof motivo !== 'string') {
      throw dadosInvalidos('motivo deve ser um texto.');
    }
    if (c.status === 'cancelada') {
      throw new ErroApi(409, 'CONSULTA_JA_CANCELADA', 'A consulta já está cancelada.');
    }
    c.status = 'cancelada';
    if (motivo !== undefined) c.motivoCancelamento = motivo;
    return c;
  }

  function confirmar(id) {
    const c = buscar(id);
    if (c.status !== 'agendada') {
      throw new ErroApi(
        409,
        'CONSULTA_NAO_CONFIRMAVEL',
        `Só consultas agendadas podem ser confirmadas (status atual: ${c.status}).`,
      );
    }
    c.status = 'confirmada';
    return c;
  }

  async function tratar(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const caminho = url.pathname.replace(/\/+$/, '') || '/';
    const { method } = req;

    if (caminho === '/profissionais' && method === 'GET') {
      return responder(res, 200, { profissionais: PROFISSIONAIS });
    }
    if (caminho === '/consultas' && method === 'POST') {
      return responder(res, 201, criarConsulta(await lerCorpo(req)));
    }
    if (caminho === '/consultas' && method === 'GET') {
      return responder(res, 200, listar(url));
    }
    const m = caminho.match(/^\/consultas\/([^/]+)(\/cancelar|\/confirmacao)?$/);
    if (m) {
      let id;
      try {
        id = decodeURIComponent(m[1]);
      } catch {
        id = m[1];
      }
      if (!m[2] && method === 'GET') return responder(res, 200, buscar(id));
      if (m[2] === '/confirmacao' && method === 'POST') return responder(res, 200, confirmar(id));
      if (m[2] === '/cancelar' && method === 'POST') {
        const corpo = await lerCorpo(req, { opcional: true });
        return responder(res, 200, cancelar(id, corpo));
      }
    }
    throw new ErroApi(404, 'ROTA_INEXISTENTE', 'Rota inexistente.');
  }

  return http.createServer((req, res) => {
    tratar(req, res).catch((e) => {
      if (e instanceof ErroApi) {
        return responder(res, e.status, { erro: { codigo: e.codigo, mensagem: e.message } });
      }
      console.error(e);
      responder(res, 500, { erro: { codigo: 'ERRO_INTERNO', mensagem: 'Erro interno.' } });
    });
  });
}
