/**
 * O texto que o VVPost escreve dentro da documentação gerada (títulos, rótulos de tabela, notas dos
 * diagramas, a moldura do site) segue o idioma do documento, não o da interface: um projeto em
 * inglês (`"language": "en"` no vvpost.docs.json, ou a tradução pedida) sai em inglês; português,
 * ou sem idioma, sai em português. A chave é o texto em português, como no resto do app.
 */

export type DocText = (pt: string, vars?: Record<string, string | number>) => string

/** Português (ou sem idioma): o texto da chave. Qualquer outro idioma: inglês. */
export function isPortugueseDoc(lang: string | undefined): boolean {
  return !lang || /^pt(?:-|$)/i.test(lang)
}

/** Locale das datas do documento. */
export function docLocale(lang: string | undefined): string {
  return isPortugueseDoc(lang) ? 'pt-BR' : 'en-US'
}

export function docText(lang?: string): DocText {
  const dict = isPortugueseDoc(lang) ? null : EN
  return (pt, vars) => {
    const text = dict?.[pt] ?? pt
    return vars ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : text
  }
}

const EN: Record<string, string> = {
  // Documento gerado (markdown.ts e build.ts)
  Projeto: 'Project',
  Conector: 'Connector',
  Endpoint: 'Endpoint',
  Request: 'Request',
  'Documentação de {name}': '{name} documentation',
  'Conector {name}': 'Connector {name}',
  'Request {name} · {method} {path}': 'Request {name} · {method} {path}',
  '{scope} do projeto': '{scope} of project',
  'gerado em {when} por {generator}': 'generated on {when} by {generator}',
  'Variáveis secretas aparecem só pelo nome: nenhum valor de segredo entra neste documento.':
    'Secret variables appear by name only: no secret value goes into this document.',
  Avisos: 'Warnings',
  Sumário: 'Contents',
  'versão {version}': 'version {version}',
  Conectores: 'Connectors',
  Endpoints: 'Endpoints',
  'Requests (cenários)': 'Requests (scenarios)',
  Fluxos: 'Flows',
  Ambientes: 'Environments',
  'Mapa do projeto': 'Project map',
  Ambiente: 'Environment',
  Id: 'Id',
  Variáveis: 'Variables',
  Segredos: 'Secrets',
  'Variáveis usadas': 'Variables used',
  Variável: 'Variable',
  Tipo: 'Type',
  'Valor por ambiente': 'Value per environment',
  'Ausente em': 'Missing in',
  'valor guardado no vault, nunca exportado': 'value kept in the vault, never exported',
  '🔒 Segredo': '🔒 Secret',
  Valor: 'Value',
  Fluxo: 'Flow',
  Arquivo: 'File',
  Nós: 'Nodes',
  Versão: 'Version',
  'Herda de': 'Inherits from',
  'nenhum (raiz)': 'none (root)',
  'Cadeia de herança': 'Inheritance chain',
  Filhos: 'Children',
  Origem: 'Source',
  'catálogo compartilhado {name} (somente leitura)': 'shared catalog {name} (read-only)',
  'Documentação escrita': 'Written documentation',
  'Herança quebrada:': 'Broken inheritance:',
  'Hierarquia e herança': 'Hierarchy and inheritance',
  local: 'local',
  'herdado de {name}': 'inherited from {name}',
  'herdada de {name}': 'inherited from {name}',
  Campo: 'Field',
  'Valor efetivo': 'Effective value',
  'URL base': 'Base URL',
  'nenhum conector da cadeia define': 'no connector in the chain sets it',
  'acumulado na cadeia': 'accumulated along the chain',
  desligada: 'turned off',
  nenhuma: 'none',
  nenhum: 'none',
  'certificado de cliente': 'client certificate',
  'O filho sobrescreve headers pelo nome e troca auth e mTLS inteiros; o basePath acumula.':
    'A child overrides headers by name and replaces auth and mTLS as a whole; the basePath accumulates.',
  Autenticação: 'Authentication',
  'definida neste conector': 'set on this connector',
  'Este conector não declara endpoints.': 'This connector declares no endpoints.',
  Método: 'Method',
  Caminho: 'Path',
  Nome: 'Name',
  Requests: 'Requests',
  'Mais {n} endpoint(s) do conector fora deste documento.': '{n} more endpoint(s) of the connector are not in this document.',
  'Exige autenticação.': 'Requires authentication.',
  'Sem credencial, a API responde 401 ou 403.': 'Without a credential, the API responds 401 or 403.',
  'Público.': 'Public.',
  'Funciona sem credencial.': 'Works without a credential.',
  Sequência: 'Sequence',
  'Parâmetros de rota': 'Path parameters',
  'Headers efetivos': 'Effective headers',
  'Nenhum header além dos da auth.': 'No headers besides the auth ones.',
  Header: 'Header',
  'A auth ({auth}) entra em cada chamada, depois dos headers.': 'The auth ({auth}) goes into every call, after the headers.',
  Parâmetro: 'Parameter',
  Corpo: 'Body',
  'Schema compartilhado {name} ({file}), o mesmo em todos os endpoints que o citam.':
    'Shared schema {name} ({file}), the same in every endpoint that cites it.',
  Obrigatório: 'Required',
  Descrição: 'Description',
  sim: 'yes',
  'JSON Schema do corpo': 'Body JSON Schema',
  'Exemplo (corpo padrão):': 'Example (default body):',
  'Validação dos corpos com o schema': 'Body validation against the schema',
  'Requests (cenários de teste)': 'Requests (test scenarios)',
  'Fluxos que usam este endpoint': 'Flows that use this endpoint',
  'nós {nodes}': 'nodes {nodes}',
  'espera HTTP {status}': 'expects HTTP {status}',
  Headers: 'Headers',
  'todos os herdados removidos': 'all inherited ones removed',
  removido: 'removed',
  Query: 'Query',
  Rota: 'Path',
  Override: 'Override',
  'Corpo:': 'Body:',
  'Corpo fora do schema ({n}):': 'Body outside the schema ({n}):',
  Asserção: 'Assertion',
  Operador: 'Operator',
  Esperado: 'Expected',
  endpoint: 'endpoint',
  'substitui {names}': 'replaces {names}',

  // Diagramas gerados (diagrams.ts)
  'herança {chain}': 'inheritance {chain}',
  'sem token em memória ou expirado': 'no token in memory, or it expired',
  'token em {where}': 'token in {where}',
  ' + Authorization com o access_token': ' + Authorization with the access_token',
  resposta: 'response',
  'resposta conferida pelas asserções': 'response checked by the assertions',
  'mais {n} cenário(s) no texto': '{n} more scenario(s) in the text',
  exige: 'requires',
  se: 'if',
  'espera {ms} ms': 'waits {ms} ms',
  '(qualquer)': '(any)',
  não: 'no',
  'Integrações de {name}': '{name} integrations',
  'Chama as APIs do catálogo': 'Calls the catalog APIs',
  Chama: 'Calls',
  herda: 'inherits',
  usa: 'uses',

  // Site estático (export/html.ts)
  Nota: 'Note',
  Dica: 'Tip',
  Importante: 'Important',
  Atenção: 'Warning',
  Cuidado: 'Caution',
  Páginas: 'Pages',
  Anterior: 'Previous',
  Próxima: 'Next',
  'A estrutura não tem páginas.': 'The structure has no pages.',
  Mudanças: 'Changes',
  'Página não encontrada': 'Page not found',
  'Voltar para o início': 'Back to the start',
  'Nesta página': 'On this page',
  'Ir para o conteúdo': 'Skip to content',
  Navegação: 'Navigation',
  'Buscar na documentação': 'Search the documentation',
  Documentação: 'Documentation',
  'Gerado pelo VVPost em {when}': 'Generated by VVPost on {when}',
  'Primeira publicação da documentação.': 'First publication of the documentation.',
  'Endpoints novos': 'New endpoints',
  'Endpoints alterados': 'Changed endpoints',
  'Endpoints removidos': 'Removed endpoints',
  'Páginas novas': 'New pages',
  'Páginas alteradas': 'Changed pages',
  'Páginas removidas': 'Removed pages',
  'Sem mudanças no conteúdo.': 'No content changes.',
  'Nenhuma exportação registrada.': 'No exports recorded.',
  'Link para esta seção': 'Link to this section',
  Diagrama: 'Diagram',
  'Código do diagrama': 'Diagram code',
  'Diagrama (código Mermaid)': 'Diagram (Mermaid code)'
}
