import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

const PROFISSIONAIS = [
  { id: 'p-1', nome: 'Dra. Ana Souza', especialidade: 'obstetrícia' },
  { id: 'p-2', nome: 'Dr. Bruno Lima', especialidade: 'nutrição' },
];

const ISO_COM_FUSO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const TELEFONE = /^\d{10,11}$/;
const DURACOES = [15, 30, 60];
const DATA =/^\d{4}-\d{2}-\d{2}$/;

class ErroApi extends Error {
  constructor(status, codigo, mensagem) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}

const diaEmBrasilia = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const horaEmBrasilia = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Sao_Paulo',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const ABRE_MIN = 8 * 60;
const FECHA_MIN = 18 * 60;

// minutos desde 00:00 de Brasília do dia do instante
function minutoDoDia(ms) {
  const [h, m] = horaEmBrasilia.format(new Date(ms)).split(':').map(Number);
  return h * 60 + m;
}

function dadosInvalidos(mensagem) {
  return new ErroApi(400, 'DADOS_INVALIDOS', mensagem);
}

function dataValida(texto) {
  if (!DATA.test(texto)) return false;
  const d = new Date(`${texto}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(texto);
}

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
        reject(dadosInvalidos('Corpo não é um JSON válido.'));
      }
    });
    req.on('error', reject);
  });
}

function objeto(corpo) {
  if (corpo === null || typeof corpo !== 'object' || Array.isArray(corpo)) {
    throw dadosInvalidos('O corpo deve ser um objeto JSON.');
  }
  return corpo;
}

export function criarApp() {
  const consultas = [];

  function criarConsulta(corpo) {
    const { profissionalId, paciente, inicio, duracaoMinutos = 30, ...resto } = objeto(corpo);
    if ('pacienteNome' in resto) {
      throw dadosInvalidos('pacienteNome não é mais aceito; use paciente: { nome, telefone }.');
    }
    if (typeof profissionalId !== 'string' || profissionalId === '') {
      throw dadosInvalidos('profissionalId é obrigatório.');
    }
    if (paciente === null || typeof paciente !== 'object' || Array.isArray(paciente)) {
      throw dadosInvalidos('paciente é obrigatório: { nome, telefone }.');
    }
    if (typeof paciente.nome !== 'string' || paciente.nome.trim() === '') {
      throw dadosInvalidos('paciente.nome é obrigatório.');
    }
    if (typeof paciente.telefone !== 'string' || !TELEFONE.test(paciente.telefone)) {
      throw dadosInvalidos('paciente.telefone é obrigatório: só dígitos, 10 ou 11.');
    }
    if (typeof inicio !== 'string' || !ISO_COM_FUSO.test(inicio) || Number.isNaN(Date.parse(inicio))) {
      throw dadosInvalidos('inicio deve ser uma data ISO 8601 com fuso.');
    }
    if (!DURACOES.includes(duracaoMinutos)) {
      throw new ErroApi(400, 'DURACAO_INVALIDA', 'duracaoMinutos deve ser 15, 30 ou 60.');
    }
    if (!PROFISSIONAIS.some((p) => p.id === profissionalId)) {
      throw new ErroApi(404, 'PROFISSIONAL_NAO_ENCONTRADO', 'Profissional não encontrado.');
    }
    const ini = Date.parse(inicio);
    const fim = ini + duracaoMinutos * 60000;
    const abertura = minutoDoDia(ini);
    // início dentro do expediente e fim até as 18:00 (também barra virar o dia)
    if (abertura < ABRE_MIN || abertura + duracaoMinutos > FECHA_MIN) {
      throw new ErroApi(422, 'FORA_DO_EXPEDIENTE', 'A consulta deve caber entre 08:00 e 18:00 (horário de Brasília).');
    }
    const ocupado =consultas.some(
      (c) =>
        c.status !== 'cancelada' &&
        c.profissionalId === profissionalId &&
        ini < Date.parse(c.inicio) + c.duracaoMinutos * 60000 &&
        Date.parse(c.inicio) < fim,
    );
    if (ocupado) throw new ErroApi(409, 'HORARIO_OCUPADO', 'O profissional já tem consulta nesse horário.');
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

  function listar(url) {
    const profissionalId = url.searchParams.get('profissionalId');
    const data = url.searchParams.get('data');
    if (data !== null && !dataValida(data)) throw dadosInvalidos('data deve estar no formato AAAA-MM-DD.');
    return consultas.filter(
      (c) =>
        (profissionalId === null || c.profissionalId === profissionalId) &&
        (data === null || diaEmBrasilia.format(new Date(c.inicio)) === data),
    );
  }

  function buscar(id) {
    const c = consultas.find((x) => x.id === id);
    if (!c) throw new ErroApi(404, 'CONSULTA_NAO_ENCONTRADA', 'Consulta não encontrada.');
    return c;
  }

  function cancelar(id, corpo) {
    const c = buscar(id);
    let motivo;
    if (corpo !== undefined) {
      motivo = objeto(corpo).motivo;
      if (motivo !== undefined && typeof motivo !== 'string') throw dadosInvalidos('motivo deve ser texto.');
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

  async function rotear(req) {
    const url = new URL(req.url, 'http://localhost');
    const partes = url.pathname.split('/').filter(Boolean);
    const m = req.method;
    if (partes[0] === 'profissionais' && partes.length === 1 && m === 'GET') {
      return [200, { profissionais: PROFISSIONAIS }];
    }
    if (partes[0] === 'consultas') {
      if (partes.length === 1 && m === 'POST') return [201, criarConsulta(await lerCorpo(req))];
      if (partes.length === 1 && m === 'GET') return [200, { consultas: listar(url) }];
      if (partes.length === 2 && m === 'GET') return [200, buscar(decodeURIComponent(partes[1]))];
      if (partes.length === 3 && partes[2] === 'confirmacao' && m === 'POST') {
        return [200, confirmar(decodeURIComponent(partes[1]))];
      }
      if (partes.length === 3 && partes[2] === 'cancelar' && m === 'POST') {
        return [200, cancelar(decodeURIComponent(partes[1]), await lerCorpo(req))];
      }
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
      } else {
        status = 500;
        corpo = { erro: { codigo: 'ERRO_INTERNO', mensagem: 'Erro interno.' } };
      }
    }
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(corpo));
  });
}
