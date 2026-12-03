import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

const PROFISSIONAIS = [
  { id: 'p-1', nome: 'Dra. Ana Souza', especialidade: 'obstetrícia' },
  { id: 'p-2', nome: 'Dr. Bruno Lima', especialidade: 'nutrição' },
];

const ISO_COM_FUSO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const TELEFONE = /^\d{10,11}$/;
const DATA =/^\d{4}-\d{2}-\d{2}$/;
const BRASILIA_MS = -3 * 3600 * 1000;
const ABERTURA_MIN = 8 * 60;
const FECHAMENTO_MIN = 18 * 60;
const DURACOES_VALIDAS = [15, 30, 60];

class ErroApi extends Error {
  constructor(status, codigo, mensagem) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}

const diaEmBrasilia = (iso) =>
  new Date(Date.parse(iso) + BRASILIA_MS).toISOString().slice(0, 10);

const minutoNoDiaEmBrasilia = (ms) => {
  const d = new Date(ms + BRASILIA_MS);
  return d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60 + d.getUTCMilliseconds() / 60000;
};

const ehObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function criarApp() {
  const consultas = [];

  const buscar = (id) => {
    const c = consultas.find((x) => x.id === id);
    if (!c) throw new ErroApi(404, 'CONSULTA_NAO_ENCONTRADA', 'Consulta não encontrada.');
    return c;
  };

  function criarConsulta(body) {
    if (!ehObjeto(body)) {
      throw new ErroApi(400, 'DADOS_INVALIDOS', 'O corpo deve ser um objeto JSON.');
    }
    const { profissionalId, paciente, inicio, duracaoMinutos = 30 } = body;
    if (typeof profissionalId !== 'string' || !profissionalId) {
      throw new ErroApi(400, 'DADOS_INVALIDOS', 'profissionalId é obrigatório.');
    }
    if ('pacienteNome' in body) {
      throw new ErroApi(400, 'DADOS_INVALIDOS', 'pacienteNome não é mais aceito; use paciente: { nome, telefone }.');
    }
    if (!ehObjeto(paciente)) {
      throw new ErroApi(400, 'DADOS_INVALIDOS', 'paciente é obrigatório: { nome, telefone }.');
    }
    if (typeof paciente.nome !== 'string' || !paciente.nome.trim()) {
      throw new ErroApi(400, 'DADOS_INVALIDOS', 'paciente.nome é obrigatório.');
    }
    if (typeof paciente.telefone !== 'string' || !TELEFONE.test(paciente.telefone)) {
      throw new ErroApi(400, 'DADOS_INVALIDOS', 'paciente.telefone é obrigatório: só dígitos, 10 ou 11.');
    }
    if (typeof inicio !== 'string' || !ISO_COM_FUSO.test(inicio) || Number.isNaN(Date.parse(inicio))) {
      throw new ErroApi(400, 'DADOS_INVALIDOS', 'inicio deve ser ISO 8601 com fuso.');
    }
    if (!DURACOES_VALIDAS.includes(duracaoMinutos)) {
      throw new ErroApi(400, 'DURACAO_INVALIDA', 'duracaoMinutos deve ser 15, 30 ou 60.');
    }
    if (!PROFISSIONAIS.some((p) => p.id === profissionalId)) {
      throw new ErroApi(404, 'PROFISSIONAL_NAO_ENCONTRADO', 'Profissional não encontrado.');
    }
    const ini = Date.parse(inicio);
    const fim = ini + duracaoMinutos * 60000;
    const minIni = minutoNoDiaEmBrasilia(ini);
    if (minIni < ABERTURA_MIN || minIni + duracaoMinutos > FECHAMENTO_MIN) {
      throw new ErroApi(422, 'FORA_DO_EXPEDIENTE', 'A consulta deve caber inteira entre 08:00 e 18:00 (horário de Brasília).');
    }
    const conflito = consultas.some(
      (c) =>
        c.profissionalId === profissionalId &&
        c.status !== 'cancelada' &&
        ini < Date.parse(c.inicio) + c.duracaoMinutos * 60000 &&
        Date.parse(c.inicio) < fim,
    );
    if (conflito) throw new ErroApi(409, 'HORARIO_OCUPADO', 'O horário se sobrepõe a outra consulta.');
    const consulta = { id: randomUUID(), profissionalId, paciente: { nome: paciente.nome, telefone: paciente.telefone }, inicio, duracaoMinutos, status: 'agendada' };
    consultas.push(consulta);
    return consulta;
  }

  function cancelar(id, body) {
    const c = buscar(id);
    if (body !== undefined && !ehObjeto(body)) {
      throw new ErroApi(400, 'DADOS_INVALIDOS', 'O corpo deve ser um objeto JSON.');
    }
    const motivo = body?.motivo;
    if (motivo !== undefined && typeof motivo !== 'string') {
      throw new ErroApi(400, 'DADOS_INVALIDOS', 'motivo deve ser texto.');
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
      throw new ErroApi(409, 'CONSULTA_NAO_CONFIRMAVEL', 'Só uma consulta agendada pode ser confirmada.');
    }
    c.status = 'confirmada';
    return c;
  }

  function listar(query) {
    const profissionalId = query.get('profissionalId');
    const data = query.get('data');
    if (data !== null && (!DATA.test(data) || Number.isNaN(Date.parse(data)))) {
      throw new ErroApi(400, 'DADOS_INVALIDOS', 'data deve estar no formato AAAA-MM-DD.');
    }
    return consultas.filter(
      (c) =>
        (profissionalId === null || c.profissionalId === profissionalId) &&
        (data === null || diaEmBrasilia(c.inicio) === data),
    );
  }

  async function lerCorpo(req) {
    const partes = [];
    for await (const p of req) partes.push(p);
    const texto = Buffer.concat(partes).toString('utf8');
    if (!texto.trim()) return undefined;
    try {
      return JSON.parse(texto);
    } catch {
      throw new ErroApi(400, 'DADOS_INVALIDOS', 'JSON inválido.');
    }
  }

  async function rotear(req, url) {
    const m = req.method;
    let partes;
    try {
      partes = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    } catch {
      throw new ErroApi(404, 'ROTA_INEXISTENTE', 'Rota inexistente.');
    }
    const [recurso, id, sub] = partes;

    if (recurso === 'profissionais' && partes.length === 1) {
      if (m === 'GET') return [200, { profissionais: PROFISSIONAIS }];
    } else if (recurso === 'consultas') {
      if (partes.length === 1) {
        if (m === 'GET') return [200, { consultas: listar(url.searchParams) }];
        if (m === 'POST') return [201, criarConsulta(await lerCorpo(req))];
      } else if (partes.length === 2 && m === 'GET') {
        return [200, buscar(id)];
      } else if (partes.length === 3 && sub === 'cancelar' && m === 'POST') {
        return [200, cancelar(id, await lerCorpo(req))];
      } else if (partes.length === 3 && sub === 'confirmacao' && m === 'POST') {
        return [200, confirmar(id)];
      }
    }
    throw new ErroApi(404, 'ROTA_INEXISTENTE', 'Rota inexistente.');
  }

  return createServer(async (req, res) => {
    let status;
    let corpo;
    try {
      [status, corpo] = await rotear(req, new URL(req.url, 'http://localhost'));
    } catch (e) {
      if (e instanceof ErroApi) {
        status = e.status;
        corpo = { erro: { codigo: e.codigo, mensagem: e.message } };
      } else {
        status = 500;
        corpo = { erro: { codigo: 'ERRO_INTERNO', mensagem: 'Erro interno.' } };
      }
    }
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(corpo));
  });
}
