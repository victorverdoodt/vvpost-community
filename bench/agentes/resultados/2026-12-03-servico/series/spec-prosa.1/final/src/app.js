import { createServer } from 'node:http';

const PROFISSIONAIS = [
  { id: 'p-1', nome: 'Dra. Ana Souza', especialidade: 'obstetrícia' },
  { id: 'p-2', nome: 'Dr. Bruno Lima', especialidade: 'nutrição' },
];

const ISO_COM_FUSO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/i;
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const TELEFONE = /^\d{10,11}$/;
const BRASILIA_MS = -3 * 3600 * 1000;
const ABERTURA_MIN = 8 * 60;
const FECHAMENTO_MIN = 18 * 60;
const DIA_MS = 24 * 3600 * 1000;
const DURACOES = [15, 30, 60];

class ErroApi extends Error {
  constructor(status, codigo, mensagem) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}
const invalido = (m) => new ErroApi(400, 'DADOS_INVALIDOS', m);
const duracaoInvalida = () =>
  new ErroApi(400, 'DURACAO_INVALIDA', 'duracaoMinutos deve ser 15, 30 ou 60.');

const ehObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function diaBrasilia(ms) {
  return new Date(ms + BRASILIA_MS).toISOString().slice(0, 10);
}

// A consulta inteira precisa caber, no mesmo dia (Brasília), entre 08:00 e 18:00.
function dentroDoExpediente(inicioMs, duracaoMinutos) {
  const local = inicioMs + BRASILIA_MS;
  const minutoInicio = (((local % DIA_MS) + DIA_MS) % DIA_MS) / 60000;
  return minutoInicio >= ABERTURA_MIN && minutoInicio + duracaoMinutos <= FECHAMENTO_MIN;
}

function dataValida(texto) {
  if (!DATA.test(texto)) return false;
  const d = new Date(`${texto}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === texto;
}

function validarNovaConsulta(corpo) {
  if (!ehObjeto(corpo)) throw invalido('O corpo deve ser um objeto JSON.');
  const { profissionalId, paciente, inicio, duracaoMinutos = 30 } = corpo;
  if ('duracaoMin' in corpo) throw invalido('duracaoMin não é mais aceito; use duracaoMinutos.');
  if ('pacienteNome' in corpo) throw invalido('pacienteNome não é mais aceito; use paciente.');
  if (typeof profissionalId !== 'string' || !profissionalId)
    throw invalido('profissionalId é obrigatório.');
  if (!ehObjeto(paciente)) throw invalido('paciente é obrigatório.');
  if (typeof paciente.nome !== 'string' || !paciente.nome.trim())
    throw invalido('paciente.nome é obrigatório.');
  if (typeof paciente.telefone !== 'string' || !TELEFONE.test(paciente.telefone))
    throw invalido('paciente.telefone deve ter 10 ou 11 dígitos, só números.');
  if (typeof inicio !== 'string' || !ISO_COM_FUSO.test(inicio) || Number.isNaN(Date.parse(inicio)))
    throw invalido('inicio deve ser ISO 8601 com fuso.');
  if (!DURACOES.includes(duracaoMinutos)) throw duracaoInvalida();
  return {
    profissionalId,
    paciente: { nome: paciente.nome.trim(), telefone: paciente.telefone },
    inicio,
    duracaoMinutos,
  };
}

export function criarApp() {
  const consultas = [];

  const inicioMs = (c) => Date.parse(c.inicio);
  const fimMs = (c) => inicioMs(c) + c.duracaoMinutos * 60000;

  function agendar(corpo) {
    const dados = validarNovaConsulta(corpo);
    if (!PROFISSIONAIS.some((p) => p.id === dados.profissionalId))
      throw new ErroApi(404, 'PROFISSIONAL_NAO_ENCONTRADO', 'Profissional não encontrado.');
    if (!dentroDoExpediente(Date.parse(dados.inicio), dados.duracaoMinutos))
      throw new ErroApi(
        422,
        'FORA_DO_EXPEDIENTE',
        'A consulta deve caber inteira entre 08:00 e 18:00 (horário de Brasília).',
      );
    const consulta = { id: `c-${consultas.length + 1}`, ...dados, status: 'agendada' };
    const ocupado = consultas.some(
      (c) =>
        c.status !== 'cancelada' &&
        c.profissionalId === consulta.profissionalId &&
        inicioMs(c) < fimMs(consulta) &&
        inicioMs(consulta) < fimMs(c),
    );
    if (ocupado)
      throw new ErroApi(409, 'HORARIO_OCUPADO', 'O profissional já tem consulta nesse horário.');
    consultas.push(consulta);
    return consulta;
  }

  function listar(params) {
    const profissionalId = params.get('profissionalId');
    const data = params.get('data');
    if (data !== null && !dataValida(data)) throw invalido('data deve estar no formato AAAA-MM-DD.');
    return consultas
      .filter((c) => profissionalId === null || c.profissionalId === profissionalId)
      .filter((c) => data === null || diaBrasilia(inicioMs(c)) === data)
      .sort((a, b) => inicioMs(a) - inicioMs(b));
  }

  function buscar(id) {
    const c = consultas.find((x) => x.id === id);
    if (!c) throw new ErroApi(404, 'CONSULTA_NAO_ENCONTRADA', 'Consulta não encontrada.');
    return c;
  }

  function cancelar(id, corpo) {
    const c = buscar(id);
    if (corpo !== undefined && !ehObjeto(corpo)) throw invalido('O corpo deve ser um objeto JSON.');
    const motivo = corpo?.motivo;
    if (motivo !== undefined && motivo !== null && typeof motivo !== 'string')
      throw invalido('motivo deve ser texto.');
    if (c.status === 'cancelada')
      throw new ErroApi(409, 'CONSULTA_JA_CANCELADA', 'A consulta já está cancelada.');
    c.status = 'cancelada';
    c.motivoCancelamento = motivo ?? null;
    return c;
  }

  function confirmar(id) {
    const c = buscar(id);
    if (c.status !== 'agendada')
      throw new ErroApi(409, 'CONSULTA_NAO_CONFIRMAVEL', 'Só uma consulta agendada pode ser confirmada.');
    c.status = 'confirmada';
    return c;
  }

  async function lerCorpo(req, obrigatorio) {
    const partes = [];
    for await (const p of req) partes.push(p);
    const texto = Buffer.concat(partes).toString('utf8');
    if (!texto.trim()) {
      if (obrigatorio) throw invalido('O corpo é obrigatório.');
      return undefined;
    }
    try {
      return JSON.parse(texto);
    } catch {
      throw invalido('JSON malformado.');
    }
  }

  async function rotear(req) {
    const url = new URL(req.url, 'http://localhost');
    const caminho = url.pathname.replace(/\/+$/, '') || '/';
    const { method } = req;
    let m;

    if (caminho === '/profissionais' && method === 'GET')
      return [200, { profissionais: PROFISSIONAIS }];
    if (caminho === '/consultas' && method === 'POST')
      return [201, agendar(await lerCorpo(req, true))];
    if (caminho === '/consultas' && method === 'GET')
      return [200, { consultas: listar(url.searchParams) }];
    if ((m = /^\/consultas\/([^/]+)$/.exec(caminho)) && method === 'GET')
      return [200, buscar(decodeURIComponent(m[1]))];
    if ((m = /^\/consultas\/([^/]+)\/cancelar$/.exec(caminho)) && method === 'POST')
      return [200, cancelar(decodeURIComponent(m[1]), await lerCorpo(req, false))];
    if ((m = /^\/consultas\/([^/]+)\/confirmacao$/.exec(caminho)) && method === 'POST')
      return [200, confirmar(decodeURIComponent(m[1]))];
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
        status = 400;
        corpo = { erro: { codigo: 'DADOS_INVALIDOS', mensagem: 'URL malformada.' } };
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
