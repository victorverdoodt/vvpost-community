/**
 * O texto de uma mensagem do balão com o markdown que os agentes escrevem (parágrafos, listas, títulos, `código`,
 * **negrito**, *itálico* e blocos ```), montado em elementos React: nada vira HTML, então o texto do plugin nunca roda.
 */
export type ChatBlock =
  | { kind: "p"; text: string }
  | { kind: "h"; text: string }
  | { kind: "ul" | "ol"; items: string[] }
  | { kind: "code"; text: string };

export type ChatSpan = { kind: "text" | "code" | "b" | "i"; text: string };

const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBER = /^\s*\d+[.)]\s+(.*)$/;
const HEADING = /^\s*#{1,6}\s+(.*?)\s*#*\s*$/;

/** Os blocos do texto: linha em branco separa parágrafos; item de lista que continua na linha de baixo junta. */
export function chatBlocks(source: string): ChatBlock[] {
  const out: ChatBlock[] = [];
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ kind: "p", text: para.join("\n") });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^\s*```/.test(line)) {
      flush();
      const code: string[] = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i]!))
        code.push(lines[i]!);
      out.push({ kind: "code", text: code.join("\n") });
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    const h = HEADING.exec(line);
    if (h) {
      flush();
      out.push({ kind: "h", text: h[1]! });
      continue;
    }
    const b = BULLET.exec(line);
    const n = b ? null : NUMBER.exec(line);
    if (b || n) {
      flush();
      const kind = b ? "ul" : "ol";
      const last = out[out.length - 1];
      if (last && last.kind === kind) last.items.push((b ?? n)![1]!);
      else out.push({ kind, items: [(b ?? n)![1]!] });
      continue;
    }
    const last = out[out.length - 1];
    // Linha recuada logo depois de um item: continuação do item.
    if (
      !para.length &&
      last &&
      (last.kind === "ul" || last.kind === "ol") &&
      /^\s+\S/.test(line)
    ) {
      last.items[last.items.length - 1] += " " + line.trim();
      continue;
    }
    para.push(line);
  }
  flush();
  return out;
}

/** Os trechos de uma linha: `código` primeiro (o que está dentro fica literal), depois **negrito** e *itálico*. */
export function chatSpans(line: string): ChatSpan[] {
  const out: ChatSpan[] = [];
  const push = (kind: ChatSpan["kind"], text: string) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (kind === "text" && last?.kind === "text") last.text += text;
    else out.push({ kind, text });
  };
  const parts = line.split(/(`[^`\n]+`)/);
  for (const part of parts) {
    if (part.length > 2 && part.startsWith("`") && part.endsWith("`")) {
      push("code", part.slice(1, -1));
      continue;
    }
    const re =
      /\*\*([^*\n]+)\*\*|__([^_\n]+)__|(?<![\w*])\*([^*\s][^*\n]*?)\*(?![\w*])|(?<![\w_])_([^_\s][^_\n]*?)_(?![\w_])/g;
    let at = 0;
    for (let m = re.exec(part); m; m = re.exec(part)) {
      push("text", part.slice(at, m.index));
      if (m[1] ?? m[2]) push("b", (m[1] ?? m[2])!);
      else push("i", (m[3] ?? m[4])!);
      at = m.index + m[0].length;
    }
    push("text", part.slice(at));
  }
  return out;
}
