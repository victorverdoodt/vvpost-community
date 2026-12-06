/**
 * O contrato do backend (vvpost.backend.json: tabelas, filas, jobs, integrações, configuração, permissões...) → Open
 * Backend: cada objeto vira uma linha `tipo nome "resumo" k=v rel->tipo:nome @arquivo:linha`, e os tipos declarados
 * viram `kind`. O que não é atributo (status, owner, tags, origin, ignore) vai como atributo, para não se perder.
 */
import type { BackendContract } from '@vvpost/schemas'
import { emptyOpenBackend, type OpenBackend } from './model'

export function fromBackend(contract: BackendContract, name = 'backend'): OpenBackend {
  const ob = emptyOpenBackend(name)
  for (const [kind, k] of Object.entries(contract.kinds ?? {}).sort(([a], [b]) => a.localeCompare(b)))
    ob.kinds.push({ name: kind, ...(k.title && { title: k.title }), ...(k.attributes && { attributes: k.attributes as Record<string, unknown> }) })
  for (const [kind, list] of Object.entries(contract.objects ?? {}).sort(([a], [b]) => a.localeCompare(b)))
    for (const [n, o] of Object.entries(list).sort(([a], [b]) => a.localeCompare(b))) {
      const attrs: Record<string, unknown> = { ...(o.attributes ?? {}) }
      if (o.status) attrs['status'] = o.status
      if (o.owner) attrs['owner'] = o.owner
      if (o.tags?.length) attrs['tags'] = o.tags
      if (o.origin) attrs['origin'] = o.origin
      if (o.ignore) attrs['ignore'] = true
      ob.objects.push({
        kind,
        name: n,
        ...(o.summary && { summary: o.summary }),
        attrs,
        links: (o.links ?? []).map((l) => ({ rel: l.rel, to: l.to })),
        source: (o.source ?? []).map((s) => ({ file: s.file, ...(s.line !== undefined && { line: s.line }) })),
        ...(o.description && { description: o.description })
      })
    }
  return ob
}
