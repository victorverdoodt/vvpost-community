/**
 * O ambiente em vigor, a mesma regra no app, no CLI, nos fluxos e no MCP: o pedido, quando o
 * projeto tem esse ambiente; '' é "sem ambiente" escolhido de propósito; sem pedido (ou com um
 * ambiente que este projeto não tem, como o lembrado de outro projeto) vale o primeiro do projeto.
 * Começar sem ambiente fazia a requisição de um conector falhar com {{BASE_URL}} indefinida
 * embora o projeto definisse a variável.
 */
export function activeEnvironmentId(ids: readonly string[], requested: string | null | undefined): string {
  if (requested === '') return ''
  if (requested && ids.includes(requested)) return requested
  return ids[0] ?? ''
}
