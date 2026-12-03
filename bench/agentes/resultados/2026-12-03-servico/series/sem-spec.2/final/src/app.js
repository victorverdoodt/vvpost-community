import http from 'node:http';
import { randomUUID } from 'node:crypto';

const PROFISSIONAIS = [
  { id: 'p-1', nome: 'Dra. Ana Souza', especialidade: 'obstetrícia' },
  { id: 'p-2', nome: 'Dr. Bruno Lima', especialidade: 'nutrição' },
];

const EXPEDIENTE_INI_MIN = 8 * 60;
const EXPEDIENTE_FIM_MIN = 18 * 60;
const DURACOES_VALIDAS = [15, 30, 60];

const ISO_COM_FUSO =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i;

class ErroApi extends Error {
  constructor(status, codigo, mensagem) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}

const dadosInvalidos = (msg) => new ErroApi(400, 'DADOS_INVALIDOS', msg);
const naoEncontrada = () => new ErroApi(404, 'CONSULTA_NAO_ENCONTRADA', 'Consulta não encontrada.');

const formatoDia = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const diaEmBrasilia = (ms) => formatoDia.format(new Date(ms));

function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    const partes = [];
    req.on('data', (c) => partes.push(c));
    req.on('end', () => {
      const texto = Buffer.concat(partes).toString('utf8');
      if (texto.trim() === '') return resolve(undefined);
      try {
        resolve(JSON.parse(texto));
      } catch {
        reject(dadosInvalidos('Corpo da requisição não é um JSON válido.'));
      }
    });
    req.on('error', reject);
  });
}

const ehObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function criarServidor() {
  const consultas = new Map();
  const intervalos = new Map(); // id -> { ini, fim } em ms

  function criarConsulta(corpo) {
    if (!ehObjeto(corpo)) throw dadosInvalidos('O corpo deve ser um objeto JSON.');
    const { profissionalId, paciente, inicio, duracaoMinutos = 30 } = corpo;
    if (typeof profissionalId !== 'string' || profissionalId === '')
      throw dadosInvalidos('profissionalId é obrigatório.');
    if ('pacienteNome' in corpo)
      throw dadosInvalidos('pacienteNome não é mais aceito; use paciente: { nome, telefone }.');
    if (!ehObjeto(paciente)) throw dadosInvalidos('paciente é obrigatório: { nome, telefone }.');
    if (typeof paciente.nome !== 'string' || paciente.nome.trim() === '')
      throw dadosInvalidos('paciente.nome é obrigatório.');
    if (typeof paciente.telefone !== 'string' || !/^\d{10,11}$/.test(paciente.telefone))
      throw dadosInvalidos('paciente.telefone é obrigatório: apenas dígitos, 10 ou 11.');
    if (typeof inicio !== 'string' || !ISO_COM_FUSO.test(inicio) || Number.isNaN(Date.parse(inicio)))
      throw dadosInvalidos('inicio deve ser uma data ISO 8601 com fuso.');
    if ('duracaoMin' in corpo)
      throw dadosInvalidos('duracaoMin não é mais aceito; use duracaoMinutos.');
    if (!DURACOES_VALIDAS.includes(duracaoMinutos))
      throw new ErroApi(400, 'DURACAO_INVALIDA', 'duracaoMinutos deve ser 15, 30 ou 60.');

    if (!PROFISSIONAIS.some((p) => p.id === profissionalId))
      throw new ErroApi(404, 'PROFISSIONAL_NAO_ENCONTRADO', 'Profissional não encontrado.');

    const ini = Date.parse(inicio);
    const fim = ini + duracaoMinutos * 60000;
    // Brasília é UTC-3 fixo (sem horário de verão). Expediente: 08:00–18:00, consulta inteira no mesmo dia.
    const local = ini - 3 * 3600000;
    const minIni = Math.floor((((local % 86400000) + 86400000) % 86400000) / 60000);
    if (minIni < EXPEDIENTE_INI_MIN || minIni + duracaoMinutos > EXPEDIENTE_FIM_MIN)
      throw new ErroApi(
        422,
        'FORA_DO_EXPEDIENTE',
        'A consulta deve caber no expediente (08:00 às 18:00, horário de Brasília).',
      );
    for (const c of consultas.values()) {
      if (c.profissionalId !== profissionalId || c.status === 'cancelada') continue;
      const o = intervalos.get(c.id);
      if (ini < o.fim && o.ini < fim)
        throw new ErroApi(409, 'HORARIO_OCUPADO', 'O horário sobrepõe outra consulta do profissional.');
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
    intervalos.set(consulta.id, { ini, fim });
    return consulta;
  }

  function listar(url) {
    const profissionalId = url.searchParams.get('profissionalId');
    const data = url.searchParams.get('data');
    if (data !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(data) || Number.isNaN(Date.parse(data))))
      throw dadosInvalidos('data deve estar no formato AAAA-MM-DD.');
    let lista = [...consultas.values()];
    if (profissionalId !== null) lista = lista.filter((c) => c.profissionalId === profissionalId);
    if (data !== null) lista = lista.filter((c) => diaEmBrasilia(intervalos.get(c.id).ini) === data);
    return { consultas: lista };
  }

  function cancelar(id, corpo) {
    const consulta = consultas.get(id);
    if (!consulta) throw naoEncontrada();
    if (corpo !== undefined && !ehObjeto(corpo)) throw dadosInvalidos('O corpo deve ser um objeto JSON.');
    const motivo = corpo?.motivo;
    if (motivo !== undefined && typeof motivo !== 'string') throw dadosInvalidos('motivo deve ser texto.');
    if (consulta.status === 'cancelada')
      throw new ErroApi(409, 'CONSULTA_JA_CANCELADA', 'A consulta já está cancelada.');
    consulta.status = 'cancelada';
    if (motivo !== undefined) consulta.motivoCancelamento = motivo;
    return consulta;
  }

  function confirmar(id) {
    const consulta = consultas.get(id);
    if (!consulta) throw naoEncontrada();
    if (consulta.status !== 'agendada')
      throw new ErroApi(409, 'CONSULTA_NAO_CONFIRMAVEL', 'Só uma consulta agendada pode ser confirmada.');
    consulta.status = 'confirmada';
    return consulta;
  }

  async function rotear(req) {
    const url = new URL(req.url, 'http://localhost');
    let partes;
    try {
      partes = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    } catch {
      throw new ErroApi(404, 'ROTA_INEXISTENTE', 'Rota inexistente.');
    }
    const m = req.method;

    if (partes.length === 1 && partes[0] === 'profissionais' && m === 'GET')
      return [200, { profissionais: PROFISSIONAIS }];
    if (partes[0] === 'consultas') {
      if (partes.length === 1 && m === 'GET') return [200, listar(url)];
      if (partes.length === 1 && m === 'POST') return [201, criarConsulta(await lerCorpo(req))];
      if (partes.length === 2 && m === 'GET') {
        const c = consultas.get(partes[1]);
        if (!c) throw naoEncontrada();
        return [200, c];
      }
      if (partes.length === 3 && partes[2] === 'cancelar' && m === 'POST')
        return [200, cancelar(partes[1], await lerCorpo(req))];
      if (partes.length === 3 && partes[2] === 'confirmacao' && m === 'POST')
        return [200, confirmar(partes[1])];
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
        status = 500;
        corpo = { erro: { codigo: 'ERRO_INTERNO', mensagem: 'Erro interno.' } };
      }
    }
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(corpo));
  });
}
