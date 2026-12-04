import { randomUUID } from 'node:crypto';

const PROFISSIONAIS = [
  { id: 'p-1', nome: 'Dra. Ana Souza', especialidade: 'obstetrícia' },
  { id: 'p-2', nome: 'Dr. Bruno Lima', especialidade: 'nutrição' },
];

const ISO_COM_FUSO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const TELEFONE = /^\d{10,11}$/;
const DATA =/^\d{4}-\d{2}-\d{2}$/;
const DIA_BRASILIA = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const HORA_BRASILIA = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Sao_Paulo',
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
});
const DURACOES_MIN = [15, 30, 60];
const ABERTURA_MIN =8 * 60;
const FECHAMENTO_MIN = 18 * 60;

function minutoDoDiaBrasilia(ms) {
  const [h, m] = HORA_BRASILIA.format(new Date(ms)).split(':').map(Number);
  return h * 60 + m;
}

class ErroApi extends Error {
  constructor(status, codigo, mensagem) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}

function lerJson(texto) {
  if (texto.trim() === '') return {};
  try {
    return JSON.parse(texto);
  } catch {
    throw new ErroApi(400, 'DADOS_INVALIDOS', 'Corpo da requisição não é um JSON válido.');
  }
}

function objeto(corpo) {
  if (corpo === null || typeof corpo !== 'object' || Array.isArray(corpo)) {
    throw new ErroApi(400, 'DADOS_INVALIDOS', 'O corpo deve ser um objeto JSON.');
  }
  return corpo;
}

export function criarApp() {
  const consultas = [];

  function validarNovaConsulta(corpo) {
    const { profissionalId, paciente, inicio, duracaoMinutos = 30 } = objeto(corpo);
    if ('pacienteNome' in corpo) {
      throw new ErroApi(400, 'DADOS_INVALIDOS', 'pacienteNome não é mais aceito; use paciente: { nome, telefone }.');
    }
    if (typeof profissionalId !== 'string' || profissionalId === '') {
      throw new ErroApi(400, 'DADOS_INVALIDOS', 'profissionalId é obrigatório.');
    }
    if (paciente === null || typeof paciente !== 'object' || Array.isArray(paciente)) {
      throw new ErroApi(400, 'DADOS_INVALIDOS', 'paciente é obrigatório e deve ser { nome, telefone }.');
    }
    if (typeof paciente.nome !== 'string' || paciente.nome.trim() === '') {
      throw new ErroApi(400, 'DADOS_INVALIDOS', 'paciente.nome é obrigatório.');
    }
    if (typeof paciente.telefone !== 'string' || !TELEFONE.test(paciente.telefone)) {
      throw new ErroApi(400, 'DADOS_INVALIDOS', 'paciente.telefone deve ter 10 ou 11 dígitos, somente números.');
    }
    if (typeof inicio !== 'string' || !ISO_COM_FUSO.test(inicio) || Number.isNaN(Date.parse(inicio))) {
      throw new ErroApi(400, 'DADOS_INVALIDOS', 'inicio deve ser ISO 8601 com fuso.');
    }
    if (!DURACOES_MIN.includes(duracaoMinutos)) {
      throw new ErroApi(400, 'DURACAO_INVALIDA', 'duracaoMinutos deve ser 15, 30 ou 60.');
    }
    return {
      profissionalId,
      paciente: { nome: paciente.nome, telefone: paciente.telefone },
      inicio,
      duracaoMinutos,
    };
  }

  function criar(corpo) {
    const dados = validarNovaConsulta(corpo);
    if (!PROFISSIONAIS.some((p) => p.id === dados.profissionalId)) {
      throw new ErroApi(404, 'PROFISSIONAL_NAO_ENCONTRADO', 'Profissional não encontrado.');
    }
    const ini = Date.parse(dados.inicio);
    const fim = ini + dados.duracaoMinutos * 60_000;
    const inicioMin = minutoDoDiaBrasilia(ini);
    if (inicioMin < ABERTURA_MIN || inicioMin + dados.duracaoMinutos > FECHAMENTO_MIN) {
      throw new ErroApi(422, 'FORA_DO_EXPEDIENTE', 'A consulta deve caber inteira entre 08:00 e 18:00 (Brasília).');
    }
    const conflito = consultas.some(
      (c) =>
        c.status !== 'cancelada' &&
        c.profissionalId === dados.profissionalId &&
        ini < Date.parse(c.inicio) + c.duracaoMinutos * 60_000 &&
        Date.parse(c.inicio) < fim,
    );
    if (conflito) {
      throw new ErroApi(409, 'HORARIO_OCUPADO', 'O horário sobrepõe outra consulta do profissional.');
    }
    const consulta = { id: randomUUID(), ...dados, status: 'agendada' };
    consultas.push(consulta);
    return { status: 201, corpo: consulta };
  }

  function listar(params) {
    const profissionalId = params.get('profissionalId');
    const data = params.get('data');
    if (data !== null && (!DATA.test(data) || Number.isNaN(Date.parse(`${data}T00:00:00Z`)))) {
      throw new ErroApi(400, 'DADOS_INVALIDOS', 'data deve estar no formato AAAA-MM-DD.');
    }
    const lista = consultas.filter(
      (c) =>
        (profissionalId === null || c.profissionalId === profissionalId) &&
        (data === null || DIA_BRASILIA.format(new Date(c.inicio)) === data),
    );
    return { status: 200, corpo: { consultas: lista } };
  }

  function buscar(id) {
    const consulta = consultas.find((c) => c.id === id);
    if (!consulta) throw new ErroApi(404, 'CONSULTA_NAO_ENCONTRADA', 'Consulta não encontrada.');
    return consulta;
  }

  function cancelar(id, corpo) {
    const consulta = buscar(id);
    const { motivo } = objeto(corpo);
    if (motivo !== undefined && typeof motivo !== 'string') {
      throw new ErroApi(400, 'DADOS_INVALIDOS', 'motivo deve ser texto.');
    }
    if (consulta.status === 'cancelada') {
      throw new ErroApi(409, 'CONSULTA_JA_CANCELADA', 'A consulta já está cancelada.');
    }
    consulta.status = 'cancelada';
    if (motivo !== undefined) consulta.motivoCancelamento = motivo;
    return { status: 200, corpo: consulta };
  }

  function confirmar(id) {
    const consulta = buscar(id);
    if (consulta.status !== 'agendada') {
      throw new ErroApi(409, 'CONSULTA_NAO_CONFIRMAVEL', 'Só uma consulta agendada pode ser confirmada.');
    }
    consulta.status = 'confirmada';
    return { status: 200, corpo: consulta };
  }

  function rotear(metodo, url, texto) {
    const partes = url.pathname.split('/').filter(Boolean);
    if (partes[0] === 'profissionais' && partes.length === 1 && metodo === 'GET') {
      return { status: 200, corpo: { profissionais: PROFISSIONAIS } };
    }
    if (partes[0] === 'consultas') {
      if (partes.length === 1 && metodo === 'POST') return criar(lerJson(texto));
      if (partes.length === 1 && metodo === 'GET') return listar(url.searchParams);
      if (partes.length === 2 && metodo === 'GET') return { status: 200, corpo: buscar(partes[1]) };
      if (partes.length === 3 && partes[2] === 'cancelar' && metodo === 'POST') {
        return cancelar(partes[1], lerJson(texto));
      }
      if (partes.length === 3 && partes[2] === 'confirmacao' && metodo === 'POST') return confirmar(partes[1]);
    }
    throw new ErroApi(404, 'ROTA_INEXISTENTE', 'Rota inexistente.');
  }

  return async function handler(req, res) {
    let resposta;
    try {
      let texto = '';
      for await (const pedaco of req) texto += pedaco;
      resposta = rotear(req.method, new URL(req.url, 'http://localhost'), texto);
    } catch (e) {
      resposta = e instanceof ErroApi
        ? { status: e.status, corpo: { erro: { codigo: e.codigo, mensagem: e.message } } }
        : { status: 500, corpo: { erro: { codigo: 'ERRO_INTERNO', mensagem: 'Erro interno.' } } };
    }
    res.writeHead(resposta.status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(resposta.corpo));
  };
}
