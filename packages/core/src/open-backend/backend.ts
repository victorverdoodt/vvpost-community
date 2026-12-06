/**
 * O contrato do backend (contrato.obk ou vvpost.backend.json: tabelas, filas, jobs, integrações, configuração,
 * permissões...) ↔ Open Backend: cada objeto vira uma linha `tipo nome "resumo" k=v rel->tipo:nome @arquivo:linha`, e os
 * tipos declarados viram `kind`. O que não é atributo (status, owner, tags, origin, ignore) vai como atributo, para não
 * se perder, e volta para o lugar dele no `toBackend`. `strict` vai na primeira linha.
 */
import type { BackendContract, BackendObject } from '@vvpost/schemas'
import { emptyOpenBackend, type OpenBackend } from '@vvpost/open-backend/model'

/** Atributos do OB que são campos do objeto no contrato, não `attributes`. */
const OBJECT_FIELDS = ['status', 'owner', 'tags', 'origin', 'ignore'] as const

export function fromBackend(contract: BackendContract, name = 'backend'): OpenBackend {
  const ob = emptyOpenBackend(name)
  if (contract.strict) ob.attrs = { strict: true }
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

/**
 * Open Backend → contrato do backend: o inverso do `fromBackend`. Conectores, schemas e ambientes não são do contrato
 * do backend (são do catálogo de APIs) e ficam de fora; quem chama confere com `hasApiParts`.
 */
export function toBackend(ob: OpenBackend): BackendContract {
  const out: BackendContract = {}
  if (ob.attrs?.['strict'] === true) out.strict = true
  if (ob.kinds.length)
    out.kinds = Object.fromEntries(
      ob.kinds.map((k) => [k.name, { ...(k.title !== undefined && { title: k.title }), ...(k.attributes !== undefined && { attributes: k.attributes as Record<string, unknown> }) }])
    )
  const objects: NonNullable<BackendContract['objects']> = {}
  for (const o of ob.objects) {
    const attrs = { ...o.attrs }
    const fields: Partial<BackendObject> = {}
    for (const f of OBJECT_FIELDS) {
      if (attrs[f] === undefined) continue
      ;(fields as Record<string, unknown>)[f] = attrs[f]
      delete attrs[f]
    }
    const object: BackendObject = {
      ...(o.summary !== undefined && { summary: o.summary }),
      ...(o.description !== undefined && { description: o.description }),
      ...(Object.keys(attrs).length && { attributes: attrs }),
      ...(o.links.length && { links: o.links.map((l) => ({ rel: l.rel, to: l.to })) }),
      ...(o.source.length && { source: o.source.map((s) => ({ file: s.file, ...(s.line !== undefined && { line: s.line }) })) }),
      ...fields
    }
    ;(objects[o.kind] ??= {})[o.name] = object
  }
  if (Object.keys(objects).length) out.objects = objects
  return out
}

/** O documento traz conectores, schemas ou ambientes: partes do catálogo de APIs, que o contrato do backend não guarda. */
export const hasApiParts = (ob: OpenBackend): boolean => ob.connectors.length > 0 || Object.keys(ob.schemas).length > 0 || ob.environments.length > 0
