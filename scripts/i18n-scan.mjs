// Varredura da tradução da interface (plano de localização). Lê o renderer com o compilador do
// TypeScript e devolve:
// - keys: toda chamada t('…') / tr('…') com a chave literal (e o `ctx`, o `plural` e as variáveis);
// - loose: texto de interface fora do t(): texto JSX, atributos visíveis (title, aria-label,
//   placeholder, alt, label…), propriedades de rótulo (label, title, description…) e literais dentro
//   de uma expressão JSX ({ok ? 'Salvo' : 'Erro'}).
// Uso: `node scripts/i18n-scan.mjs` imprime os pendentes por arquivo; o test/i18n.test.ts usa scan().
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
export const RENDERER = join(root, 'src/renderer/src')

const VISIBLE_ATTRS = new Set(['ariaLabel', 'title', 'aria-label', 'aria-description', 'placeholder', 'alt', 'label', 'description', 'hint', 'emptyText', 'confirmLabel', 'cancelLabel', 'newLabel'])
/** Chamadas cujo primeiro argumento é texto para pessoas: avisos, toasts, menus, erros mostrados na tela. */
const MESSAGE_CALLS = /^(notify|toast|showToast|say|bind|set\w*(Error|Message|Notice|Status|Hint|Problem|Info|Warning|Feedback))$/
const MESSAGE_ERRORS = /Error$/
/** Chamadas cujo texto para pessoas não é o primeiro argumento: copy(valor, 'Id copiado'), useMenuCommands('Histórico', …). */
const MESSAGE_ARG = { copy: 1, copyText: 1, useMenuCommands: 0, copyItem: 3, newItem: 1 }
const LABEL_PROPS = new Set(['text', 'category', 'label', 'title', 'description', 'placeholder', 'hint', 'empty', 'emptyText', 'confirmLabel', 'cancelLabel', 'tooltip', 'summary', 'action', 'group', 'newLabel'])

/** Texto que é o mesmo nos dois idiomas: nomes de produto, siglas, formatos. */
export const NEUTRAL = new Set([
  'VVPost', 'VVPost Community', 'VVPost Enterprise', 'Quick Request', 'Flow Studio', 'Secret Engine', 'MCP', 'MCP & IA',
  'JSON', 'YAML', 'XML', 'HTML', 'PDF', 'CSV', 'GraphQL', 'gRPC', 'Kafka', 'SSE', 'WebSocket', 'OpenAPI', 'Postman',
  'Bruno', 'Insomnia', 'HTTP', 'HTTPS', 'URL', 'Git', 'GitHub', 'OK', 'Local Mock', 'Cloud Proxy', 'Python', 'Webhooks',
  'Headers', 'Body', 'Query', 'Auth', 'Bearer', 'Basic', 'OAuth 2.0', 'API Key', 'AWS', 'Azure', 'GCP', 'Vault', 'Mermaid',
  'Markdown', 'C4', 'ADR', 'Spectral', 'Backstage', 'MkDocs', 'Confluence', 'Electron', 'Node.js', 'TLS', 'mTLS', 'CA',
  'Ctrl', 'Shift', 'Alt', 'Enter', 'Esc', 'Tab', 'Raw', 'Hex', 'Base64', 'cURL', 'curl', 'fetch', 'GET', 'POST', 'PUT',
  'PATCH', 'DELETE', 'HEAD', 'OPTIONS', 'Português (Brasil)', 'English', 'Cookies', 'Proxy', 'Commit', 'Push', 'Pull', 'Branch', 'Diff', 'Stash', 'Plugins',
  'Workspace', 'Layout', 'Endpoint', 'Endpoints', 'Status', 'Logs', 'Scripts', 'Token', 'Header', 'Overrides', 'Lint',
  'Grant', 'Params', 'Digest', 'Id', 'Hash', 'Request', 'Response', 'Mock', 'Runner', 'Canvas', 'null', 'item', 'ok', 'docs', 'extends', 'true', 'false', 'Secrets', 'info', 'form', 'JavaScript', 'Plugin', 'Webhook',
  'OAuth2', 'HTTPie', 'Socket.IO', 'AWS SigV4', 'API key', 'Login', 'JavaScript (fetch)', 'Python (requests)', 'OAuth 1.0'
])

/** Parece texto para pessoas: tem letra e não é um identificador, um caminho, um seletor ou um nome neutro. */
export function isProse(raw, word = false) {
  const s = raw.replace(/\s+/g, ' ').trim()
  if (!/[A-Za-zÀ-ú]{2,}/.test(s)) return false
  if (NEUTRAL.has(s)) return false
  // Dentro de {…} entre os filhos de um elemento, uma palavra solta ('ligado') é texto.
  if (word && /^[a-zà-ú]{2,}$/.test(s)) return true
  if (/^[a-z][\w.-]*$/.test(s)) return false // identificador, id, classe
  if (/^[\w./:@{}$*-]+$/.test(s) && !/[A-ZÀ-Ú]/.test(s[0] ?? '')) return false // caminho, URL, glob
  if (/^[A-Z0-9_]+$/.test(s)) return false // CONSTANTE, código de erro
  if (/^(Mod|Ctrl|Shift|Alt)\+/.test(s)) return false // atalho
  if (/^https?:\/\//.test(s)) return false
  if (/^[a-z-]+(\s+[a-z0-9:[\]/().%#_-]+)+$/.test(s) && /[-:[]/.test(s)) return false // classes do Tailwind
  return true
}

/** Cara de frase em português: duas palavras e um acento ou uma palavra curta típica. */
const PT = /[áéíóúâêôãõçà]|\b(o|e|de|do|da|dos|das|não|com|para|sem|em|um|uma|os|as|no|na|nos|nas|ao|que|ou|por|pela|pelo|até|já|só)\b/i

/**
 * Literal em qualquer lugar do código com cara de frase em português, fora dos lugares que não são
 * texto para pessoas: className, import, chave de objeto, comparação, case, console, tipo.
 */
export function isPortugueseLiteral(n, sf) {
  let text = null
  if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) text = n.text
  else if (ts.isTemplateExpression(n)) text = [n.head.text, ...n.templateSpans.map((sp) => sp.literal.text)].join(' ')
  if (text === null) return false
  // Uma palavra só com acento ('Método', 'Histórico') também é texto; sem acento, precisa de duas palavras.
  const accented = /^[A-Za-zÀ-ú]*[áéíóúâêôãõç][A-Za-zÀ-ú]*$/.test(text.trim())
  if (!accented && (!/[A-Za-zÀ-ú]{2,}\s+[A-Za-zÀ-ú]/.test(text) || !PT.test(text))) return false
  if (/^\s*</.test(text)) return false // HTML/CSS embutido
  const p = n.parent
  if (!p) return false
  if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isLiteralTypeNode(p) || ts.isCaseClause(p) || ts.isElementAccessExpression(p)) return false
  if (ts.isPropertyAssignment(p) && p.name === n) return false
  // Sinônimos para a busca da paleta (keywords: […]): termos de busca em português, não texto exibido.
  if (ts.isArrayLiteralExpression(p) && p.parent && ts.isPropertyAssignment(p.parent) && p.parent.name.getText(sf) === 'keywords') return false
  if (ts.isJsxAttribute(p) && p.name.getText(sf) === 'className') return false
  if (ts.isBinaryExpression(p) && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken].includes(p.operatorToken.kind)) return false
  if (ts.isCallExpression(p) && ts.isPropertyAccessExpression(p.expression) && ts.isIdentifier(p.expression.expression) && p.expression.expression.text === 'console') return false
  return true
}

function* files(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) {
      if (p === join(RENDERER, 'i18n')) continue
      yield* files(p)
    } else if (/\.tsx?$/.test(e.name) && !e.name.endsWith('.d.ts')) yield p
  }
}

const VAR = /(?<!\{)\{(\w+)\}(?!\})/g
const placeholders = (s) => [...s.matchAll(VAR)].map((m) => m[1]).sort()

function stringOf(node) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text
  return null
}

function templateText(node) {
  if (ts.isTemplateExpression(node)) return [node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join(' ')
  return null
}

/** Sobe pelos pais até achar um JSX: o literal está dentro de {…} de um elemento? */
function insideJsxExpression(node) {
  for (let p = node.parent; p; p = p.parent) {
    if (ts.isTypeNode(p) || ts.isJsxOpeningElement(p) || ts.isJsxSelfClosingElement(p)) return false
    if (ts.isJsxExpression(p)) return !(p.parent && ts.isJsxAttribute(p.parent))
    if (ts.isCallExpression(p) || ts.isArrowFunction(p) || ts.isFunctionDeclaration(p) || ts.isBlock(p) || ts.isJsxAttribute(p)) return false
    if (ts.isBinaryExpression(p) && ![ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.PlusToken].includes(p.operatorToken.kind)) return false
    if (ts.isElementAccessExpression(p) || ts.isPropertyAccessExpression(p)) return false
  }
  return false
}

/** Os literais que podem virar o valor de uma expressão: a ? 'x' : 'y', a ?? 'x', 'x' + a. */
function textLeaves(e) {
  if (!e) return []
  if (ts.isParenthesizedExpression(e)) return textLeaves(e.expression)
  if (ts.isConditionalExpression(e)) return [...textLeaves(e.whenTrue), ...textLeaves(e.whenFalse)]
  if (ts.isBinaryExpression(e)) {
    const k = e.operatorToken.kind
    if (k === ts.SyntaxKind.BarBarToken || k === ts.SyntaxKind.QuestionQuestionToken || k === ts.SyntaxKind.PlusToken) return [...textLeaves(e.left), ...textLeaves(e.right)]
    if (k === ts.SyntaxKind.AmpersandAmpersandToken) return textLeaves(e.right)
    return []
  }
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e) || ts.isTemplateExpression(e)) return [e]
  return []
}

function isTranslateCall(node) {
  return ts.isCallExpression(node) && ts.isIdentifier(node.expression) && (node.expression.text === 't' || node.expression.text === 'tr')
}

function insideTranslate(node) {
  for (let p = node.parent; p; p = p.parent) if (isTranslateCall(p)) return true
  return false
}

/** Literal que é argumento de uma chamada que não é de interface (classe, chave, evento…). */
function ignoredByComment(sf, node) {
  const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line
  const text = sf.text.split('\n')
  return /i18n-ignore/.test(text[line] ?? '') || /i18n-ignore-next-line/.test(text[line - 1] ?? '')
}

/**
 * Valor numa tabela de rótulos (const STATUS_LABEL = { ok: 'passou' }, const STATE = { off: { text: 'fechado' } }):
 * uma palavra solta ali também é texto.
 */
const NOT_TEXT_PROPS = new Set(['tone', 'className', 'icon', 'kind', 'variant', 'id', 'value', 'key', 'type', 'color', 'dot'])

function inLabelTable(n) {
  for (let p = n.parent; p; p = p.parent) {
    if (ts.isVariableDeclaration(p)) return ts.isIdentifier(p.name) && /(LABEL|TEXT|HINT|TITLE|STATUS|STATE)S?$/.test(p.name.text)
    if (!ts.isObjectLiteralExpression(p) && !ts.isPropertyAssignment(p) && !ts.isAsExpression(p) && !ts.isSatisfiesExpression(p)) return false
  }
  return false
}

export function scan(dir = RENDERER) {
  const keys = []
  const loose = []
  for (const file of files(dir)) {
    const src = readFileSync(file, 'utf8')
    // Arquivo que não fala com pessoas (um emulador de API, um script injetado): `// i18n-ignore-file`.
    const wholeFileIgnored = /^\/\/ i18n-ignore-file\b/m.test(src)
    const rel = relative(root, file).replaceAll('\\', '/')
    const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
    const at = (n) => `${rel}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`
    const seen = new Set()
    const flag = (n, text, word = false) => {
      if (wholeFileIgnored || seen.has(n.pos) || !isProse(text, word) || insideTranslate(n) || ignoredByComment(sf, n)) return
      seen.add(n.pos)
      loose.push({ file: rel, at: at(n), text: text.replace(/\s+/g, ' ').trim() })
    }
    const visit = (n) => {
      if (isTranslateCall(n)) {
        const [first, second] = n.arguments
        const key = first && stringOf(first)
        if (key === null || key === undefined) {
          keys.push({ at: at(n), dynamic: true })
        } else {
          let ctx
          let plural
          const vars = []
          if (second && ts.isObjectLiteralExpression(second)) {
            for (const p of second.properties) {
              const name = p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) ? p.name.text : undefined
              if (!name) continue
              if (name === 'ctx' && ts.isPropertyAssignment(p)) ctx = stringOf(p.initializer) ?? undefined
              else if (name === 'plural' && ts.isPropertyAssignment(p)) plural = stringOf(p.initializer) ?? undefined
              else vars.push(name)
            }
          }
          keys.push({ at: at(n), key, ctx, plural, vars: vars.sort() })
        }
      } else if ((ts.isCallExpression(n) || ts.isNewExpression(n)) && n.arguments?.length) {
        const callee = ts.isPropertyAccessExpression(n.expression) ? n.expression.name.text : ts.isIdentifier(n.expression) ? n.expression.text : ''
        if (ts.isCallExpression(n) ? MESSAGE_CALLS.test(callee) : MESSAGE_ERRORS.test(callee)) {
          for (const leaf of textLeaves(n.arguments[0])) flag(leaf, stringOf(leaf) ?? templateText(leaf) ?? '', leaf !== n.arguments[0])
        }
        const arg = ts.isCallExpression(n) && Object.hasOwn(MESSAGE_ARG, callee) ? n.arguments[MESSAGE_ARG[callee]] : undefined
        if (arg) for (const leaf of textLeaves(arg)) flag(leaf, stringOf(leaf) ?? templateText(leaf) ?? '', true)
      } else if (ts.isJsxText(n)) {
        // Entre tags, até uma palavra solta ('novo', 'em') é texto.
        flag(n, n.text, true)
      } else if (ts.isJsxAttribute(n) && n.initializer) {
        const name = n.name.getText(sf)
        if (VISIBLE_ATTRS.has(name)) {
          const init = n.initializer
          if (ts.isStringLiteral(init)) flag(init, init.text)
          else if (ts.isJsxExpression(init)) for (const leaf of textLeaves(init.expression)) flag(leaf, stringOf(leaf) ?? templateText(leaf) ?? '', true)
        }
      } else if (ts.isPropertyAssignment(n) && (ts.isIdentifier(n.name) || ts.isStringLiteral(n.name)) && LABEL_PROPS.has(n.name.text)) {
        for (const leaf of textLeaves(n.initializer)) flag(leaf, stringOf(leaf) ?? templateText(leaf) ?? '', leaf !== n.initializer || inLabelTable(n))
      } else if (ts.isPropertyAssignment(n) && inLabelTable(n) && !NOT_TEXT_PROPS.has(n.name.getText(sf))) {
        for (const leaf of textLeaves(n.initializer)) flag(leaf, stringOf(leaf) ?? templateText(leaf) ?? '', true)
      } else if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateExpression(n)) && insideJsxExpression(n)) {
        flag(n, stringOf(n) ?? templateText(n) ?? '', true)
      }
      if (ts.isReturnStatement(n) && n.expression) for (const leaf of textLeaves(n.expression)) flag(leaf, stringOf(leaf) ?? templateText(leaf) ?? '')
      if (isPortugueseLiteral(n, sf)) flag(n, stringOf(n) ?? templateText(n) ?? '')
      ts.forEachChild(n, visit)
    }
    visit(sf)
  }
  return { keys, loose }
}

/** Chave do catálogo para uma chamada: `ctx|texto`. */
export const catalogKey = (k) => (k.ctx ? `${k.ctx}|${k.key}` : k.key)
export { placeholders }

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { keys, loose } = scan()
  const byFile = new Map()
  for (const l of loose) byFile.set(l.file, (byFile.get(l.file) ?? 0) + 1)
  const list = [...byFile].sort((a, b) => b[1] - a[1])
  if (process.argv.includes('--files')) for (const [f, n] of list) console.log(`${String(n).padStart(5)}  ${f}`)
  else if (process.argv[2]) for (const l of loose.filter((l) => l.file.includes(process.argv[2]))) console.log(`${l.at}  ${l.text}`)
  console.log(`\n${keys.length} chamadas de t(); ${loose.length} textos fora do t() em ${list.length} arquivos`)
}
