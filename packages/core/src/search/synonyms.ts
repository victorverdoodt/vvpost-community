// Sem node:*: o mesmo dicionário no app, no CLI e no MCP.

/**
 * Sinônimos e traduções do vocabulário de backend e de API, português e inglês, num dicionário fixo: a pergunta em
 * português acha o texto em inglês ("fila" acha "queue") e a palavra do dia a dia acha a técnica ("comentário" acha
 * "note"). Sem modelo nem embedding: cada grupo é uma lista escrita à mão, e a busca troca o termo pelo grupo inteiro,
 * com um peso menor para o sinônimo que para a palavra da pergunta.
 */
export const SYNONYM_GROUPS: readonly string[] = [
  'pedido order encomenda', // i18n-ignore
  'cliente customer client', // i18n-ignore
  'usuario user utilizador', // i18n-ignore
  'conta account', // i18n-ignore
  'senha password passwd', // i18n-ignore
  'segredo secret', // i18n-ignore
  'cofre vault', // i18n-ignore
  'chave key', // i18n-ignore
  'token credencial credential', // i18n-ignore
  'login entrar signin autenticacao authentication auth', // i18n-ignore
  'autorizacao authorization permissao permission acesso access', // i18n-ignore
  'papel role perfil', // i18n-ignore
  'politica policy', // i18n-ignore
  'regra rule', // i18n-ignore
  'fila queue topico topic', // i18n-ignore
  'mensagem message', // i18n-ignore
  'evento event', // i18n-ignore
  'consumidor consumer listener', // i18n-ignore
  'tarefa task job trabalho worker', // i18n-ignore
  'agendado scheduled cron agendamento schedule', // i18n-ignore
  'tabela table', // i18n-ignore
  'coluna column campo field', // i18n-ignore
  'banco database db', // i18n-ignore
  'migracao migration', // i18n-ignore
  'indice index', // i18n-ignore
  'consulta query', // i18n-ignore
  'variavel variable env', // i18n-ignore
  'configuracao configuration config setting ajuste', // i18n-ignore
  'ambiente environment', // i18n-ignore
  'servidor server', // i18n-ignore
  'servico service', // i18n-ignore
  'implantacao deploy deployment publicacao release', // i18n-ignore
  'conteiner container', // i18n-ignore
  'imagem image', // i18n-ignore
  'versao version', // i18n-ignore
  'seguranca security', // i18n-ignore
  'certificado certificate', // i18n-ignore
  'criptografia encryption', // i18n-ignore
  'erro error falha failure', // i18n-ignore
  'excecao exception', // i18n-ignore
  'limite limit cota quota', // i18n-ignore
  'tempo time prazo deadline timeout', // i18n-ignore
  'expirar expire expiracao expiration vencer', // i18n-ignore
  'tentativa retry', // i18n-ignore
  'cache', // i18n-ignore
  'log registro', // i18n-ignore
  'monitoramento monitoring observabilidade observability', // i18n-ignore
  'metrica metric', // i18n-ignore
  'alerta alert', // i18n-ignore
  'arquivo file', // i18n-ignore
  'pasta folder diretorio directory', // i18n-ignore
  'anexo attachment', // i18n-ignore
  'upload envio', // i18n-ignore
  'download baixar', // i18n-ignore
  'documento document', // i18n-ignore
  'pagina page', // i18n-ignore
  'relatorio report', // i18n-ignore
  'pagamento payment cobranca charge', // i18n-ignore
  'fatura invoice', // i18n-ignore
  'preco price valor', // i18n-ignore
  'produto product', // i18n-ignore
  'estoque stock inventory', // i18n-ignore
  'entrega delivery', // i18n-ignore
  'frete shipping', // i18n-ignore
  'endereco address', // i18n-ignore
  'telefone phone', // i18n-ignore
  'email e-mail correio', // i18n-ignore
  'notificacao notification aviso', // i18n-ignore
  'comentario comment nota note', // i18n-ignore
  'cancelar cancel cancelamento cancellation', // i18n-ignore
  'criar create cadastrar novo new', // i18n-ignore
  'apagar delete excluir remover remove', // i18n-ignore
  'atualizar update alterar editar edit', // i18n-ignore
  'listar list', // i18n-ignore
  'buscar search procurar find pesquisar', // i18n-ignore
  'ler read obter get', // i18n-ignore
  'enviar send', // i18n-ignore
  'receber receive', // i18n-ignore
  'import importar', // i18n-ignore
  'exportar export', // i18n-ignore
  'rota route endpoint', // i18n-ignore
  'requisicao request chamada call', // i18n-ignore
  'resposta response retorno', // i18n-ignore
  'cabecalho header', // i18n-ignore
  'corpo body payload', // i18n-ignore
  'parametro parameter param', // i18n-ignore
  'webhook gancho', // i18n-ignore
  'integracao integration', // i18n-ignore
  'conector connector', // i18n-ignore
  'fluxo flow', // i18n-ignore
  'cenario scenario', // i18n-ignore
  'teste test', // i18n-ignore
  'componente component', // i18n-ignore
  'arquitetura architecture', // i18n-ignore
  'diagrama diagram', // i18n-ignore
  'decisao decision adr', // i18n-ignore
  'requisito requirement', // i18n-ignore
  'dependencia dependency pacote package', // i18n-ignore
  'biblioteca library', // i18n-ignore
  'paciente patient', // i18n-ignore
  'consulta appointment atendimento', // i18n-ignore
  'medico doctor', // i18n-ignore
  'equipe team', // i18n-ignore
  'empresa company organizacao organization', // i18n-ignore
  'contrato contract', // i18n-ignore
  'assinatura signature subscription', // i18n-ignore
  'plano plan', // i18n-ignore
  'grupo group', // i18n-ignore
  'status estado state situacao', // i18n-ignore
  'data date', // i18n-ignore
  'hora hour', // i18n-ignore
  'dia day', // i18n-ignore
  'semana week', // i18n-ignore
  'mes month', // i18n-ignore
  'ano year', // i18n-ignore
  'inicio start comeco', // i18n-ignore
  'fim end', // i18n-ignore
  'processo process', // i18n-ignore
  'lote batch', // i18n-ignore
  'sincronizar sync sincronizacao', // i18n-ignore
  'backup copia', // i18n-ignore
  'restaurar restore' // i18n-ignore
]

let index: Map<string, readonly string[]> | null = null

/** Termo (já dobrado e reduzido) → os termos do grupo dele, sem ele. */
export function synonymIndex(normalize: (word: string) => string[]): Map<string, readonly string[]> {
  if (index) return index
  const out = new Map<string, Set<string>>()
  for (const line of SYNONYM_GROUPS) {
    const terms = [...new Set(line.split(' ').flatMap(normalize))]
    for (const t of terms) {
      const set = out.get(t) ?? new Set<string>()
      for (const o of terms) if (o !== t) set.add(o)
      out.set(t, set)
    }
  }
  index = new Map([...out].map(([k, v]) => [k, [...v]]))
  return index
}
