import { randomUUID } from 'node:crypto';

const PROFISSIONAIS = [
  { id: 'p-1', nome: 'Dra. Ana Souza', especialidade: 'obstetrícia' },
  { id: 'p-2', nome: 'Dr. Bruno Lima', especialidade: 'nutrição' },
];

const ISO_COM_FUSO =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/i;
const DATA = /^(\d{4})-(\d{2})-(\d{2})$/;
const TELEFONE = /^\d{10,11}$/;
const BRASILIA_MS = -3 * 60 * 60 * 1000;
const ABERTURA_MIN = 8 * 60;
const FECHAMENTO_MIN = 18 * 60;
const MAX_CORPO = 1_000_000;

class ErroApi extends Error {
  constructor(status, codigo, mensagem) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}

const DURACOES = [15, 30, 60];
const invalido =(m) => new ErroApi(400, 'DADOS_INVALIDOS', m);

function diaValido(a, m, d) {
  const dt = new Date(Date.UTC(a, m - 1, d));
  return dt.getUTCFullYear() === a && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

// Devolve o instante (ms) de um ISO 8601 com fuso, ou null se inválido.
function lerInicio(valor) {
  if (typeof valor !== 'string') return null;
  const m = ISO_COM_FUSO.exec(valor);
  if (!m) return null;
  const [, a, mes, d, h, min, s = '0', fuso] = m;
  if (!diaValido(+a, +mes, +d) || +h > 23 || +min > 59 || +s > 59) return null;
  if (fuso.toUpperCase() !== 'Z') {
    const [fh, fm] = fuso.slice(1).split(':');
    if (+fh > 23 || +fm > 59) return null;
  }
  const t = Date.parse(valor);
  return Number.isNaN(t) ? null : t;
}

function diaEmBrasilia(ms) {
  return new Date(ms + BRASILIA_MS).toISOString().slice(0, 10);
}

// A consulta inteira (início e fim) precisa caber no mesmo dia, das 08:00 às 18:00 em Brasília.
function dentroDoExpediente(ms, duracaoMinutos) {
  const DIA_MS = 24 * 60 * 60_000;
  const local = ms + BRASILIA_MS;
  const minutoInicio = (((local % DIA_MS) + DIA_MS) % DIA_MS) / 60_000;
  return minutoInicio >= ABERTURA_MIN && minutoInicio + duracaoMinutos <= FECHAMENTO_MIN;
}

function lerCorpo(req, obrigatorio) {
  return new Promise((resolve, reject) => {
    const partes = [];
    let tamanho = 0;
    req.on('data', (c) => {
      tamanho += c.length;
      if (tamanho > MAX_CORPO) {
        reject(invalido('Corpo grande demais.'));
        req.destroy();
        return;
      }
      partes.push(c);
    });
    req.on('error', reject);
    req.on('end', () => {
      const texto = Buffer.concat(partes).toString('utf8');
      if (texto.trim() === '') {
        return obrigatorio ? reject(invalido('Corpo JSON obrigatório.')) : resolve({});
      }
      let obj;
      try {
        obj = JSON.parse(texto);
      } catch {
        return reject(invalido('JSON malformado.'));
      }
      if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) {
        return reject(invalido('O corpo deve ser um objeto JSON.'));
      }
      resolve(obj);
    });
  });
}

export function criarApp() {
  const consultas = []; // em ordem de criação
  const porId = new Map();

  const publica = (c) => {
    const { _ms, ...resto } = c;
    return resto;
  };

  function criarConsulta(corpo) {
    const { profissionalId, paciente, inicio } = corpo;
    let { duracaoMinutos } = corpo;
    if (typeof profissionalId !== 'string' || profissionalId === '') {
      throw invalido('profissionalId é obrigatório.');
    }
    if (corpo.pacienteNome !== undefined) {
      throw invalido('pacienteNome não é mais aceito; use paciente: { nome, telefone }.');
    }
    if (paciente === null || typeof paciente !== 'object' || Array.isArray(paciente)) {
      throw invalido('paciente é obrigatório: { nome, telefone }.');
    }
    if (typeof paciente.nome !== 'string' || paciente.nome.trim() === '') {
      throw invalido('paciente.nome é obrigatório.');
    }
    if (typeof paciente.telefone !== 'string' || !TELEFONE.test(paciente.telefone)) {
      throw invalido('paciente.telefone é obrigatório, só dígitos, com 10 ou 11 dígitos.');
    }
    const ms = lerInicio(inicio);
    if (ms === null) throw invalido('inicio deve ser ISO 8601 com fuso, ex.: 2026-12-10T10:00:00-03:00.');
    if (corpo.duracaoMin !== undefined) {
      throw invalido('duracaoMin não é mais aceito; use duracaoMinutos (15, 30 ou 60).');
    }
    if (duracaoMinutos === undefined) duracaoMinutos = 30;
    if (!DURACOES.includes(duracaoMinutos)) {
      throw new ErroApi(400, 'DURACAO_INVALIDA', 'duracaoMinutos deve ser 15, 30 ou 60.');
    }
    if (!PROFISSIONAIS.some((p) => p.id === profissionalId)) {
      throw new ErroApi(404, 'PROFISSIONAL_NAO_ENCONTRADO', 'Profissional não encontrado.');
    }
    if (!dentroDoExpediente(ms, duracaoMinutos)) {
      throw new ErroApi(422, 'FORA_DO_EXPEDIENTE', 'A consulta deve caber entre 08:00 e 18:00 (Brasília).');
    }
    const fim = ms + duracaoMinutos * 60_000;
    const conflito = consultas.some(
      (c) =>
        c.profissionalId === profissionalId &&
        c.status !== 'cancelada' &&
        ms < c._ms + c.duracaoMinutos * 60_000 &&
        c._ms < fim,
    );
    if (conflito) throw new ErroApi(409, 'HORARIO_OCUPADO', 'O horário sobrepõe outra consulta do profissional.');
    const consulta = {
      id: randomUUID(),
      profissionalId,
      paciente: { nome: paciente.nome.trim(), telefone: paciente.telefone },
      inicio,
      duracaoMinutos,
      status: 'agendada',
      _ms: ms,
    };
    consultas.push(consulta);
    porId.set(consulta.id, consulta);
    return consulta;
  }

  function listar(params) {
    const profissionalId = params.get('profissionalId');
    const data = params.get('data');
    if (data !== null) {
      const m = DATA.exec(data);
      if (!m || !diaValido(+m[1], +m[2], +m[3])) throw invalido('data deve estar no formato AAAA-MM-DD.');
    }
    return consultas
      .filter((c) => profissionalId === null || c.profissionalId === profissionalId)
      .filter((c) => data === null || diaEmBrasilia(c._ms) === data)
      .sort((a, b) => a._ms - b._ms)
      .map(publica);
  }

  function obter(id) {
    const c = porId.get(id);
    if (!c) throw new ErroApi(404, 'CONSULTA_NAO_ENCONTRADA', 'Consulta não encontrada.');
    return c;
  }

  async function rotear(req, url) {
    const caminho = url.pathname.replace(/\/+$/, '') || '/';
    const partes = caminho.split('/').slice(1).map(decodeURIComponent);
    const { method } = req;

    if (partes[0] === 'profissionais' && partes.length === 1 && method === 'GET') {
      return [200, { profissionais: PROFISSIONAIS }];
    }
    if (partes[0] === 'consultas') {
      if (partes.length === 1 && method === 'POST') {
        return [201, publica(criarConsulta(await lerCorpo(req, true)))];
      }
      if (partes.length === 1 && method === 'GET') {
        return [200, { consultas: listar(url.searchParams) }];
      }
      if (partes.length === 2 && method === 'GET') return [200, publica(obter(partes[1]))];
      if (partes.length === 3 && partes[2] === 'cancelar' && method === 'POST') {
        const corpo = await lerCorpo(req, false);
        const { motivo } = corpo;
        if (motivo !== undefined && motivo !== null && typeof motivo !== 'string') {
          throw invalido('motivo deve ser texto.');
        }
        const c = obter(partes[1]);
        if (c.status === 'cancelada') {
          throw new ErroApi(409, 'CONSULTA_JA_CANCELADA', 'A consulta já está cancelada.');
        }
        c.status = 'cancelada';
        c.motivoCancelamento = motivo ?? null;
        return [200, publica(c)];
      }
      if (partes.length === 3 && partes[2] === 'confirmacao' && method === 'POST') {
        await lerCorpo(req, false);
        const c = obter(partes[1]);
        if (c.status !== 'agendada') {
          throw new ErroApi(409, 'CONSULTA_NAO_CONFIRMAVEL', 'Só uma consulta agendada pode ser confirmada.');
        }
        c.status = 'confirmada';
        return [200, publica(c)];
      }
    }
    throw new ErroApi(404, 'ROTA_INEXISTENTE', 'Rota inexistente.');
  }

  return async (req, res) => {
    let status;
    let corpo;
    try {
      [status, corpo] = await rotear(req, new URL(req.url, 'http://localhost'));
    } catch (e) {
      if (e instanceof ErroApi) {
        status = e.status;
        corpo = { erro: { codigo: e.codigo, mensagem: e.message } };
      } else if (e instanceof URIError) {
        status = 400;
        corpo = { erro: { codigo: 'DADOS_INVALIDOS', mensagem: 'URL inválida.' } };
      } else {
        console.error(e);
        status = 500;
        corpo = { erro: { codigo: 'ERRO_INTERNO', mensagem: 'Erro interno.' } };
      }
    }
    const json = JSON.stringify(corpo);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(json),
    });
    res.end(json);
  };
}
