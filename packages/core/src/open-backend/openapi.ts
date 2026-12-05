/**
 * OpenAPI 3.x → Open Backend: um conector com os endpoints da spec e os schemas de `components.schemas`. Os `$ref`
 * locais viram citações (`schema:<Nome>`); o resto do schema passa como está (os tipos guardam o que não têm forma
 * curta em `json{...}`, então nada se perde).
 */
import type { JsonSchema } from "./types";
import {
  emptyOpenBackend,
  type ObConnector,
  type ObEndpoint,
  type OpenBackend,
} from "./model";

type Doc = Record<string, any>;
const METHODS = [
  "get",
  "post",
  "put",
  "patch",
  "delete",
  "head",
  "options",
  "trace",
] as const;

const cite = (v: unknown): any =>
  Array.isArray(v)
    ? v.map(cite)
    : v && typeof v === "object"
      ? Object.fromEntries(
          Object.entries(v).map(([k, x]) => [
            k,
            k === "$ref" && typeof x === "string"
              ? x.replace("#/components/schemas/", "schema:")
              : cite(x),
          ]),
        )
      : v;

/** O nome de um `$ref` local de qualquer seção (parâmetro, corpo, resposta). */
function deref(doc: Doc, v: any): any {
  for (
    let i = 0;
    i < 10 &&
    v &&
    typeof v.$ref === "string" &&
    v.$ref.startsWith("#/components/") &&
    !v.$ref.startsWith("#/components/schemas/");
    i++
  ) {
    v = v.$ref
      .slice(2)
      .split("/")
      .reduce(
        (o: any, k: string) => o?.[k.replace(/~1/g, "/").replace(/~0/g, "~")],
        doc,
      );
  }
  return v;
}

const jsonContent = (content: Doc | undefined): JsonSchema | undefined => {
  if (!content) return undefined;
  const key =
    Object.keys(content).find((k) => /json/i.test(k)) ??
    Object.keys(content)[0];
  const schema = key ? content[key]?.schema : undefined;
  return schema === undefined ? undefined : (cite(schema) as JsonSchema);
};

function paramsObject(list: Doc[]): JsonSchema | undefined {
  if (!list.length) return undefined;
  const properties: Record<string, JsonSchema> = {};
  const required: string[] = [];
  for (const p of list) {
    const s: any = cite(p.schema ?? {});
    properties[p.name] =
      p.description && typeof s === "object" && s.description === undefined
        ? { ...s, description: p.description }
        : s;
    if (p.required) required.push(p.name);
  }
  return { type: "object", properties, ...(required.length && { required }) };
}

const camel = (method: string, path: string) =>
  method +
  path
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join("");

export function fromOpenApi(doc: Doc, id: string): OpenBackend {
  const ob = emptyOpenBackend(id);
  const connector: ObConnector = {
    id,
    ...(doc.info?.title && { name: String(doc.info.title) }),
    attrs: {},
    endpoints: [],
  };
  const server = doc.servers?.[0]?.url;
  if (server) connector.attrs.base = server;
  for (const [path, item] of Object.entries<Doc>(doc.paths ?? {})) {
    const shared: Doc[] = (item.parameters ?? []).map((p: unknown) =>
      deref(doc, p),
    );
    for (const method of METHODS) {
      const op: Doc | undefined = item[method];
      if (!op) continue;
      const own: Doc[] = (op.parameters ?? []).map((p: unknown) =>
        deref(doc, p),
      );
      const params = [
        ...shared.filter(
          (s) => !own.some((o) => o.name === s.name && o.in === s.in),
        ),
        ...own,
      ];
      const e: ObEndpoint = {
        id: op.operationId ?? camel(method, path),
        method: method.toUpperCase(),
        path,
        attrs: {},
        links: [],
        responses: [],
      };
      if (op.summary) e.name = String(op.summary);
      if (op.tags?.length) e.attrs.tags = op.tags;
      if (op.deprecated) e.attrs.deprecated = true;
      const pathParams = params.filter((p) => p.in === "path");
      if (
        pathParams.some(
          (p) => p.schema && JSON.stringify(p.schema) !== '{"type":"string"}',
        )
      )
        e.params = paramsObject(pathParams);
      e.query = paramsObject(params.filter((p) => p.in === "query"));
      e.headers = paramsObject(params.filter((p) => p.in === "header"));
      const body = deref(doc, op.requestBody);
      e.body = jsonContent(body?.content);
      for (const [status, r] of Object.entries<Doc>(op.responses ?? {})) {
        const type = jsonContent(deref(doc, r)?.content);
        e.responses.push({
          status:
            String(status).toUpperCase() === "DEFAULT"
              ? "default"
              : String(status).toUpperCase(),
          ...(type !== undefined && { type }),
        });
      }
      for (const k of ["params", "query", "headers", "body"] as const)
        if (e[k] === undefined) delete e[k];
      connector.endpoints.push(e);
    }
  }
  ob.connectors.push(connector);
  for (const [name, schema] of Object.entries(doc.components?.schemas ?? {}))
    ob.schemas[name] = cite(schema) as JsonSchema;
  return ob;
}
