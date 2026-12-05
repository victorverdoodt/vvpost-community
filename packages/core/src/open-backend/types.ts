/**
 * Os tipos do Open Backend: JSON Schema escrito no estilo TypeScript, sem perda.
 *
 *   {id: string, total: number>=0, status: "aberto"|"pago", obs?: string|null "Observação", itens: Item[]}
 *
 * `T[]` lista, `A|B` união (com null: anulável), `"x"` literal (enum), `{a: T, b?: T}` objeto (`?`: não obrigatório),
 * `string<date-time>` formato, `string(1..80)` tamanho, `number>=0<=10` limites, `Nome` schema citado
 * (`{"$ref": "schema:Nome"}`), `any` qualquer coisa. O texto entre aspas logo depois do tipo é a descrição, e o que a
 * forma curta não diz vai em `json{...}` no fim: a ida e volta é sem perda para qualquer schema. Cada significado tem
 * uma escrita só (o `json{}` nunca repete o que tem forma curta), para o mesmo schema dar sempre o mesmo texto.
 */
import { t } from "../i18n";

export type JsonSchema = Record<string, unknown> | boolean;

const PRIMITIVES = [
  "string",
  "number",
  "integer",
  "boolean",
  "null",
  "object",
  "array",
] as const;
const KEYWORDS = new Set([...PRIMITIVES, "any"]);
const IDENT = /^[A-Za-z_$][\w$-]*$/;
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);

/** O texto de um schema. */
export function emitType(schema: JsonSchema): string {
  return slot(schema);
}

/** Tipo, descrição e o resto: o que ocupa uma posição (valor de campo, schema de topo, dentro de parênteses). */
function slot(schema: JsonSchema): string {
  // i18n-ignore-next-line: sintaxe da notação
  if (schema === true) return "json!true";
  // i18n-ignore-next-line: sintaxe da notação
  if (schema === false) return "json!false";
  const rest: Record<string, unknown> = { ...schema };
  const base = baseOf(rest);
  let out = base;
  if (typeof rest["description"] === "string") {
    out += ` ${JSON.stringify(rest["description"])}`;
    delete rest["description"];
  }
  if (Object.keys(rest).length) out += ` json${JSON.stringify(rest)}`;
  return out;
}

/** A forma curta do schema; o que ela consome sai de `rest`. */
function baseOf(rest: Record<string, unknown>): string {
  // Citação de um schema compartilhado.
  if (
    typeof rest["$ref"] === "string" &&
    /^schema:[A-Za-z_$][\w$.-]*$/.test(rest["$ref"]) &&
    !KEYWORDS.has(rest["$ref"].slice(7))
  ) {
    const name = rest["$ref"].slice(7);
    delete rest["$ref"];
    return name;
  }
  // Literais: só texto pode ter o type implícito.
  if (
    Array.isArray(rest["enum"]) &&
    rest["enum"].length &&
    rest["enum"].every(
      (v) => typeof v === "string" || num(v) || typeof v === "boolean",
    )
  ) {
    const values = rest["enum"] as unknown[];
    const allStrings = values.every((v) => typeof v === "string");
    if (
      (rest["type"] === "string" && allStrings) ||
      (rest["type"] === undefined && !allStrings)
    ) {
      delete rest["enum"];
      if (rest["type"] === "string") delete rest["type"];
      return values.map((v) => JSON.stringify(v)).join("|");
    }
  }
  // anyOf de formas que não colidem com a união de tipos.
  if (
    rest["type"] === undefined &&
    Array.isArray(rest["anyOf"]) &&
    rest["anyOf"].length >= 2 &&
    anyOfIsSafe(rest["anyOf"] as JsonSchema[])
  ) {
    const members = rest["anyOf"] as JsonSchema[];
    delete rest["anyOf"];
    return members.map(member).join("|");
  }
  const type = rest["type"];
  if (
    Array.isArray(type) &&
    type.length >= 2 &&
    type.every(
      (t) =>
        typeof t === "string" && (PRIMITIVES as readonly string[]).includes(t),
    ) &&
    new Set(type).size === type.length
  ) {
    const others = type.filter((t) => t !== "null");
    // Anulável com estrutura: {…}|null, T[]|null.
    if (others.length === 1 && type.length === 2 && type[1] === "null") {
      rest["type"] = others[0];
      const inner = baseOf(rest);
      // i18n-ignore-next-line: sintaxe da notação
      if (rest["type"] === undefined) return `${inner}|null`;
      rest["type"] = type;
    }
    if (!hasStructure(rest)) {
      delete rest["type"];
      return (type as string[]).join("|");
    }
    return "any";
  }
  if (
    typeof type === "string" &&
    (PRIMITIVES as readonly string[]).includes(type)
  ) {
    switch (type) {
      case "object": {
        if (!isObj(rest["properties"])) {
          delete rest["type"];
          return "{}";
        }
        const props = rest["properties"] as Record<string, JsonSchema>;
        const names = Object.keys(props);
        if (!names.length) return "any";
        const req = Array.isArray(rest["required"])
          ? (rest["required"] as unknown[])
          : null;
        const canonical =
          !req ||
          (req.length > 0 &&
            req.every((r) => typeof r === "string" && names.includes(r)) &&
            req.join("\u0000") ===
              names.filter((n) => req.includes(n)).join("\u0000"));
        const required = new Set(canonical && req ? (req as string[]) : []);
        delete rest["type"];
        delete rest["properties"];
        if (canonical) delete rest["required"];
        return `{${names.map((n) => `${IDENT.test(n) ? n : JSON.stringify(n)}${required.has(n) ? "" : "?"}: ${slot(props[n]!)}`).join(", ")}}`;
      }
      case "array": {
        delete rest["type"];
        if (rest["items"] === undefined) return "array";
        const items = rest["items"] as JsonSchema;
        delete rest["items"];
        const m = member(items);
        return `${m.includes("|") && !m.startsWith("(") ? `(${m})` : m}[]`;
      }
      case "string": {
        delete rest["type"];
        let out = "string";
        if (
          typeof rest["format"] === "string" &&
          /^[\w.-]+$/.test(rest["format"])
        ) {
          out += `<${rest["format"]}>`;
          delete rest["format"];
        }
        const min = rest["minLength"];
        const max = rest["maxLength"];
        if (
          (min === undefined ||
            (Number.isInteger(min) && (min as number) >= 0)) &&
          (max === undefined ||
            (Number.isInteger(max) && (max as number) >= 0)) &&
          (min !== undefined || max !== undefined)
        ) {
          out += `(${min ?? ""}..${max ?? ""})`;
          delete rest["minLength"];
          delete rest["maxLength"];
        }
        return out;
      }
      case "number":
      case "integer": {
        delete rest["type"];
        let out: string = type;
        for (const [k, op] of [
          ["minimum", ">="],
          ["maximum", "<="],
          ["exclusiveMinimum", ">"],
          ["exclusiveMaximum", "<"],
        ] as const) {
          if (num(rest[k])) {
            out += `${op}${rest[k]}`;
            delete rest[k];
          }
        }
        return out;
      }
      default:
        delete rest["type"];
        return type;
    }
  }
  return "any";
}

/** Um membro de união ou o item de uma lista: com descrição ou json, entre parênteses. */
function member(schema: JsonSchema): string {
  const s = slot(schema);
  return /\s/.test(s) && !/^\{.*\}$/.test(s)
    ? `(${s})`
    : s.includes(' "') || s.includes(" json")
      ? `(${s})`
      : s;
}

function hasStructure(rest: Record<string, unknown>): boolean {
  return [
    "properties",
    "items",
    "format",
    "minLength",
    "maxLength",
    "minimum",
    "maximum",
    "exclusiveMinimum",
    "exclusiveMaximum",
  ].some((k) => k in rest);
}

/** Uma união escrita volta como anyOf só se não parecer uma lista de tipos nem um anulável. */
function anyOfIsSafe(members: JsonSchema[]): boolean {
  const pure = (m: JsonSchema) =>
    isObj(m) && Object.keys(m).length === 1 && typeof m["type"] === "string";
  if (members.every(pure)) return false;
  if (
    members.some(
      (m) => isObj(m) && m["type"] === "null" && Object.keys(m).length === 1,
    )
  )
    return false;
  // Literais seguidos viram um enum na leitura.
  if (members.some((m) => isObj(m) && Array.isArray(m["enum"]))) return false;
  return members.every((m) => !(isObj(m) && Array.isArray(m["anyOf"])));
}

// ---------------------------------------------------------------------------------------------------------------------
// Leitura

export class TypeSyntaxError extends Error {}

/** O schema de um texto da notação. */
export function parseType(text: string): JsonSchema {
  const p = new Reader(text);
  const out = p.slot();
  p.ws();
  if (!p.done()) throw p.error(t("sobrou texto depois do tipo"));
  return out;
}

/** Lê um tipo no começo de `text` e devolve até onde foi (para quem lê o resto da linha). */
export function parseTypePrefix(text: string): {
  schema: JsonSchema;
  end: number;
} {
  const p = new Reader(text);
  const schema = p.slot();
  return { schema, end: p.i };
}

class Reader {
  i = 0;
  constructor(readonly s: string) {}
  done() {
    return this.i >= this.s.length;
  }
  error(msg: string) {
    return new TypeSyntaxError(
      t("{msg} (coluna {col}: {near})", {
        msg,
        col: this.i + 1,
        near: JSON.stringify(this.s.slice(this.i, this.i + 20)),
      }),
    );
  }
  ws() {
    while (this.i < this.s.length && /\s/.test(this.s[this.i]!)) this.i++;
  }
  peek(t: string) {
    return this.s.startsWith(t, this.i);
  }
  eat(t: string) {
    if (!this.peek(t)) throw this.error(`esperava ${t}`);
    this.i += t.length;
  }
  slot(): JsonSchema {
    this.ws();
    for (const [t, v] of [
      ["json!false", false],
      ["json!true", true],
    ] as const) {
      if (this.peek(t)) {
        this.i += t.length;
        return v;
      }
    }
    const node = this.union() as Record<string, unknown> | boolean;
    let out = node;
    const save = this.i;
    this.ws();
    if (this.peek('"')) {
      const desc = this.string();
      out = {
        ...(out === true ? {} : (out as Record<string, unknown>)),
        description: desc,
      };
    } else this.i = save;
    const save2 = this.i;
    this.ws();
    if (this.peek("json!false")) {
      this.i += "json!false".length;
      return false;
    }
    if (this.peek("json{")) {
      this.i += 4;
      const extras = this.jsonObject();
      if (out === true) out = {};
      out = { ...(out as Record<string, unknown>), ...extras };
    } else this.i = save2;
    return out === true ? {} : out;
  }
  union(): JsonSchema {
    const members = [this.postfix()];
    for (;;) {
      const save = this.i;
      this.ws();
      if (this.peek("|")) {
        this.i++;
        this.ws();
        members.push(this.postfix());
      } else {
        this.i = save;
        break;
      }
    }
    if (members.length === 1) return members[0]!;
    return joinUnion(members);
  }
  postfix(): JsonSchema {
    let node = this.primary();
    while (this.peek("[]")) {
      this.i += 2;
      node = { type: "array", items: node === true ? {} : node };
    }
    return node;
  }
  primary(): JsonSchema {
    this.ws();
    const c = this.s[this.i];
    if (c === "(") {
      this.i++;
      const inner = this.slot();
      this.ws();
      this.eat(")");
      return inner;
    }
    if (c === "{") return this.object();
    if (c === '"') return { enum: [this.string()] };
    const lit = /^-?\d+(\.\d+)?([eE][+-]?\d+)?/.exec(this.s.slice(this.i));
    if (lit) {
      this.i += lit[0].length;
      return { enum: [Number(lit[0])] };
    }
    const word = /^[A-Za-z_$][\w$.-]*/.exec(this.s.slice(this.i))?.[0];
    if (!word) throw this.error(t("esperava um tipo"));
    this.i += word.length;
    if ((word === "true" || word === "false") && !this.peek("<"))
      return { enum: [word === "true"] };
    if (word === "any") return true;
    if (word === "array") return { type: "array" };
    if (word === "string") {
      const out: Record<string, unknown> = { type: "string" };
      if (this.peek("<")) {
        this.i++;
        const end = this.s.indexOf(">", this.i);
        if (end < 0) throw this.error(t("formato sem >"));
        out["format"] = this.s.slice(this.i, end);
        this.i = end + 1;
      }
      if (this.peek("(")) {
        const m = /^\((\d*)\.\.(\d*)\)/.exec(this.s.slice(this.i));
        if (m) {
          this.i += m[0].length;
          if (m[1]) out["minLength"] = Number(m[1]);
          if (m[2]) out["maxLength"] = Number(m[2]);
        }
      }
      return out;
    }
    if (word === "number" || word === "integer") {
      const out: Record<string, unknown> = { type: word };
      for (;;) {
        const m = /^(>=|<=|>|<)(-?\d+(\.\d+)?([eE][+-]?\d+)?)/.exec(
          this.s.slice(this.i),
        );
        if (!m) break;
        this.i += m[0].length;
        out[
          {
            ">=": "minimum",
            "<=": "maximum",
            ">": "exclusiveMinimum",
            "<": "exclusiveMaximum",
          }[m[1] as ">="]
        ] = Number(m[2]);
      }
      return out;
    }
    if ((PRIMITIVES as readonly string[]).includes(word)) return { type: word };
    return { $ref: `schema:${word}` };
  }
  object(): JsonSchema {
    this.eat("{");
    const properties: Record<string, JsonSchema> = {};
    const required: string[] = [];
    this.ws();
    if (this.peek("}")) {
      this.i++;
      return { type: "object" };
    }
    for (;;) {
      this.ws();
      let key: string;
      if (this.peek('"')) key = this.string();
      else {
        const m = /^[A-Za-z_$][\w$-]*/.exec(this.s.slice(this.i));
        if (!m) throw this.error(t("esperava o nome do campo"));
        key = m[0];
        this.i += key.length;
      }
      let optional = false;
      if (this.peek("?")) {
        optional = true;
        this.i++;
      }
      this.ws();
      this.eat(":");
      properties[key] = this.slot();
      if (!optional) required.push(key);
      this.ws();
      if (this.peek(",")) {
        this.i++;
        continue;
      }
      this.eat("}");
      break;
    }
    return { type: "object", properties, ...(required.length && { required }) };
  }
  string(): string {
    const start = this.i;
    if (this.s[this.i] !== '"') throw this.error('esperava "');
    this.i++;
    while (this.i < this.s.length && this.s[this.i] !== '"')
      this.i += this.s[this.i] === "\\" ? 2 : 1;
    this.i++;
    try {
      return JSON.parse(this.s.slice(start, this.i)) as string;
    } catch {
      throw this.error(t("texto entre aspas inválido"));
    }
  }
  jsonObject(): Record<string, unknown> {
    const start = this.i;
    let depth = 0;
    let inStr = false;
    for (; this.i < this.s.length; this.i++) {
      const ch = this.s[this.i];
      if (inStr) {
        if (ch === "\\") this.i++;
        else if (ch === '"') inStr = false;
      } else if (ch === '"') inStr = true;
      else if (ch === "{") depth++;
      else if (ch === "}" && --depth === 0) {
        this.i++;
        const v = JSON.parse(this.s.slice(start, this.i)) as unknown;
        if (!isObj(v)) throw this.error(t("json{} precisa ser um objeto"));
        return v;
      }
    }
    throw this.error(t("json{ sem fechar"));
  }
}

/** Os membros lidos de uma união: literais viram enum, tipos puros viram lista de tipos, X|null vira anulável. */
function joinUnion(members: JsonSchema[]): JsonSchema {
  const objs = members.map((m) => (m === true ? {} : m)) as Record<
    string,
    unknown
  >[];
  if (
    objs.every(
      (m) =>
        Object.keys(m).length === 1 &&
        Array.isArray(m["enum"]) &&
        (m["enum"] as unknown[]).length === 1,
    )
  ) {
    const values = objs.map((m) => (m["enum"] as unknown[])[0]);
    return values.every((v) => typeof v === "string")
      ? { type: "string", enum: values }
      : { enum: values };
  }
  if (
    objs.every(
      (m) => Object.keys(m).length === 1 && typeof m["type"] === "string",
    )
  )
    return { type: objs.map((m) => m["type"]) };
  if (
    objs.length === 2 &&
    Object.keys(objs[1]!).length === 1 &&
    objs[1]!["type"] === "null" &&
    typeof objs[0]!["type"] === "string"
  ) {
    return { ...objs[0], type: [objs[0]!["type"], "null"] };
  }
  return { anyOf: members };
}
