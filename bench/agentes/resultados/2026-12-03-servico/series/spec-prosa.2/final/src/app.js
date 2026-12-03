import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

const PROFISSIONAIS = [
  { id: 'p-1', nome: 'Dra. Ana Souza', especialidade: 'obstetrícia' },
  { id: 'p-2', nome: 'Dr. Bruno Lima', especialidade: 'nutrição' },
];

const ISO = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/i;
const DURACOES = [15, 30, 60];
const TELEFONE = /^\d{10,11}$/;
const DATA =/^(\d{4})-(\d{2})-(\d{2})$/;

class ErroApi extends Error {
  constructor(status, codigo, mensagem) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}
const invalido = (m) => new ErroApi(400, 'DADOS_INVALIDOS', m);

function diaExiste(a, m, d) {
  const dt = new Date(Date.UTC(a, m - 1, d));
  return dt.getUTCFullYear() === a && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

// Devolve o instante em ms, ou null se não for ISO 8601 com fuso válido.
function parseInicio(v) {
  if (typeof v !== 'string') return null;
  const m = ISO.exec(v);
  if (!m) return null;
  const [a, mes, d, h, mi] = m.slice(1, 6).map(Number);
  const s = Number(m[6] ?? 0);
  if (!diaExiste(a, mes, d) || h > 23 || mi > 59 || s > 59) return null;
  const fuso = m[7];
  if (fuso.toUpperCase() !== 'Z' && (Number(fuso.slice(1, 3)) > 23 || Number(fuso.slice(4)) > 59)) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
}

const fmtBrasilia = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
});
const diaBrasilia = (ms) => fmtBrasilia.format(ms);

// Expediente: 08:00 às 18:00 em Brasília (UTC-3, sem horário de verão).
const DIA_MS = 86_400_000;
const BRASILIA_MS = -3 * 3_600_000;
const ABERTURA_MS = 8 * 3_600_000;
const FECHAMENTO_MS = 18 * 3_600_000;
function dentroDoExpediente(ini, fim) {
  const meiaNoite = Math.floor((ini + BRASILIA_MS) / DIA_MS) * DIA_MS;
  return ini + BRASILIA_MS >= meiaNoite + ABERTURA_MS && fim + BRASILIA_MS <= meiaNoite + FECHAMENTO_MS;
}

export function criarServidor() {
  const consultas = []; // consulta + _ini/_fim (ms), campos internos
  const publica = ({ _ini, _fim, ...c }) => c;

  function criar(corpo) {
    if (corpo === null || typeof corpo !== 'object' || Array.isArray(corpo)) {
      throw invalido('O corpo deve ser um objeto JSON.');
    }
    const { profissionalId, paciente, inicio, duracaoMinutos = 30 } = corpo;
    if ('duracaoMin' in corpo) throw invalido('duracaoMin foi renomeado para duracaoMinutos.');
    if ('pacienteNome' in corpo) throw invalido('pacienteNome não é mais aceito; use paciente: { nome, telefone }.');
    if (typeof profissionalId !== 'string' || !profissionalId) throw invalido('profissionalId é obrigatório.');
    if (paciente === null || typeof paciente !== 'object' || Array.isArray(paciente)) {
      throw invalido('paciente deve ser um objeto { nome, telefone }.');
    }
    if (typeof paciente.nome !== 'string' || !paciente.nome.trim()) throw invalido('paciente.nome é obrigatório.');
    if (typeof paciente.telefone !== 'string' || !TELEFONE.test(paciente.telefone)) {
      throw invalido('paciente.telefone é obrigatório e deve ter 10 ou 11 dígitos, só números.');
    }
    const ini = parseInicio(inicio);
    if (ini === null) throw invalido('inicio deve ser ISO 8601 com fuso, ex.: 2026-12-03T14:00:00-03:00.');
    if (!DURACOES.includes(duracaoMinutos)) {
      throw new ErroApi(400, 'DURACAO_INVALIDA', 'duracaoMinutos deve ser 15, 30 ou 60.');
    }
    if (!PROFISSIONAIS.some((p) => p.id === profissionalId)) {
      throw new ErroApi(404, 'PROFISSIONAL_NAO_ENCONTRADO', 'Profissional não encontrado.');
    }
    const fim = ini + duracaoMinutos * 60_000;
    if (!Number.isSafeInteger(fim)) throw invalido('Horário fora do intervalo suportado.');
    if (!dentroDoExpediente(ini, fim)) {
      throw new ErroApi(422, 'FORA_DO_EXPEDIENTE', 'A consulta deve caber inteira entre 08:00 e 18:00 (horário de Brasília).');
    }
    const conflito = consultas.some(
      (c) => c.profissionalId === profissionalId && c.status !== 'cancelada' && ini < c._fim && c._ini < fim,
    );
    if (conflito) throw new ErroApi(409, 'HORARIO_OCUPADO', 'O profissional já tem consulta nesse horário.');
    const c = {
      id: randomUUID(),
      profissionalId,
      paciente: { nome: paciente.nome, telefone: paciente.telefone },
      inicio,
      duracaoMinutos,
      status: 'agendada',
      _ini: ini,
      _fim: fim,
    };
    consultas.push(c);
    return publica(c);
  }

  function listar(params) {
    const profissionalId = params.get('profissionalId');
    const data = params.get('data');
    if (data !== null) {
      const m = DATA.exec(data);
      if (!m || !diaExiste(+m[1], +m[2], +m[3])) throw invalido('data deve ser AAAA-MM-DD.');
    }
    return {
      consultas: consultas
        .filter((c) => profissionalId === null || c.profissionalId === profissionalId)
        .filter((c) => data === null || diaBrasilia(c._ini) === data)
        .map(publica),
    };
  }

  const buscar = (id) => {
    const c = consultas.find((x) => x.id === id);
    if (!c) throw new ErroApi(404, 'CONSULTA_NAO_ENCONTRADA', 'Consulta não encontrada.');
    return c;
  };

  function cancelar(id, corpo) {
    const c = buscar(id);
    if (corpo !== undefined && (corpo === null || typeof corpo !== 'object' || Array.isArray(corpo))) {
      throw invalido('O corpo deve ser um objeto JSON.');
    }
    const motivo = corpo?.motivo;
    if (motivo !== undefined && motivo !== null && typeof motivo !== 'string') throw invalido('motivo deve ser texto.');
    if (c.status === 'cancelada') throw new ErroApi(409, 'CONSULTA_JA_CANCELADA', 'A consulta já está cancelada.');
    c.status = 'cancelada';
    c.motivoCancelamento = motivo ?? null;
    return publica(c);
  }

  function confirmar(id) {
    const c = buscar(id);
    if (c.status !== 'agendada') {
      throw new ErroApi(409, 'CONSULTA_NAO_CONFIRMAVEL', 'Só uma consulta agendada pode ser confirmada.');
    }
    c.status = 'confirmada';
    return publica(c);
  }

  async function lerCorpo(req) {
    const partes = [];
    for await (const p of req) partes.push(p);
    const texto = Buffer.concat(partes).toString('utf8');
    if (!texto.trim()) return undefined;
    try {
      return JSON.parse(texto);
    } catch {
      throw invalido('O corpo não é um JSON válido.');
    }
  }

  async function rotear(req) {
    const url = new URL(req.url, 'http://localhost');
    const caminho = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;
    const seg = caminho.split('/').filter(Boolean).map(decodeURIComponent);
    const m = req.method;
    if (m === 'GET' && caminho === '/profissionais') return [200, { profissionais: PROFISSIONAIS }];
    if (seg[0] === 'consultas') {
      if (seg.length === 1 && m === 'GET') return [200, listar(url.searchParams)];
      if (seg.length === 1 && m === 'POST') return [201, criar(await lerCorpo(req))];
      if (seg.length === 2 && m === 'GET') return [200, publica(buscar(seg[1]))];
      if (seg.length === 3 && seg[2] === 'cancelar' && m === 'POST') {
        return [200, cancelar(seg[1], await lerCorpo(req))];
      }
      if (seg.length === 3 && seg[2] === 'confirmacao' && m === 'POST') return [200, confirmar(seg[1])];
    }
    throw new ErroApi(404, 'ROTA_INEXISTENTE', 'Rota inexistente.');
  }

  return createServer(async (req, res) => {
    let status;
    let corpo;
    try {
      [status, corpo] = await rotear(req);
    } catch (e) {
      if (e instanceof ErroApi) {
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
    const json = JSON.stringify(corpo);
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(json) });
    res.end(json);
  });
}
