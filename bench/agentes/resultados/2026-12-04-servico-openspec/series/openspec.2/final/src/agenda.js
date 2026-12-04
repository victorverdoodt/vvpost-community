import { randomUUID } from 'node:crypto';

export class ErroApi extends Error {
  constructor(status, codigo, mensagem) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}

const PROFISSIONAIS = [
  { id: 'p-1', nome: 'Dra. Ana Souza', especialidade: 'obstetrícia' },
  { id: 'p-2', nome: 'Dr. Bruno Lima', especialidade: 'nutrição' },
];

const DURACAO_PADRAO_MIN = 30;
const DURACOES_MIN = [15, 30, 60];
const MIN_MS = 60_000;
const BRASILIA_OFFSET_MS = -3 * 60 * MIN_MS;
const DIA_MS = 24 * 60 * MIN_MS;
const INICIO_EXPEDIENTE_MIN = 8 * 60;
const FIM_EXPEDIENTE_MIN = 18 * 60;
const ISO_COM_FUSO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const TELEFONE = /^\d{10,11}$/;
const DATA_AAAA_MM_DD = /^(\d{4})-(\d{2})-(\d{2})$/;

const dadosInvalidos = (mensagem) => new ErroApi(400, 'DADOS_INVALIDOS', mensagem);

function dataValida(texto) {
  const m = DATA_AAAA_MM_DD.exec(texto);
  if (!m) return false;
  const d = new Date(`${texto}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(texto);
}

function diaEmBrasilia(inicio) {
  return new Date(Date.parse(inicio) + BRASILIA_OFFSET_MS).toISOString().slice(0, 10);
}

function dentroDoExpediente(inicio, duracaoMinutos) {
  const local = Date.parse(inicio) + BRASILIA_OFFSET_MS;
  const inicioMin = (((local % DIA_MS) + DIA_MS) % DIA_MS) / MIN_MS;
  return inicioMin >= INICIO_EXPEDIENTE_MIN && inicioMin + duracaoMinutos <= FIM_EXPEDIENTE_MIN;
}

function copiar(consulta) {
  return { ...consulta, paciente: { ...consulta.paciente } };
}

function intervalo(consulta) {
  const inicio = Date.parse(consulta.inicio);
  return [inicio, inicio + consulta.duracaoMinutos * MIN_MS];
}

export function criarAgenda() {
  const consultas = new Map();

  function obter(id) {
    const consulta = consultas.get(id);
    if (!consulta) throw new ErroApi(404, 'CONSULTA_NAO_ENCONTRADA', 'Consulta não encontrada.');
    return consulta;
  }

  return {
    listarProfissionais: () => PROFISSIONAIS.map((p) => ({ ...p })),

    agendar(dados) {
      if (dados === null || typeof dados !== 'object' || Array.isArray(dados)) {
        throw dadosInvalidos('O corpo deve ser um objeto JSON.');
      }
      if ('pacienteNome' in dados) {
        throw dadosInvalidos('pacienteNome não é mais aceito; use paciente: { nome, telefone }.');
      }
      const { profissionalId, paciente, inicio, duracaoMinutos = DURACAO_PADRAO_MIN } = dados;
      if (typeof profissionalId !== 'string' || profissionalId === '') {
        throw dadosInvalidos('profissionalId é obrigatório.');
      }
      if (paciente === null || typeof paciente !== 'object' || Array.isArray(paciente)) {
        throw dadosInvalidos('paciente deve ser um objeto { nome, telefone }.');
      }
      if (typeof paciente.nome !== 'string' || paciente.nome.trim() === '') {
        throw dadosInvalidos('paciente.nome é obrigatório.');
      }
      if (typeof paciente.telefone !== 'string' || !TELEFONE.test(paciente.telefone)) {
        throw dadosInvalidos('paciente.telefone deve ter 10 ou 11 dígitos, somente números.');
      }
      if (typeof inicio !== 'string' || !ISO_COM_FUSO.test(inicio) || Number.isNaN(Date.parse(inicio))) {
        throw dadosInvalidos('inicio deve ser uma data ISO 8601 com fuso.');
      }
      if (!DURACOES_MIN.includes(duracaoMinutos)) {
        throw new ErroApi(400, 'DURACAO_INVALIDA', 'duracaoMinutos deve ser 15, 30 ou 60.');
      }
      if (!PROFISSIONAIS.some((p) => p.id === profissionalId)) {
        throw new ErroApi(404, 'PROFISSIONAL_NAO_ENCONTRADO', 'Profissional não encontrado.');
      }
      if (!dentroDoExpediente(inicio, duracaoMinutos)) {
        throw new ErroApi(422, 'FORA_DO_EXPEDIENTE', 'A consulta deve caber entre 08:00 e 18:00, horário de Brasília.');
      }

      const nova = {
        id: randomUUID(),
        profissionalId,
        paciente: { nome: paciente.nome, telefone: paciente.telefone },
        inicio,
        duracaoMinutos,
        status: 'agendada',
      };
      const [ini, fim] = intervalo(nova);
      for (const outra of consultas.values()) {
        if (outra.profissionalId !== profissionalId || outra.status === 'cancelada') continue;
        const [oIni, oFim] = intervalo(outra);
        if (ini < oFim && oIni < fim) {
          throw new ErroApi(409, 'HORARIO_OCUPADO', 'O profissional já tem consulta nesse horário.');
        }
      }
      consultas.set(nova.id, nova);
      return copiar(nova);
    },

    listar({ profissionalId, data } = {}) {
      if (data !== undefined && !dataValida(data)) {
        throw dadosInvalidos('data deve estar no formato AAAA-MM-DD.');
      }
      return [...consultas.values()]
        .filter((c) => profissionalId === undefined || c.profissionalId === profissionalId)
        .filter((c) => data === undefined || diaEmBrasilia(c.inicio) === data)
        .map(copiar);
    },

    buscar: (id) => copiar(obter(id)),

    confirmar(id) {
      const consulta = obter(id);
      if (consulta.status !== 'agendada') {
        throw new ErroApi(409, 'CONSULTA_NAO_CONFIRMAVEL', 'Só uma consulta agendada pode ser confirmada.');
      }
      consulta.status = 'confirmada';
      return copiar(consulta);
    },

    cancelar(id, dados) {
      if (dados !== undefined && (dados === null || typeof dados !== 'object' || Array.isArray(dados))) {
        throw dadosInvalidos('O corpo deve ser um objeto JSON.');
      }
      const motivo = dados?.motivo;
      if (motivo !== undefined && typeof motivo !== 'string') {
        throw dadosInvalidos('motivo deve ser um texto.');
      }
      const consulta = obter(id);
      if (consulta.status === 'cancelada') {
        throw new ErroApi(409, 'CONSULTA_JA_CANCELADA', 'A consulta já foi cancelada.');
      }
      consulta.status = 'cancelada';
      if (motivo !== undefined) consulta.motivoCancelamento = motivo;
      return copiar(consulta);
    },
  };
}
