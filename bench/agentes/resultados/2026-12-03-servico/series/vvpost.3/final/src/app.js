import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

const PROFISSIONAIS = [
  { id: 'p-1', nome: 'Dra. Ana Souza', especialidade: 'obstetrícia' },
  { id: 'p-2', nome: 'Dr. Bruno Lima', especialidade: 'nutrição' },
];

const ISO_COM_FUSO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const TELEFONE = /^\d{10,11}$/;
const DATA =/^\d{4}-\d{2}-\d{2}$/;
const DURACOES_VALIDAS = [15, 30, 60];
const BRASILIA_MS = -3 * 60 * 60 * 1000;

class ErroApi extends Error {
  constructor(status, codigo, mensagem) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}

const dadosInvalidos = (msg) => new ErroApi(400, 'DADOS_INVALIDOS', msg);

function diaEmBrasilia(inicio) {
  return new Date(Date.parse(inicio) + BRASILIA_MS).toISOString().slice(0, 10);
}

const ABERTURA_MIN = 8 * 60;
const FECHAMENTO_MIN = 18 * 60;

function dentroDoExpediente(ini, duracaoMinutos) {
  const local = new Date(ini + BRASILIA_MS);
  const abre = local.getUTCHours() * 60 + local.getUTCMinutes();
  return abre >= ABERTURA_MIN && abre + duracaoMinutos <= FECHAMENTO_MIN;
}

function validarData(s) {
  return DATA.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
}

const ehObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function criarApp() {
  const consultas = [];

  function criarConsulta(body) {
    if (!ehObjeto(body)) throw dadosInvalidos('O corpo deve ser um objeto JSON.');
    const { profissionalId, paciente, inicio, duracaoMinutos = 30 } = body;
    if (typeof profissionalId !== 'string' || !profissionalId.trim()) {
      throw dadosInvalidos('profissionalId é obrigatório.');
    }
    if ('pacienteNome' in body) {
      throw dadosInvalidos('pacienteNome não é mais aceito; use paciente: { nome, telefone }.');
    }
    if (!ehObjeto(paciente)) throw dadosInvalidos('paciente é obrigatório: { nome, telefone }.');
    if (typeof paciente.nome !== 'string' || !paciente.nome.trim()) {
      throw dadosInvalidos('paciente.nome é obrigatório.');
    }
    if (typeof paciente.telefone !== 'string' || !TELEFONE.test(paciente.telefone)) {
      throw dadosInvalidos('paciente.telefone é obrigatório, só dígitos, com 10 ou 11 dígitos.');
    }
    if (typeof inicio !== 'string' || !ISO_COM_FUSO.test(inicio) || Number.isNaN(Date.parse(inicio))) {
      throw dadosInvalidos('inicio deve ser ISO 8601 com fuso.');
    }
    if (!DURACOES_VALIDAS.includes(duracaoMinutos)) {
      throw new ErroApi(400, 'DURACAO_INVALIDA', 'duracaoMinutos deve ser 15, 30 ou 60.');
    }
    if (!PROFISSIONAIS.some((p) => p.id === profissionalId)) {
      throw new ErroApi(404, 'PROFISSIONAL_NAO_ENCONTRADO', 'Profissional não encontrado.');
    }
    const ini = Date.parse(inicio);
    const fim = ini + duracaoMinutos * 60000;
    if (!dentroDoExpediente(ini, duracaoMinutos)) {
      throw new ErroApi(422, 'FORA_DO_EXPEDIENTE', 'A consulta deve caber inteira entre 08:00 e 18:00 (horário de Brasília).');
    }
    const conflito = consultas.some(
      (c) =>
        c.profissionalId === profissionalId &&
        c.status !== 'cancelada' &&
        ini < Date.parse(c.inicio) + c.duracaoMinutos * 60000 &&
        Date.parse(c.inicio) < fim,
    );
    if (conflito) throw new ErroApi(409, 'HORARIO_OCUPADO', 'O horário sobrepõe outra consulta do profissional.');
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

  function buscar(id) {
    const c = consultas.find((x) => x.id === id);
    if (!c) throw new ErroApi(404, 'CONSULTA_NAO_ENCONTRADA', 'Consulta não encontrada.');
    return c;
  }

  function rotear(metodo, url, body) {
    const caminho = url.pathname.replace(/\/+$/, '') || '/';
    if (caminho === '/profissionais' && metodo === 'GET') {
      return [200, { profissionais: PROFISSIONAIS }];
    }
    if (caminho === '/consultas') {
      if (metodo === 'POST') return [201, criarConsulta(body)];
      if (metodo === 'GET') {
        const profissionalId = url.searchParams.get('profissionalId');
        const data = url.searchParams.get('data');
        if (data !== null && !validarData(data)) throw dadosInvalidos('data deve estar no formato AAAA-MM-DD.');
        const lista = consultas.filter(
          (c) =>
            (profissionalId === null || c.profissionalId === profissionalId) &&
            (data === null || diaEmBrasilia(c.inicio) === data),
        );
        return [200, { consultas: lista }];
      }
    }
    let m = caminho.match(/^\/consultas\/([^/]+)$/);
    if (m && metodo === 'GET') return [200, buscar(decodeURIComponent(m[1]))];
    m = caminho.match(/^\/consultas\/([^/]+)\/cancelar$/);
    if (m && metodo === 'POST') {
      const c = buscar(decodeURIComponent(m[1]));
      if (body !== undefined && !ehObjeto(body)) throw dadosInvalidos('O corpo deve ser um objeto JSON.');
      const motivo = body?.motivo;
      if (motivo !== undefined && typeof motivo !== 'string') throw dadosInvalidos('motivo deve ser texto.');
      if (c.status === 'cancelada') throw new ErroApi(409, 'CONSULTA_JA_CANCELADA', 'A consulta já está cancelada.');
      c.status = 'cancelada';
      if (motivo !== undefined) c.motivoCancelamento = motivo;
      return [200, c];
    }
    m = caminho.match(/^\/consultas\/([^/]+)\/confirmacao$/);
    if (m && metodo === 'POST') {
      const c = buscar(decodeURIComponent(m[1]));
      if (c.status !== 'agendada') {
        throw new ErroApi(409, 'CONSULTA_NAO_CONFIRMAVEL', 'Só uma consulta agendada pode ser confirmada.');
      }
      c.status = 'confirmada';
      return [200, c];
    }
    throw new ErroApi(404, 'ROTA_INEXISTENTE', 'Rota inexistente.');
  }

  return createServer((req, res) => {
    const partes = [];
    req.on('data', (p) => partes.push(p));
    req.on('end', () => {
      let status;
      let corpo;
      try {
        const url = new URL(req.url, 'http://localhost');
        const bruto = Buffer.concat(partes).toString('utf8');
        let body;
        if (bruto.trim()) {
          try {
            body = JSON.parse(bruto);
          } catch {
            throw dadosInvalidos('JSON inválido.');
          }
        }
        [status, corpo] = rotear(req.method, url, body);
      } catch (e) {
        if (e instanceof ErroApi) {
          status = e.status;
          corpo = { erro: { codigo: e.codigo, mensagem: e.message } };
        } else {
          status = 500;
          corpo = { erro: { codigo: 'ERRO_INTERNO', mensagem: 'Erro interno.' } };
        }
      }
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(corpo));
    });
  });
}
