/**
 * O catálogo do VVPost (conectores, ambientes e schemas compartilhados de um workspace carregado) → Open Backend. É a
 * visão `ob` do contrato: o que o agente precisa para ler e chamar a API, sem cenários, scripts nem exemplos (esses
 * continuam no catálogo). Valor de variável nunca entra: só o nome, e `*` quando é segredo.
 */
import type { Connector, Endpoint } from "@vvpost/schemas";
import { resolveConnector } from "../connectors/resolve";
import type { LoadedWorkspace } from "../connectors/workspace";
import {
  emptyOpenBackend,
  type ObConnector,
  type ObEndpoint,
  type OpenBackend,
} from "./model";
import type { JsonSchema } from "./types";

const objectOf = (
  props: [string, JsonSchema, boolean][],
): JsonSchema | undefined =>
  props.length
    ? {
        type: "object",
        properties: Object.fromEntries(props.map(([k, s]) => [k, s])),
        ...(props.some(([, , r]) => r) && {
          required: props.filter(([, , r]) => r).map(([k]) => k),
        }),
      }
    : undefined;

function endpoint(e: Endpoint): ObEndpoint {
  const out: ObEndpoint = {
    id: e.id,
    method: e.method,
    path: e.path,
    attrs: {},
    links: [],
    responses: [],
  };
  if (e.name && e.name !== e.id) out.name = e.name;
  if (e.requiresAuth !== undefined) out.attrs["auth"] = e.requiresAuth;
  if (e.deprecated) out.attrs["deprecated"] = true;
  if (e.sunset) out.attrs["sunset"] = e.sunset;
  if (e.successor) out.attrs["successor"] = e.successor;
  // A query padrão (vai em todo pedido) com o valor como default; as documentadas com o schema delas.
  const query: [string, JsonSchema, boolean][] = Object.entries(
    e.query ?? {},
  ).map(([k, v]) => [
    k,
    v === "" ? { type: "string" } : { type: "string", default: v },
    false,
  ]);
  for (const q of e.queryParams ?? []) {
    if (q.name in (e.query ?? {})) continue;
    const s: Record<string, unknown> = { ...(q.schema ?? { type: "string" }) };
    if (q.description && s["description"] === undefined)
      s["description"] = q.description;
    query.push([q.name, s, !!q.required]);
  }
  const q = objectOf(query);
  if (q) out.query = q;
  const h = objectOf(
    Object.entries(e.headers ?? {}).map(([k, v]) => [
      k,
      { type: "string", default: v },
      false,
    ]),
  );
  if (h) out.headers = h;
  if (e.bodySchema) out.body = e.bodySchema as JsonSchema;
  const seen = new Set<string>();
  for (const x of e.examples ?? []) {
    const status = String(x.status);
    if (seen.has(status)) continue;
    seen.add(status);
    out.responses.push({
      status,
      ...(x.schema && { type: x.schema as JsonSchema }),
    });
  }
  out.responses.sort((a, b) => a.status.localeCompare(b.status));
  return out;
}

function connector(c: Connector, endpoints: Endpoint[]): ObConnector {
  const out: ObConnector = {
    id: c.id,
    attrs: {},
    endpoints: endpoints.map(endpoint),
  };
  if (c.name && c.name !== c.id) out.name = c.name;
  if (c.extends)
    out.attrs["extends"] =
      typeof c.extends === "string"
        ? c.extends
        : ((c.extends as { id?: string }).id ?? c.extends);
  if (c.config?.baseUrl) out.attrs["base"] = c.config.baseUrl;
  if (c.config?.basePath) out.attrs["basePath"] = c.config.basePath;
  if (c.config?.auth && c.config.auth.type !== "none")
    out.attrs["auth"] = c.config.auth.type;
  return out;
}

export function fromCatalog(
  ws: LoadedWorkspace,
  name = "catalogo",
): OpenBackend {
  const ob = emptyOpenBackend(name);
  // Os conectores com as citações por nome (`schema:Pedido`), como estão no disco; a herança fica no extends.
  const raw = new Map([...ws.connectors, ...(ws.unresolved ?? [])]);
  for (const id of [...ws.connectors.keys()].sort()) {
    const own = ws.unresolved?.get(id) ?? ws.connectors.get(id)!;
    let endpoints = own.endpoints ?? [];
    try {
      endpoints = resolveConnector(id, raw).endpoints;
    } catch {
      // conector com erro: fica com os endpoints próprios; o catálogo já reporta o erro
    }
    ob.connectors.push(connector(own, endpoints));
  }
  for (const [n, s] of [...(ws.schemas ?? new Map())].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    // x-vvpost é a procedência da importação (arquivo e hash), não contrato.
    const { "x-vvpost": _origem, ...schema } = s.schema as Record<
      string,
      unknown
    >;
    ob.schemas[n] = schema;
  }
  for (const e of [...ws.environments.values()].sort((a, b) =>
    a.id.localeCompare(b.id),
  ))
    ob.environments.push({
      id: e.id,
      variables: Object.entries(e.variables ?? {}).map(([k, v]) => ({
        name: k,
        secret: !!v.isSecret,
      })),
    });
  return ob;
}

/** Só um conector e os schemas que ele cita (e os que esses citam). */
export function pickConnector(
  ob: OpenBackend,
  id: string,
): OpenBackend | undefined {
  const c = ob.connectors.find((x) => x.id === id);
  if (!c) return undefined;
  const names = new Set<string>();
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object")
      for (const [k, x] of Object.entries(v)) {
        if (
          k === "$ref" &&
          typeof x === "string" &&
          x.startsWith("schema:") &&
          !names.has(x.slice(7))
        ) {
          names.add(x.slice(7));
          walk(ob.schemas[x.slice(7)]);
        } else walk(x);
      }
  };
  walk(c);
  return {
    ...ob,
    connectors: [c],
    schemas: Object.fromEntries(
      Object.entries(ob.schemas).filter(([n]) => names.has(n)),
    ),
    kinds: [],
    objects: [],
  };
}
