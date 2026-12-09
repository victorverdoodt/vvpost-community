import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { validateBackendContract, type BackendContract, type BackendObject } from '@vvpost/schemas'
import type { ContractImportResult } from '@shared/ipc'
import { asyncApiContract, ASYNCAPI_TAG } from './importers/asyncapi-contract'
import { t } from './i18n'

/**
 * A AsyncAPI no contrato do backend (`vvpost backend import`, o `backend_contract { action: "import" }` do MCP e o
 * Importar AsyncAPI da aba Backend): os objetos `declared` que a spec descreve entram no contrato sem passar por cima
 * do que já está lá.
 *
 * - objeto novo: entra no arquivo de destino (o contrato.obk, ou `file`);
 * - objeto que um import anterior gravou (`tags=asyncapi`, declared): atualizado com a spec de agora;
 * - objeto escrito à mão ou extraído: fica como está (`kept`);
 * - o que o código do repositório já mostra (um extrator leu): fica de fora (`in-code`), porque o código vence.
 */

export type ContractImportChange = ContractImportResult['changes'][number]

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

export async function importAsyncApiToContract(
  dir: string,
  input: { file: string; data: unknown },
  options: { check?: boolean; target?: string } = {}
): Promise<ContractImportResult> {
  const [{ contractFiles, workspaceFacts }, { parseContractText, contractText, isObk, CONTRACT_OBK }, { loadWorkspace }] = await Promise.all([
    import('@vvpost/core/docs/facts/docs'),
    import('@vvpost/core/docs/facts/contract-format'),
    import('@vvpost/core/connectors/workspace')
  ])
  const target = options.target ?? CONTRACT_OBK
  if (!isObk(target) || target.includes('..') || target.startsWith('/') || !(target === CONTRACT_OBK || /^backend\/[^/]+\.obk$/.test(target)))
    throw new Error(t('o destino é o contrato.obk ou backend/<nome>.obk'))
  const spec = asyncApiContract(input.data, input.file)

  const files: { file: string; contract: BackendContract }[] = []
  for (const f of await contractFiles(dir)) {
    let data: unknown
    try {
      data = parseContractText(f.rel, f.text)
    } catch (err) {
      throw new Error(`${f.rel}: ${(err as Error).message}`)
    }
    const r = validateBackendContract(data)
    if (!r.ok) throw new Error(`${f.rel}: ${r.issues.map((i) => `${i.path || '/'} ${i.message}`).join('; ')}`)
    files.push({ file: f.rel, contract: r.value })
  }
  let dest = files.find((f) => f.file === target)
  if (!dest) files.push((dest = { file: target, contract: { objects: {} } }))
  const where = new Map<string, { file: (typeof files)[number]; object: BackendObject }>()
  for (const f of files) for (const [kind, list] of Object.entries(f.contract.objects ?? {})) for (const [name, object] of Object.entries(list)) if (!where.has(`${kind}:${name}`)) where.set(`${kind}:${name}`, { file: f, object })

  // O que o código mostra (sem o contrato): a spec não passa por cima do que um extrator leu.
  const kinds = [...new Set(spec.objects.map((o) => o.kind))]
  const code = await workspaceFacts(await loadWorkspace(dir), { contract: false, kinds })
  const inCode = new Set(code.facts.map((f) => `${f.kind}:${f.name}`))

  const changes: ContractImportChange[] = []
  const touched = new Set<string>()
  for (const o of spec.objects) {
    const key = `${o.kind}:${o.name}`
    const found = where.get(key)
    if (found) {
      const mine = found.object.origin !== 'extracted' && found.object.tags?.includes(ASYNCAPI_TAG)
      if (!mine) {
        changes.push({ change: 'kept', kind: o.kind, name: o.name, file: found.file.file })
        continue
      }
      // O que a pessoa acrescentou ao objeto importado (dono, ligações, status) fica.
      const next: BackendObject = { ...found.object, ...o.object, tags: [...new Set([...(found.object.tags ?? []), ASYNCAPI_TAG])] }
      if (!o.object.summary) delete next.summary
      if (!o.object.description) delete next.description
      if (same(next, found.object)) continue
      found.file.contract.objects![o.kind]![o.name] = next
      touched.add(found.file.file)
      changes.push({ change: 'updated', kind: o.kind, name: o.name, file: found.file.file })
      continue
    }
    if (inCode.has(key)) {
      changes.push({ change: 'in-code', kind: o.kind, name: o.name })
      continue
    }
    const objects = (dest.contract.objects ??= {})
    ;(objects[o.kind] ??= {})[o.name] = o.object
    touched.add(dest.file)
    changes.push({ change: 'added', kind: o.kind, name: o.name, file: dest.file })
  }
  if (!options.check)
    for (const f of files) {
      if (!touched.has(f.file)) continue
      const path = join(dir, f.file)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, contractText(f.file, f.contract))
    }
  return { title: spec.title, changes, warnings: spec.warnings, written: !options.check && touched.size > 0 }
}
