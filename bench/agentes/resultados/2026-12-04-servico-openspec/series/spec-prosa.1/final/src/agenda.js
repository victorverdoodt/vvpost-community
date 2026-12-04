import { randomUUID } from 'node:crypto';

export class ErroApi extends Error {
  constructor(status, codigo, mensagem) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}

const invalido = (mensagem) => new ErroApi(400, 'DADOS_INVALIDOS', mensagem);

const PROFISSIONAIS = [
  { id: 'p-1', nome: 'Dra. Ana Souza', especialidade: 'obstetrícia' },
  { id: 'p-2', nome: 'Dr. Bruno Lima', especialidade: 'nutrição' },
];

const DURACAO_PADRAO_MIN = 30;
const DURACOES_ACEITAS_MIN = [15, 30, 60];
const MS_MINUTO = 60_000;
const BRASILIA_MS = -3 * 60 * MS_MINUTO;
const MS_DIA = 24 * 60 * MS_MINUTO;
const ABERTURA_MS = 8 * 60 * MS_MINUTO;
const FECHAMENTO_MS = 18 * 60 * MS_MINUTO;

const ISO_COM_FUSO =
  /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d+)?)?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/;

function diaExiste(ano, mes, dia) {
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  return d.getUTCFullYear() === ano && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia;
}

function lerInicio(valor) {
  const m = typeof valor === 'string' && ISO_COM_FUSO.exec(valor);
  if (!m || !diaExiste(+m[1], +m[2], +m[3])) {
    throw invalido('inicio deve ser uma data e hora ISO 8601 com fuso, como 2026-12-10T10:00:00-03:00');
  }
  const ms = Date.parse(valor);
  if (Number.isNaN(ms)) throw invalido('inicio inválido');
  return ms;
}

function lerPaciente(valor) {
  if (valor === null || typeof valor !== 'object' || Array.isArray(valor)) {
    throw invalido('paciente é obrigatório e deve ser um objeto com nome e telefone');
  }
  const { nome, telefone } = valor;
  if (typeof nome !== 'string' || nome.trim() === '') {
    throw invalido('paciente.nome é obrigatório');
  }
  if (typeof telefone !== 'string' || !/^\d{10,11}$/.test(telefone)) {
    throw invalido('paciente.telefone deve ter 10 ou 11 dígitos, só números');
  }
  return { nome: nome.trim(), telefone };
}

function lerData(valor) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
  if (!m || !diaExiste(+m[1], +m[2], +m[3])) throw invalido('data deve ser um dia válido no formato AAAA-MM-DD');
}

const diaEmBrasilia = (ms) => new Date(ms + BRASILIA_MS).toISOString().slice(0, 10);

export function criarAgenda() {
  const consultas = new Map();
  // Instantes de início e fim, em ms, guardados à parte para não vazarem na resposta.
  const intervalos = new Map();

  const buscar = (id) => {
    const consulta = consultas.get(id);
    if (!consulta) throw new ErroApi(404, 'CONSULTA_NAO_ENCONTRADA', 'Consulta não encontrada');
    return consulta;
  };

  return {
    listarProfissionais: () => PROFISSIONAIS.map((p) => ({ ...p })),

    agendar(corpo) {
      if (corpo === null || typeof corpo !== 'object' || Array.isArray(corpo)) {
        throw invalido('O corpo deve ser um objeto JSON');
      }
      const { profissionalId, paciente, pacienteNome, inicio, duracaoMinutos = DURACAO_PADRAO_MIN } = corpo;
      if (typeof profissionalId !== 'string' || profissionalId === '') {
        throw invalido('profissionalId é obrigatório');
      }
      if (pacienteNome !== undefined) {
        throw invalido('pacienteNome não é mais aceito; use paciente: { nome, telefone }');
      }
      const pacienteValido = lerPaciente(paciente);
      const inicioMs = lerInicio(inicio);
      if (!DURACOES_ACEITAS_MIN.includes(duracaoMinutos)) {
        throw new ErroApi(400, 'DURACAO_INVALIDA', `duracaoMinutos deve ser ${DURACOES_ACEITAS_MIN.join(', ')}`);
      }
      if (!PROFISSIONAIS.some((p) => p.id === profissionalId)) {
        throw new ErroApi(404, 'PROFISSIONAL_NAO_ENCONTRADO', 'Profissional não encontrado');
      }

      const fimMs = inicioMs + duracaoMinutos * MS_MINUTO;
      const desdeMeiaNoiteMs = (((inicioMs + BRASILIA_MS) % MS_DIA) + MS_DIA) % MS_DIA;
      if (desdeMeiaNoiteMs < ABERTURA_MS || desdeMeiaNoiteMs + duracaoMinutos * MS_MINUTO > FECHAMENTO_MS) {
        throw new ErroApi(422, 'FORA_DO_EXPEDIENTE', 'A consulta deve caber entre 08:00 e 18:00, horário de Brasília');
      }
      for (const [id, c] of consultas) {
        if (c.profissionalId !== profissionalId || c.status === 'cancelada') continue;
        const o = intervalos.get(id);
        if (inicioMs < o.fimMs && o.inicioMs < fimMs) {
          throw new ErroApi(409, 'HORARIO_OCUPADO', 'O profissional já tem consulta nesse horário');
        }
      }

      const consulta = {
        id: randomUUID(),
        profissionalId,
        paciente: pacienteValido,
        inicio,
        duracaoMinutos,
        status: 'agendada',
      };
      consultas.set(consulta.id, consulta);
      intervalos.set(consulta.id, { inicioMs, fimMs });
      return { ...consulta };
    },

    listar({ profissionalId, data } = {}) {
      if (data !== undefined) lerData(data);
      return [...consultas.values()]
        .filter((c) => profissionalId === undefined || c.profissionalId === profissionalId)
        .filter((c) => data === undefined || diaEmBrasilia(intervalos.get(c.id).inicioMs) === data)
        .sort((a, b) => intervalos.get(a.id).inicioMs - intervalos.get(b.id).inicioMs)
        .map((c) => ({ ...c }));
    },

    obter: (id) => ({ ...buscar(id) }),

    confirmar(id) {
      const consulta = buscar(id);
      if (consulta.status !== 'agendada') {
        throw new ErroApi(409, 'CONSULTA_NAO_CONFIRMAVEL', 'Só uma consulta agendada pode ser confirmada');
      }
      consulta.status = 'confirmada';
      return { ...consulta };
    },

    cancelar(id, corpo) {
      if (corpo !== undefined && (corpo === null || typeof corpo !== 'object' || Array.isArray(corpo))) {
        throw invalido('O corpo deve ser um objeto JSON');
      }
      const motivo = corpo?.motivo;
      if (motivo !== undefined && motivo !== null && typeof motivo !== 'string') {
        throw invalido('motivo deve ser um texto');
      }
      const consulta = buscar(id);
      if (consulta.status === 'cancelada') {
        throw new ErroApi(409, 'CONSULTA_JA_CANCELADA', 'A consulta já está cancelada');
      }
      consulta.status = 'cancelada';
      consulta.motivoCancelamento = motivo ?? null;
      return { ...consulta };
    },
  };
}
