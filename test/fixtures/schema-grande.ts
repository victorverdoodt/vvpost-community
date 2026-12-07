import type { DatabaseSchema, SchemaColumn, SchemaForeignKey, SchemaTable } from '../../packages/core/src/database/schema'

/**
 * Um schema sintético do tamanho de um backend real: 9 domínios com 6 a 10 tabelas cada, as duas
 * tabelas que todo mundo cita (empresas e usuarios), tabelas soltas sem chave (migrations,
 * configurações) e uma visão. Determinístico: a mesma chamada dá o mesmo schema.
 */
const DOMINIOS: Record<string, [string, string[]][]> = {
  catalogo: [
    ['produtos', ['categorias', 'marcas', 'empresas']],
    ['categorias', ['empresas']],
    ['marcas', ['empresas']],
    ['produto_imagens', ['produtos']],
    ['produto_variacoes', ['produtos']],
    ['produto_atributos', ['produtos', 'atributos']],
    ['atributos', ['empresas']],
    ['precos', ['produto_variacoes', 'tabelas_preco']],
    ['tabelas_preco', ['empresas']]
  ],
  pedidos: [
    ['pedidos', ['clientes', 'usuarios', 'empresas', 'cupons']],
    ['pedido_itens', ['pedidos', 'produto_variacoes']],
    ['pedido_status', ['pedidos', 'usuarios']],
    ['carrinhos', ['clientes']],
    ['carrinho_itens', ['carrinhos', 'produto_variacoes']],
    ['cupons', ['empresas']],
    ['devolucoes', ['pedidos', 'usuarios']],
    ['devolucao_itens', ['devolucoes', 'pedido_itens']]
  ],
  clientes: [
    ['clientes', ['empresas']],
    ['cliente_enderecos', ['clientes']],
    ['cliente_contatos', ['clientes']],
    ['cliente_documentos', ['clientes']],
    ['cliente_consentimentos', ['clientes']],
    ['segmentos', ['empresas']],
    ['cliente_segmentos', ['clientes', 'segmentos']]
  ],
  financeiro: [
    ['faturas', ['pedidos', 'empresas']],
    ['fatura_itens', ['faturas']],
    ['pagamentos', ['faturas', 'meios_pagamento']],
    ['meios_pagamento', ['empresas']],
    ['estornos', ['pagamentos', 'usuarios']],
    ['conciliacoes', ['pagamentos', 'contas_bancarias']],
    ['contas_bancarias', ['empresas']],
    ['notas_fiscais', ['faturas']],
    ['repasses', ['contas_bancarias', 'usuarios']]
  ],
  estoque: [
    ['depositos', ['empresas']],
    ['estoques', ['depositos', 'produto_variacoes']],
    ['movimentacoes', ['estoques', 'usuarios']],
    ['inventarios', ['depositos', 'usuarios']],
    ['inventario_itens', ['inventarios', 'estoques']],
    ['reservas', ['estoques', 'pedido_itens']],
    ['fornecedores', ['empresas']],
    ['compras', ['fornecedores', 'depositos', 'usuarios']],
    ['compra_itens', ['compras', 'produto_variacoes']]
  ],
  logistica: [
    ['entregas', ['pedidos', 'transportadoras', 'cliente_enderecos']],
    ['entrega_eventos', ['entregas']],
    ['transportadoras', ['empresas']],
    ['fretes', ['transportadoras']],
    ['faixas_cep', ['fretes']],
    ['rotas', ['transportadoras', 'usuarios']],
    ['rota_paradas', ['rotas', 'entregas']]
  ],
  acesso: [
    ['usuarios', ['empresas']],
    ['papeis', ['empresas']],
    ['permissoes', []],
    ['usuario_papeis', ['usuarios', 'papeis']],
    ['papel_permissoes', ['papeis', 'permissoes']],
    ['sessoes', ['usuarios']],
    ['tokens_api', ['usuarios']],
    ['convites', ['usuarios', 'papeis']],
    ['empresas', []]
  ],
  suporte: [
    ['chamados', ['clientes', 'usuarios', 'pedidos']],
    ['chamado_mensagens', ['chamados', 'usuarios']],
    ['chamado_anexos', ['chamado_mensagens']],
    ['filas_atendimento', ['empresas']],
    ['slas', ['filas_atendimento']],
    ['avaliacoes', ['chamados']]
  ],
  marketing: [
    ['campanhas', ['empresas', 'usuarios']],
    ['campanha_envios', ['campanhas', 'clientes']],
    ['campanha_cliques', ['campanha_envios']],
    ['banners', ['campanhas']],
    ['listas_email', ['empresas']],
    ['lista_assinantes', ['listas_email', 'clientes']]
  ],
  sistema: [
    ['__ef_migrations_history', []],
    ['configuracoes', []],
    ['feriados', []],
    ['jobs_agendados', []],
    ['auditoria', ['usuarios', 'empresas']],
    ['webhooks', ['empresas']],
    ['webhook_entregas', ['webhooks']]
  ]
}

const EXTRA = ['nome', 'descricao', 'status', 'valor', 'quantidade', 'observacao', 'codigo', 'ativo', 'dados_json', 'ordem', 'origem', 'tipo']

function col(name: string, type: string, nullable = false): SchemaColumn {
  return { name, type, nullable }
}

export function schemaGrande(): DatabaseSchema {
  const tables: SchemaTable[] = []
  let seed = 7
  const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648)
  for (const list of Object.values(DOMINIOS)) {
    for (const [name, refs] of list) {
      const columns: SchemaColumn[] = [col('id', 'bigint')]
      const foreignKeys: SchemaForeignKey[] = []
      for (const ref of refs) {
        const c = `${ref.replace(/s$/, '').replace(/oe$/, 'ao').replace(/ns$/, 'm')}_id`
        columns.push(col(c, 'bigint', ref === 'cupons'))
        foreignKeys.push({ name: `fk_${name}_${ref}`, columns: [c], references: { schema: 'public', table: ref, columns: ['id'] } })
      }
      const extras = 3 + (next() % 9)
      for (let i = 0; i < extras; i++) columns.push(col(EXTRA[(i + name.length) % EXTRA.length]! + (i >= EXTRA.length ? `_${i}` : ''), i % 3 === 0 ? 'character varying(120)' : i % 3 === 1 ? 'integer' : 'text', i % 2 === 0))
      columns.push(col('criado_em', 'timestamp with time zone'), col('atualizado_em', 'timestamp with time zone', true))
      tables.push({ schema: 'public', name, kind: 'table', primaryKey: ['id'], columns, ...(foreignKeys.length ? { foreignKeys } : {}) })
    }
  }
  tables.push({ schema: 'public', name: 'vw_vendas_dia', kind: 'view', columns: [col('dia', 'date'), col('total', 'numeric(14,2)')] })
  tables.sort((a, b) => a.name.localeCompare(b.name))
  return { connectorId: 'db.loja', engine: 'postgres', environmentId: 'dev', readAt: '2026-12-07T10:00:00.000Z', tables }
}
