import http from 'node:http';
import { randomUUID } from 'node:crypto';

const PROFISSIONAIS = [
  { id: 'p-1', nome: 'Dra. Ana Souza', especialidade: 'obstetrícia' },
  { id: 'p-2', nome: 'Dr. Bruno Lima', especialidade: 'nutrição' },
];

const DURACAO_PADRAO = 30;
const DURACOES_VALIDAS = [15, 30, 60];
const HORA_MS = 60 * 60 * 1000;
const ABERTURA_MS = 8 * HORA_MS;
const FECHAMENTO_MS = 18 * HORA_MS;
const OFFSET_BRASILIA_MS = -3 * 60 * 60 * 1000;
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
  return new Date(ms + OFFSET_BRASILIA_MS).toISOString().slice(0, 10);
}

function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    const partes = [];
    req.on('data', (p) => partes.push(p));
    req.on('error', reject);
    req.on('end', () => {
      const texto = Buffer.concat(partes).toString('utf8');
      if (texto.trim() === '') return resolve(undefined);
      try {
        resolve(JSON.parse(texto));
      } catch {
        reject(dadosInvalidos('Corpo da requisição não é um JSON válido.'));
      }
    });
  });
}

const ehObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function criarServidor() {
  const consultas = [];

  function criarConsulta(corpo) {
    if (!ehObjeto(corpo)) throw dadosInvalidos('O corpo deve ser um objeto JSON.');
    const { profissionalId, paciente, inicio, duracaoMinutos = DURACAO_PADRAO } = corpo;

    if (typeof profissionalId !== 'string' || profissionalId === '') {
      throw dadosInvalidos('profissionalId é obrigatório.');
    }
    if ('pacienteNome' in corpo) {
      throw dadosInvalidos('pacienteNome não é mais aceito; use paciente: { nome, telefone }.');
    }
    if (!ehObjeto(paciente)) throw dadosInvalidos('paciente é obrigatório.');
    if (typeof paciente.nome !== 'string' || paciente.nome.trim() === '') {
      throw dadosInvalidos('paciente.nome é obrigatório.');
    }
    if (typeof paciente.telefone !== 'string' || !TELEFONE.test(paciente.telefone)) {
      throw dadosInvalidos('paciente.telefone deve ter 10 ou 11 dígitos, somente números.');
    }
    if (typeof inicio !== 'string' || !ISO_COM_FUSO.test(inicio) || Number.isNaN(Date.parse(inicio))) {
      throw dadosInvalidos('inicio deve ser uma data ISO 8601 com fuso.');
    }
    if (!DURACOES_VALIDAS.includes(duracaoMinutos)) {
      throw new ErroApi(400, 'DURACAO_INVALIDA', 'duracaoMinutos deve ser 15, 30 ou 60.');
    }
    if (!PROFISSIONAIS.some((p) => p.id === profissionalId)) {
      throw new ErroApi(404, 'PROFISSIONAL_NAO_ENCONTRADO', 'Profissional não encontrado.');
    }

    const ini = Date.parse(inicio);
    const fim = ini + duracaoMinutos * 60000;
    const meiaNoite = Date.parse(`${diaEmBrasilia(ini)}T00:00:00-03:00`);
    if (ini < meiaNoite + ABERTURA_MS || fim > meiaNoite + FECHAMENTO_MS) {
      throw new ErroApi(422, 'FORA_DO_EXPEDIENTE', 'A consulta deve caber entre 08:00 e 18:00 (Brasília).');
    }
    const conflito = consultas.some(
      (c) =>
        c.profissionalId === profissionalId &&
        c.status !== 'cancelada' &&
        ini < Date.parse(c.inicio) + c.duracaoMinutos * 60000 &&
        Date.parse(c.inicio) < fim,
    );
    if (conflito) throw new ErroApi(409, 'HORARIO_OCUPADO', 'Horário ocupado para este profissional.');

    const { nome, telefone } = paciente;
    const consulta = {
      id: randomUUID(),
      profissionalId,
      paciente: { nome, telefone },
      inicio,
      duracaoMinutos,
      status: 'agendada',
    };
    consultas.push(consulta);
    return consulta;
  }

  function listarConsultas(url) {
    const profissionalId = url.searchParams.get('profissionalId');
    const data = url.searchParams.get('data');
    if (data !== null && (!DATA.test(data) || Number.isNaN(Date.parse(data)))) {
      throw dadosInvalidos('data deve estar no formato AAAA-MM-DD.');
    }
    return {
      consultas: consultas.filter(
        (c) =>
          (profissionalId === null || c.profissionalId === profissionalId) &&
          (data === null || diaEmBrasilia(Date.parse(c.inicio)) === data),
      ),
    };
  }

  function buscar(id) {
    const consulta = consultas.find((c) => c.id === id);
    if (!consulta) throw new ErroApi(404, 'CONSULTA_NAO_ENCONTRADA', 'Consulta não encontrada.');
    return consulta;
  }

  function cancelar(id, corpo) {
    const consulta = buscar(id);
    if (corpo !== undefined && !ehObjeto(corpo)) throw dadosInvalidos('O corpo deve ser um objeto JSON.');
    const motivo = corpo?.motivo;
    if (motivo !== undefined && typeof motivo !== 'string') throw dadosInvalidos('motivo deve ser texto.');
    if (consulta.status === 'cancelada') {
      throw new ErroApi(409, 'CONSULTA_JA_CANCELADA', 'Consulta já cancelada.');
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

  async function rotear(req, url) {
    const caminho = url.pathname.replace(/\/+$/, '') || '/';
    const metodo = req.method;
    const metodoNaoPermitido = new ErroApi(405, 'METODO_NAO_PERMITIDO', 'Método não permitido.');

    if (caminho === '/profissionais') {
      if (metodo !== 'GET') throw metodoNaoPermitido;
      return [200, { profissionais: PROFISSIONAIS }];
    }
    if (caminho === '/consultas') {
      if (metodo === 'GET') return [200, listarConsultas(url)];
      if (metodo === 'POST') return [201, criarConsulta(await lerCorpo(req))];
      throw metodoNaoPermitido;
    }
    let m = caminho.match(/^\/consultas\/([^/]+)\/cancelar$/);
    if (m) {
      if (metodo !== 'POST') throw metodoNaoPermitido;
      const id = decodeURIComponent(m[1]);
      buscar(id); // 404 antes de validar o corpo
      return [200, cancelar(id, await lerCorpo(req))];
    }
    m = caminho.match(/^\/consultas\/([^/]+)\/confirmacao$/);
    if (m) {
      if (metodo !== 'POST') throw metodoNaoPermitido;
      return [200, confirmar(decodeURIComponent(m[1]))];
    }
    m = caminho.match(/^\/consultas\/([^/]+)$/);
    if (m) {
      if (metodo !== 'GET') throw metodoNaoPermitido;
      return [200, buscar(decodeURIComponent(m[1]))];
    }
    throw new ErroApi(404, 'ROTA_INEXISTENTE', 'Rota inexistente.');
  }

  return http.createServer(async (req, res) => {
    let status;
    let corpo;
    try {
      [status, corpo] = await rotear(req, new URL(req.url, 'http://localhost'));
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
