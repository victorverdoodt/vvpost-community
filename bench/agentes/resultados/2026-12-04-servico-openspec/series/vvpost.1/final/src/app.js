import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

const PROFISSIONAIS = [
  { id: 'p-1', nome: 'Dra. Ana Souza', especialidade: 'obstetrícia' },
  { id: 'p-2', nome: 'Dr. Bruno Lima', especialidade: 'nutrição' },
];

const ISO_COM_FUSO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/i;
const TELEFONE = /^\d{10,11}$/;
const DATA =/^\d{4}-\d{2}-\d{2}$/;
const BRASILIA_MS = -3 * 60 * 60 * 1000;
const DIA_MS = 24 * 60 * 60 * 1000;
const ABERTURA_MIN = 8 * 60;
const FECHAMENTO_MIN = 18 * 60;
const DURACOES_PERMITIDAS = [15, 30, 60];

class ErroApi extends Error {
  constructor(status, codigo, mensagem) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}

const dadosInvalidos = (mensagem) => new ErroApi(400, 'DADOS_INVALIDOS', mensagem);

function diaEmBrasilia(iso) {
  return new Date(Date.parse(iso) + BRASILIA_MS).toISOString().slice(0, 10);
}

function dataValida(texto) {
  if (!DATA.test(texto)) return false;
  const d = new Date(`${texto}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(texto);
}

export function criarApp() {
  const consultas = [];

  function criarConsulta(corpo) {
    if (corpo === null || typeof corpo !== 'object' || Array.isArray(corpo)) {
      throw dadosInvalidos('O corpo deve ser um objeto JSON.');
    }
    const { profissionalId, paciente, inicio, duracaoMinutos = 30 } = corpo;
    if (typeof profissionalId !== 'string' || !profissionalId) throw dadosInvalidos('profissionalId é obrigatório.');
    if ('pacienteNome' in corpo) throw dadosInvalidos('pacienteNome não é mais aceito; use paciente: { nome, telefone }.');
    if (paciente === null || typeof paciente !== 'object' || Array.isArray(paciente)) {
      throw dadosInvalidos('paciente é obrigatório: { nome, telefone }.');
    }
    if (typeof paciente.nome !== 'string' || !paciente.nome.trim()) throw dadosInvalidos('paciente.nome é obrigatório.');
    if (typeof paciente.telefone !== 'string' || !TELEFONE.test(paciente.telefone)) {
      throw dadosInvalidos('paciente.telefone é obrigatório, só dígitos, com 10 ou 11 dígitos.');
    }
    if (typeof inicio !== 'string' || !ISO_COM_FUSO.test(inicio) || Number.isNaN(Date.parse(inicio))) {
      throw dadosInvalidos('inicio deve ser uma data ISO 8601 com fuso.');
    }
    if (!DURACOES_PERMITIDAS.includes(duracaoMinutos)) {
      throw new ErroApi(400, 'DURACAO_INVALIDA', 'duracaoMinutos deve ser 15, 30 ou 60.');
    }
    if (!PROFISSIONAIS.some((p) => p.id === profissionalId)) {
      throw new ErroApi(404, 'PROFISSIONAL_NAO_ENCONTRADO', 'Profissional não encontrado.');
    }
    const ini = Date.parse(inicio);
    const fim = ini + duracaoMinutos * 60000;
    const iniMin = Math.floor((((ini + BRASILIA_MS) % DIA_MS) + DIA_MS) % DIA_MS / 60000);
    if (iniMin < ABERTURA_MIN || iniMin + duracaoMinutos > FECHAMENTO_MIN) {
      throw new ErroApi(422, 'FORA_DO_EXPEDIENTE', 'A consulta deve caber entre 08:00 e 18:00 (horário de Brasília).');
    }
    const ocupado = consultas.some(
      (c) =>
        c.profissionalId === profissionalId &&
        c.status !== 'cancelada' &&
        ini < Date.parse(c.inicio) + c.duracaoMinutos * 60000 &&
        Date.parse(c.inicio) < fim,
    );
    if (ocupado) throw new ErroApi(409, 'HORARIO_OCUPADO', 'O profissional já tem consulta nesse horário.');
    const consulta = { id: randomUUID(), profissionalId, paciente: { nome: paciente.nome, telefone: paciente.telefone }, inicio, duracaoMinutos, status: 'agendada' };
    consultas.push(consulta);
    return consulta;
  }

  function buscar(id) {
    const consulta = consultas.find((c) => c.id === id);
    if (!consulta) throw new ErroApi(404, 'CONSULTA_NAO_ENCONTRADA', 'Consulta não encontrada.');
    return consulta;
  }

  function cancelar(id, corpo) {
    const consulta = buscar(id);
    if (corpo !== undefined && (corpo === null || typeof corpo !== 'object' || Array.isArray(corpo))) {
      throw dadosInvalidos('O corpo deve ser um objeto JSON.');
    }
    const motivo = corpo?.motivo;
    if (motivo !== undefined && typeof motivo !== 'string') throw dadosInvalidos('motivo deve ser texto.');
    if (consulta.status === 'cancelada') {
      throw new ErroApi(409, 'CONSULTA_JA_CANCELADA', 'A consulta já está cancelada.');
    }
    consulta.status = 'cancelada';
    if (motivo !== undefined) consulta.motivoCancelamento = motivo;
    return consulta;
  }

  function confirmar(id) {
    const consulta = buscar(id);
    if (consulta.status !== 'agendada') {
      throw new ErroApi(409, 'CONSULTA_NAO_CONFIRMAVEL', 'Só uma consulta agendada pode ser confirmada.');
    }
    consulta.status = 'confirmada';
    return consulta;
  }

  function listar(params) {
    const profissionalId = params.get('profissionalId');
    const data = params.get('data');
    if (data !== null && !dataValida(data)) throw dadosInvalidos('data deve estar no formato AAAA-MM-DD.');
    return consultas.filter(
      (c) =>
        (profissionalId === null || c.profissionalId === profissionalId) &&
        (data === null || diaEmBrasilia(c.inicio) === data),
    );
  }

  async function lerCorpo(req) {
    const partes = [];
    for await (const parte of req) partes.push(parte);
    const texto = Buffer.concat(partes).toString('utf8');
    if (!texto.trim()) return undefined;
    try {
      return JSON.parse(texto);
    } catch {
      throw dadosInvalidos('O corpo não é um JSON válido.');
    }
  }

  async function rotear(req, url) {
    const caminho = url.pathname.replace(/\/+$/, '') || '/';
    const metodo = req.method;
    let m;
    if (caminho === '/profissionais' && metodo === 'GET') return [200, { profissionais: PROFISSIONAIS }];
    if (caminho === '/consultas') {
      if (metodo === 'POST') return [201, criarConsulta(await lerCorpo(req))];
      if (metodo === 'GET') return [200, { consultas: listar(url.searchParams) }];
    }
    if ((m = caminho.match(/^\/consultas\/([^/]+)$/)) && metodo === 'GET') return [200, buscar(decodeURIComponent(m[1]))];
    if ((m = caminho.match(/^\/consultas\/([^/]+)\/cancelar$/)) && metodo === 'POST') {
      return [200, cancelar(decodeURIComponent(m[1]), await lerCorpo(req))];
    }
    if ((m = caminho.match(/^\/consultas\/([^/]+)\/confirmacao$/)) && metodo === 'POST') {
      return [200, confirmar(decodeURIComponent(m[1]))];
    }
    throw new ErroApi(404, 'ROTA_INEXISTENTE', 'Rota inexistente.');
  }

  return createServer(async (req, res) => {
    let status;
    let corpo;
    try {
      [status, corpo] = await rotear(req, new URL(req.url, 'http://localhost'));
    } catch (e) {
      if (!(e instanceof ErroApi)) console.error(e);
      status = e instanceof ErroApi ? e.status : 500;
      corpo = {
        erro: e instanceof ErroApi ? { codigo: e.codigo, mensagem: e.message } : { codigo: 'ERRO_INTERNO', mensagem: 'Erro interno.' },
      };
    }
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(corpo));
  });
}
