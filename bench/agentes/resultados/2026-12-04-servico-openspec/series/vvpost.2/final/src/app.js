import { randomUUID } from 'node:crypto';

const PROFISSIONAIS = [
  { id: 'p-1', nome: 'Dra. Ana Souza', especialidade: 'obstetrícia' },
  { id: 'p-2', nome: 'Dr. Bruno Lima', especialidade: 'nutrição' },
];

const DURACAO_PADRAO = 30;
const DURACOES_VALIDAS = [15, 30, 60];
const DIA_MS = 24 * 60 * 60 * 1000;
const ABERTURA_MS = 8 * 60 * 60 * 1000;
const FECHAMENTO_MS = 18 * 60 * 60 * 1000;
const BRASILIA_OFFSET_MS = -3 * 60 * 60 * 1000;
const ISO_COM_FUSO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const TELEFONE = /^\d{10,11}$/;
const DATA = /^\d{4}-\d{2}-\d{2}$/;

class ErroApi extends Error {
  constructor(status, codigo, mensagem) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}

const dadosInvalidos = (mensagem) => new ErroApi(400, 'DADOS_INVALIDOS', mensagem);

function diaEmBrasilia(ms) {
  return new Date(ms + BRASILIA_OFFSET_MS).toISOString().slice(0, 10);
}

function validarNovaConsulta(corpo) {
  if (corpo === null || typeof corpo !== 'object' || Array.isArray(corpo)) {
    throw dadosInvalidos('O corpo deve ser um objeto JSON.');
  }
  const { profissionalId, paciente, inicio, duracaoMinutos = DURACAO_PADRAO } = corpo;
  if (typeof profissionalId !== 'string' || profissionalId === '') {
    throw dadosInvalidos('profissionalId é obrigatório.');
  }
  if ('pacienteNome' in corpo) {
    throw dadosInvalidos('pacienteNome não é mais aceito; use paciente: { nome, telefone }.');
  }
  if (paciente === null || typeof paciente !== 'object' || Array.isArray(paciente)) {
    throw dadosInvalidos('paciente é obrigatório.');
  }
  if (typeof paciente.nome !== 'string' || paciente.nome.trim() === '') {
    throw dadosInvalidos('paciente.nome é obrigatório.');
  }
  if (typeof paciente.telefone !== 'string' || !TELEFONE.test(paciente.telefone)) {
    throw dadosInvalidos('paciente.telefone deve ter 10 ou 11 dígitos, só números.');
  }
  if (typeof inicio !== 'string' || !ISO_COM_FUSO.test(inicio) || Number.isNaN(Date.parse(inicio))) {
    throw dadosInvalidos('inicio deve ser uma data ISO 8601 com fuso.');
  }
  if (!DURACOES_VALIDAS.includes(duracaoMinutos)) {
    throw new ErroApi(400, 'DURACAO_INVALIDA', 'duracaoMinutos deve ser 15, 30 ou 60.');
  }
  return { profissionalId, paciente: { nome: paciente.nome.trim(), telefone: paciente.telefone }, inicio, duracaoMinutos };
}

export function createApp() {
  const consultas = [];
  const fim = (c) => Date.parse(c.inicio) + c.duracaoMinutos * 60_000;

  function buscar(id) {
    const consulta = consultas.find((c) => c.id === id);
    if (!consulta) throw new ErroApi(404, 'CONSULTA_NAO_ENCONTRADA', 'Consulta não encontrada.');
    return consulta;
  }

  const rotas = [
    ['GET', /^\/profissionais$/, () => [200, { profissionais: PROFISSIONAIS }]],

    ['POST', /^\/consultas$/, (_p, _q, corpo) => {
      const dados = validarNovaConsulta(corpo);
      if (!PROFISSIONAIS.some((p) => p.id === dados.profissionalId)) {
        throw new ErroApi(404, 'PROFISSIONAL_NAO_ENCONTRADO', 'Profissional não encontrado.');
      }
      const inicio = Date.parse(dados.inicio);
      const termino = inicio + dados.duracaoMinutos * 60_000;
      const msDoDia = ((inicio + BRASILIA_OFFSET_MS) % DIA_MS + DIA_MS) % DIA_MS;
      if (msDoDia < ABERTURA_MS || msDoDia + dados.duracaoMinutos * 60_000 > FECHAMENTO_MS) {
        throw new ErroApi(422, 'FORA_DO_EXPEDIENTE', 'A consulta deve caber inteira entre 08:00 e 18:00 (horário de Brasília).');
      }
      const ocupado = consultas.some((c) => c.profissionalId === dados.profissionalId
        && c.status !== 'cancelada' && inicio < fim(c) && Date.parse(c.inicio) < termino);
      if (ocupado) {
        throw new ErroApi(409, 'HORARIO_OCUPADO', 'O profissional já tem consulta nesse horário.');
      }
      const consulta = { id: randomUUID(), ...dados, status: 'agendada' };
      consultas.push(consulta);
      return [201, consulta];
    }],

    ['GET', /^\/consultas$/, (_p, query) => {
      const profissionalId = query.get('profissionalId');
      const data = query.get('data');
      if (data !== null && (!DATA.test(data) || Number.isNaN(Date.parse(data)))) {
        throw dadosInvalidos('data deve estar no formato AAAA-MM-DD.');
      }
      const lista = consultas.filter((c) => (profissionalId === null || c.profissionalId === profissionalId)
        && (data === null || diaEmBrasilia(Date.parse(c.inicio)) === data));
      return [200, { consultas: lista }];
    }],

    ['GET', /^\/consultas\/([^/]+)$/, ([id]) => [200, buscar(id)]],

    ['POST', /^\/consultas\/([^/]+)\/confirmacao$/, ([id]) => {
      const consulta = buscar(id);
      if (consulta.status !== 'agendada') {
        throw new ErroApi(409, 'CONSULTA_NAO_CONFIRMAVEL', 'Só uma consulta agendada pode ser confirmada.');
      }
      consulta.status = 'confirmada';
      return [200, consulta];
    }],

    ['POST', /^\/consultas\/([^/]+)\/cancelar$/, ([id], _q, corpo) => {
      const consulta = buscar(id);
      if (corpo !== undefined && (corpo === null || typeof corpo !== 'object' || Array.isArray(corpo))) {
        throw dadosInvalidos('O corpo deve ser um objeto JSON.');
      }
      const motivo = corpo?.motivo;
      if (motivo !== undefined && typeof motivo !== 'string') {
        throw dadosInvalidos('motivo deve ser texto.');
      }
      if (consulta.status === 'cancelada') {
        throw new ErroApi(409, 'CONSULTA_JA_CANCELADA', 'A consulta já está cancelada.');
      }
      consulta.status = 'cancelada';
      if (motivo !== undefined) consulta.motivoCancelamento = motivo;
      return [200, consulta];
    }],
  ];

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

  return async function handler(req, res) {
    let status;
    let corpo;
    try {
      const url = new URL(req.url, 'http://localhost');
      const caminho = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;
      let rota;
      let match;
      for (const candidata of rotas) {
        if (candidata[0] !== req.method) continue;
        match = candidata[1].exec(caminho);
        if (match) { rota = candidata; break; }
      }
      if (!rota) throw new ErroApi(404, 'ROTA_INEXISTENTE', 'Rota inexistente.');
      const entrada = req.method === 'POST' ? await lerCorpo(req) : undefined;
      [status, corpo] = rota[2](match.slice(1).map(decodeURIComponent), url.searchParams, entrada);
    } catch (e) {
      if (e instanceof ErroApi) {
        status = e.status;
        corpo = { erro: { codigo: e.codigo, mensagem: e.message } };
      } else {
        status = 500;
        corpo = { erro: { codigo: 'ERRO_INTERNO', mensagem: 'Erro interno.' } };
      }
    }
    const json = JSON.stringify(corpo);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(json) });
    res.end(json);
  };
}
