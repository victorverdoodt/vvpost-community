import http from 'node:http';
import { randomUUID } from 'node:crypto';

const PROFISSIONAIS = [
  { id: 'p-1', nome: 'Dra. Ana Souza', especialidade: 'obstetrícia' },
  { id: 'p-2', nome: 'Dr. Bruno Lima', especialidade: 'nutrição' },
];

const ISO_COM_FUSO =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i;
const DATA = /^\d{4}-\d{2}-\d{2}$/;

const formatoBrasilia = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

class ErroApi extends Error {
  constructor(status, codigo, mensagem) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}

const DURACOES_VALIDAS = [15, 30, 60];

const dadosInvalidos = (m) => new ErroApi(400, 'DADOS_INVALIDOS', m);

function diaEmBrasilia(iso) {
  return formatoBrasilia.format(new Date(iso));
}

// Brasília não tem horário de verão desde 2019: offset fixo de -03:00.
const ABERTURA = '08:00:00-03:00';
const FECHAMENTO = '18:00:00-03:00';

function dentroDoExpediente(ini, fim) {
  const dia = diaEmBrasilia(ini);
  return ini >= Date.parse(`${dia}T${ABERTURA}`) && fim <= Date.parse(`${dia}T${FECHAMENTO}`);
}

function dataValida(s) {
  if (!DATA.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
}

async function lerJson(req, opcional = false) {
  const partes = [];
  for await (const p of req) partes.push(p);
  const texto = Buffer.concat(partes).toString('utf8');
  if (texto.trim() === '') {
    if (opcional) return {};
    throw dadosInvalidos('Corpo da requisição ausente.');
  }
  let corpo;
  try {
    corpo = JSON.parse(texto);
  } catch {
    throw dadosInvalidos('Corpo da requisição não é um JSON válido.');
  }
  if (corpo === null || typeof corpo !== 'object' || Array.isArray(corpo)) {
    throw dadosInvalidos('Corpo da requisição deve ser um objeto JSON.');
  }
  return corpo;
}

export function criarServidor() {
  const consultas = [];

  function buscar(id) {
    const c = consultas.find((x) => x.id === id);
    if (!c) throw new ErroApi(404, 'CONSULTA_NAO_ENCONTRADA', 'Consulta não encontrada.');
    return c;
  }

  function criarConsulta(corpo) {
    const { profissionalId, paciente, inicio } = corpo;
    const duracaoMinutos = corpo.duracaoMinutos === undefined ? 30 : corpo.duracaoMinutos;

    if (typeof profissionalId !== 'string' || profissionalId === '')
      throw dadosInvalidos('profissionalId é obrigatório.');
    if ('pacienteNome' in corpo)
      throw dadosInvalidos('pacienteNome não é mais aceito; use paciente: { nome, telefone }.');
    if (typeof paciente !== 'object' || paciente === null || Array.isArray(paciente))
      throw dadosInvalidos('paciente é obrigatório: { nome, telefone }.');
    if (typeof paciente.nome !== 'string' || paciente.nome.trim() === '')
      throw dadosInvalidos('paciente.nome é obrigatório.');
    if (typeof paciente.telefone !== 'string' || !/^\d{10,11}$/.test(paciente.telefone))
      throw dadosInvalidos('paciente.telefone é obrigatório: só dígitos, 10 ou 11 dígitos.');
    if (
      typeof inicio !== 'string' ||
      !ISO_COM_FUSO.test(inicio) ||
      Number.isNaN(Date.parse(inicio))
    )
      throw dadosInvalidos('inicio deve ser ISO 8601 com fuso horário.');
    if (!DURACOES_VALIDAS.includes(duracaoMinutos))
      throw new ErroApi(400, 'DURACAO_INVALIDA', 'duracaoMinutos deve ser 15, 30 ou 60.');

    if (!PROFISSIONAIS.some((p) => p.id === profissionalId))
      throw new ErroApi(404, 'PROFISSIONAL_NAO_ENCONTRADO', 'Profissional não encontrado.');

    const ini = Date.parse(inicio);
    const fim = ini + duracaoMinutos * 60000;
    if (!dentroDoExpediente(ini, fim))
      throw new ErroApi(
        422,
        'FORA_DO_EXPEDIENTE',
        'A consulta deve caber inteira entre 08:00 e 18:00 (horário de Brasília).',
      );
    const conflito = consultas.some(
      (c) =>
        c.profissionalId === profissionalId &&
        c.status !== 'cancelada' &&
        ini < Date.parse(c.inicio) + c.duracaoMinutos * 60000 &&
        Date.parse(c.inicio) < fim,
    );
    if (conflito)
      throw new ErroApi(409, 'HORARIO_OCUPADO', 'Horário sobrepõe outra consulta do profissional.');

    const consulta = {
      id: randomUUID(),
      profissionalId,
      paciente: { nome: paciente.nome, telefone: paciente.telefone },
      inicio,
      duracaoMinutos,
      status: 'agendada',
    };
    consultas.push(consulta);
    return consulta;
  }

  async function rotear(req) {
    const url = new URL(req.url, 'http://localhost');
    const caminho = url.pathname.replace(/\/+$/, '') || '/';
    const metodo = req.method;

    if (caminho === '/profissionais' && metodo === 'GET')
      return [200, { profissionais: PROFISSIONAIS }];

    if (caminho === '/consultas') {
      if (metodo === 'POST') return [201, criarConsulta(await lerJson(req))];
      if (metodo === 'GET') {
        const profissionalId = url.searchParams.get('profissionalId');
        const data = url.searchParams.get('data');
        if (data !== null && !dataValida(data))
          throw dadosInvalidos('data deve estar no formato AAAA-MM-DD.');
        const lista = consultas.filter(
          (c) =>
            (profissionalId === null || c.profissionalId === profissionalId) &&
            (data === null || diaEmBrasilia(c.inicio) === data),
        );
        return [200, { consultas: lista }];
      }
    }

    const m = caminho.match(/^\/consultas\/([^/]+)(\/cancelar|\/confirmacao)?$/);
    if (m) {
      let id;
      try {
        id = decodeURIComponent(m[1]);
      } catch {
        id = m[1];
      }
      if (!m[2] && metodo === 'GET') return [200, buscar(id)];
      if (m[2] === '/confirmacao' && metodo === 'POST') {
        const c = buscar(id);
        if (c.status !== 'agendada')
          throw new ErroApi(
            409,
            'CONSULTA_NAO_CONFIRMAVEL',
            'Só consultas agendadas podem ser confirmadas.',
          );
        c.status = 'confirmada';
        return [200, c];
      }
      if (m[2] === '/cancelar' && metodo === 'POST') {
        const corpo = await lerJson(req, true);
        if (corpo.motivo !== undefined && typeof corpo.motivo !== 'string')
          throw dadosInvalidos('motivo deve ser texto.');
        const c = buscar(id);
        if (c.status === 'cancelada')
          throw new ErroApi(409, 'CONSULTA_JA_CANCELADA', 'Consulta já cancelada.');
        c.status = 'cancelada';
        c.motivoCancelamento = corpo.motivo ?? null;
        return [200, c];
      }
    }

    throw new ErroApi(404, 'ROTA_INEXISTENTE', 'Rota inexistente.');
  }

  return http.createServer(async (req, res) => {
    let status, corpo;
    try {
      [status, corpo] = await rotear(req);
    } catch (e) {
      if (e instanceof ErroApi) {
        status = e.status;
        corpo = { erro: { codigo: e.codigo, mensagem: e.message } };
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
