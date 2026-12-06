import type { BackendFact, FactSource } from '../../core/src/docs/backend-facts'
import { C_LIKE, citeByName, CODE, lineOf, scan, withoutComments } from '../../core/src/docs/facts/shared'

const SETTINGS = /(^|\/)(appsettings[^/]*\.json|application[^/]*\.(properties|ya?ml)|\.env\.example)$/i

/**
 * Chaves de configuração que o código lê: .NET (`cfg["Smtp:Host"]`, `GetValue<bool>("X:Y")`, `GetSection`,
 * `GetConnectionString`), Node (`process.env.X`, `env.X`), Ruby (`ENV['X']`, `ENV.fetch`), Python (`os.environ`, `os.getenv`), Go (`os.Getenv`), Java
 * (`@Value("${x}")`, `System.getenv`) e as chaves dos arquivos de configuração (appsettings.json, application.properties,
 * .env.example). Só o nome: o valor nunca é lido para cá.
 */
export const configSource: FactSource = {
  id: 'config',
  kinds: ['config'],
  matches: (file) => CODE.test(file) || SETTINGS.test(file),
  facts(file, text): BackendFact[] {
    if (/appsettings[^/]*\.json$/i.test(file)) return jsonKeys(file, text)
    if (/\.properties$/i.test(file)) return scan(file, text, 'config', [{ re: /^\s*([A-Za-z][\w.-]*)\s*[=:]/gm, name: (m) => m[1] }])
    if (/\.ya?ml$/i.test(file)) return []
    if (/\.env\.example$/i.test(file)) return scan(file, text, 'config', [{ re: /^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=/gm, name: (m) => m[1] }])
    // A chave num código comentado (`// cfg["Velha"]`) não é lida.
    const found = scan(file, C_LIKE.test(file) ? withoutComments(text) : text, 'config', [
      { re: /\b(?:cfg|config|configuration|_config|_configuration|Configuration|builder\.Configuration|ctx\.Configuration)\s*\[\s*"([^"]+)"\s*\]/g, name: (m) => m[1] },
      { re: /\.GetValue(?:<([\w?.<>]+)>)?\(\s*"([^"]+)"/g, name: (m) => m[2], detail: (m) => m[1] },
      { re: /\.GetSection\(\s*"([^"]+)"\s*\)/g, name: (m) => m[1], detail: () => 'seção' },
      { re: /\.GetConnectionString\(\s*"([^"]+)"/g, name: (m) => `ConnectionStrings:${m[1]}` },
      { re: /\bprocess\.env\.([A-Za-z_]\w*)/g, name: (m) => m[1] },
      { re: /\bprocess\.env\[\s*['"]([^'"]+)['"]\s*\]/g, name: (m) => m[1] },
      // O ambiente recebido como parâmetro (`lerConfig(env = process.env)`): só nomes em maiúsculas, que são variáveis.
      { re: /(?<![.\w])env\.([A-Z][A-Z0-9_]{2,})\b/g, name: (m) => m[1] },
      { re: /\bENV\[\s*['"]([A-Za-z_]\w*)['"]\s*\]/g, name: (m) => m[1] },
      { re: /\bENV\.fetch\(\s*['"]([A-Za-z_]\w*)['"]/g, name: (m) => m[1] },
      { re: /\bos\.environ(?:\.get)?[[(]\s*['"]([^'"]+)['"]/g, name: (m) => m[1] },
      { re: /\bos\.getenv\(\s*['"]([^'"]+)['"]/g, name: (m) => m[1] },
      { re: /\bos\.Getenv\(\s*"([^"]+)"/g, name: (m) => m[1] },
      { re: /\bSystem\.getenv\(\s*"([^"]+)"/g, name: (m) => m[1] },
      { re: /@Value\(\s*"\$\{([^}:]+)(?::[^}]*)?\}"/g, name: (m) => m[1] }
    ])
    // Uma chave lida em vários lugares do arquivo é um fato só.
    const seen = new Set<string>()
    return found.filter((f) => !seen.has(f.name) && seen.add(f.name))
  },
  // Uma chave que saiu e outra que entrou no mesmo arquivo é a mesma com outro nome.
  renameable: ['config'],
  // A chave Smtp:Host também aparece como variável de ambiente (Smtp__Host).
  citation: (f) => citeByName('config', f.name, f.name.includes(':') ? [f.name.replace(/:/g, '__')] : [])
}

/** As chaves-folha de um appsettings.json, como `Seção:Chave`, com a linha de cada uma. */
function jsonKeys(file: string, text: string): BackendFact[] {
  let json: unknown
  try {
    json = JSON.parse(text.replace(/^﻿/, '').replace(/^\s*\/\/.*$/gm, ''))
  } catch {
    return []
  }
  const out: BackendFact[] = []
  const walk = (node: unknown, path: string[]) => {
    if (node && typeof node === 'object' && !Array.isArray(node)) {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) walk(v, [...path, k])
      return
    }
    if (!path.length) return
    const key = path.at(-1)!
    const at = text.indexOf(`"${key}"`)
    out.push({ kind: 'config', name: path.join(':'), file, line: at >= 0 ? lineOf(text, at) : 1 })
  }
  walk(json, [])
  return out
}
