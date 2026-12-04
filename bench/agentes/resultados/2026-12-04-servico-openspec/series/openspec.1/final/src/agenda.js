import { randomUUID } from 'node:crypto';
import { ErroApi, dadosInvalidos } from './erros.js';

const PROFISSIONAIS = [
  { id: 'p-1', nome: 'Dra. Ana Souza', especialidade: 'obstetrícia' },
  { id: 'p-2', nome: 'Dr. Bruno Lima', especialidade: 'nutrição' },
];

const DURACAO_PADRAO_MINUTOS = 30;
const DURACOES_MINUTOS = [15, 30, 60];
const MIN_MS = 60_000;
const BRASILIA_MS = -3 * 60 * MIN_MS;
const DIA_MIN = 24 * 60;
const ABERTURA_MIN = 8 * 60;
const FECHAMENTO_MIN = 18 * 60;

const ISO_COM_FUSO =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-](\d{2}):(\d{2}))$/;

const TELEFONE = /^\d{10,11}$/;

const textoNaoVazio = (v) => typeof v === 'string' && v.trim() !== '';

function diasNoMes(ano, mes) {
  return new Date(Date.UTC(ano, mes, 0)).getUTCDate();
}

function dataValida(ano, mes, dia) {
  return mes >= 1 && mes <= 12 && dia >= 1 && dia <= diasNoMes(ano, mes);
}

// Devolve o instante em ms, ou null se `texto` não for ISO 8601 com fuso.
function interpretarInicio(texto) {
  if (typeof texto !== 'string') return null;
  const m = ISO_COM_FUSO.exec(texto);
  if (!m) return null;
  const [ano, mes, dia, hora, min] = m.slice(1, 6).map(Number);
  const seg = m[6] === undefined ? 0 : Number(m[6]);
  if (!dataValida(ano, mes, dia) || hora > 23 || min > 59 || seg > 59) return null;
  if (m[8] !== undefined && (Number(m[8]) > 23 || Number(m[9]) > 59)) return null;
  const ms = Date.parse(texto);
  return Number.isNaN(ms) ? null : ms;
}

function diaEmBrasilia(ms) {
  return new Date(ms + BRASILIA_MS).toISOString().slice(0, 10);
}

// Minutos desde a meia-noite de Brasília do dia de `ms`.
function minutoDoDiaEmBrasilia(ms) {
  const min = Math.floor((ms + BRASILIA_MS) / MIN_MS);
  return ((min % DIA_MIN) + DIA_MIN) % DIA_MIN;
}

export function criarAgenda() {
  const consultas = new Map();

  const buscar = (id) => {
    const consulta = consultas.get(id);
    if (!consulta) {
      throw new ErroApi(404, 'CONSULTA_NAO_ENCONTRADA', 'Consulta não encontrada.');
    }
    return consulta;
  };

  return {
    listarProfissionais() {
      return PROFISSIONAIS.map((p) => ({ ...p }));
    },

    agendar(dados) {
      if (dados === null || typeof dados !== 'object' || Array.isArray(dados)) {
        throw dadosInvalidos('O corpo deve ser um objeto JSON.');
      }
      if ('pacienteNome' in dados) {
        throw dadosInvalidos('pacienteNome não é mais aceito; use paciente: { nome, telefone }.');
      }
      if ('duracaoMin' in dados) {
        throw dadosInvalidos('duracaoMin não é mais aceito; use duracaoMinutos.');
      }
      const { profissionalId, paciente, inicio, duracaoMinutos = DURACAO_PADRAO_MINUTOS } = dados;
      if (!textoNaoVazio(profissionalId)) throw dadosInvalidos('profissionalId é obrigatório.');
      if (paciente === null || typeof paciente !== 'object' || Array.isArray(paciente)) {
        throw dadosInvalidos('paciente deve ser um objeto { nome, telefone }.');
      }
      if (!textoNaoVazio(paciente.nome)) throw dadosInvalidos('paciente.nome é obrigatório.');
      if (typeof paciente.telefone !== 'string' || !TELEFONE.test(paciente.telefone)) {
        throw dadosInvalidos('paciente.telefone deve ter 10 ou 11 dígitos, só números.');
      }
      const inicioMs = interpretarInicio(inicio);
      if (inicioMs === null) {
        throw dadosInvalidos('inicio deve ser uma data ISO 8601 com fuso.');
      }
      if (!DURACOES_MINUTOS.includes(duracaoMinutos)) {
        throw new ErroApi(
          400,
          'DURACAO_INVALIDA',
          `duracaoMinutos deve ser um destes valores: ${DURACOES_MINUTOS.join(', ')}.`,
        );
      }
      if (!PROFISSIONAIS.some((p) => p.id === profissionalId)) {
        throw new ErroApi(404, 'PROFISSIONAL_NAO_ENCONTRADO', 'Profissional não encontrado.');
      }

      const inicioMin = minutoDoDiaEmBrasilia(inicioMs);
      if (inicioMin < ABERTURA_MIN || inicioMin + duracaoMinutos > FECHAMENTO_MIN) {
        throw new ErroApi(
          422,
          'FORA_DO_EXPEDIENTE',
          'A consulta deve caber entre 08:00 e 18:00, horário de Brasília.',
        );
      }

      const fimMs = inicioMs + duracaoMinutos * MIN_MS;
      const conflito = [...consultas.values()].some(
        (c) =>
          c.status !== 'cancelada' &&
          c.profissionalId === profissionalId &&
          inicioMs < c._fimMs &&
          c._inicioMs < fimMs,
      );
      if (conflito) {
        throw new ErroApi(409, 'HORARIO_OCUPADO', 'O profissional já tem consulta nesse horário.');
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
      Object.defineProperties(consulta, {
        _inicioMs: { value: inicioMs },
        _fimMs: { value: fimMs },
      });
      return consulta;
    },

    listar({ profissionalId, data } = {}) {
      if (data !== undefined) {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data);
        if (!m || !dataValida(Number(m[1]), Number(m[2]), Number(m[3]))) {
          throw dadosInvalidos('data deve estar no formato AAAA-MM-DD.');
        }
      }
      return [...consultas.values()].filter(
        (c) =>
          (profissionalId === undefined || c.profissionalId === profissionalId) &&
          (data === undefined || diaEmBrasilia(c._inicioMs) === data),
      );
    },

    obter: buscar,

    cancelar(id, dados) {
      const consulta = buscar(id);
      if (dados === null || typeof dados !== 'object' || Array.isArray(dados)) {
        throw dadosInvalidos('O corpo deve ser um objeto JSON.');
      }
      const { motivo } = dados;
      if (motivo !== undefined && motivo !== null && typeof motivo !== 'string') {
        throw dadosInvalidos('motivo deve ser um texto.');
      }
      if (consulta.status === 'cancelada') {
        throw new ErroApi(409, 'CONSULTA_JA_CANCELADA', 'A consulta já está cancelada.');
      }
      consulta.status = 'cancelada';
      consulta.motivoCancelamento = motivo ?? null;
      return consulta;
    },

    confirmar(id) {
      const consulta = buscar(id);
      if (consulta.status !== 'agendada') {
        throw new ErroApi(
          409,
          'CONSULTA_NAO_CONFIRMAVEL',
          'Só uma consulta agendada pode ser confirmada.',
        );
      }
      consulta.status = 'confirmada';
      return consulta;
    },
  };
}
