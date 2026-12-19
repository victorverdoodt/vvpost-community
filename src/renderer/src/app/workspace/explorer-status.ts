import { projectSkillFile } from '@shared/project-skill'
import type { CodeChanges } from '@shared/ipc'

/** Os grupos do Explorador (o mesmo ExplorerSection de explorer-menus, sem o React, para o teste do main). */
export type ExplorerSection = 'databases' | 'connectors' | 'flows' | 'environments' | 'docs' | 'skills' | 'artifacts' | 'diagrams' | 'brand' | 'code'

/**
 * O grupo do Explorador de um arquivo do projeto (caminho relativo à pasta dele): o que os contadores de mudança não
 * commitada somam em cada cabeçalho. `contract`: os arquivos dos conectores (fluxos-base e as requisições deles), que
 * ficam em Contrato mesmo dentro de flows/. Um arquivo que nenhum grupo mostra (vvpost.project.json, um .ts) fica em Código.
 */
export function groupOfFile(path: string, contract: ReadonlySet<string>): ExplorerSection {
  const p = path.replace(/\\/g, '/')
  if (projectSkillFile.test(p)) return 'skills'
  if (p.startsWith('docs/artifacts/') && p.endsWith('.html')) return 'artifacts'
  if (contract.has(p)) return 'connectors'
  if (/\.md$/i.test(p)) return 'docs'
  if (/\.mmd$/i.test(p)) return 'diagrams'
  if (/(^|\/)brand\/[^/]+\.tokens\.(json|obk)$/i.test(p)) return 'brand'
  if (p.startsWith('environments/')) return 'environments'
  if (p.startsWith('databases/')) return 'databases'
  if (p.startsWith('connectors/')) return 'connectors'
  if (p.startsWith('flows/')) return 'flows'
  return 'code'
}

/**
 * Quantos arquivos com mudança não commitada cada grupo tem. Os da pasta do projeto vão pelo tipo; os da pasta do código
 * (um Git próprio dentro do projeto) contam em Código. Quando as duas pastas são a mesma, o arquivo conta uma vez só.
 */
export function changesByGroup(changes: CodeChanges, contract: ReadonlySet<string>): Partial<Record<ExplorerSection, number>> {
  const out: Partial<Record<ExplorerSection, number>> = {}
  const add = (g: ExplorerSection) => (out[g] = (out[g] ?? 0) + 1)
  const same = changes.code === changes.project || (changes.code.length === changes.project.length && changes.code.every((f, i) => f === changes.project[i]))
  for (const f of changes.project) add(groupOfFile(f, contract))
  if (!same) {
    const project = new Set(changes.project)
    for (const f of changes.code) if (!project.has(f)) add('code')
  }
  return out
}
