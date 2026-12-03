import type { BackendFact, FactSource } from '../backend-facts'
import { citeByName, CODE, esc, lineOf, scan } from './shared'

const PERMISSION_CLASS = /\b(?:class|object|enum)\s+(\w*(?:Permiss|Permission|Polic|Scope|Escopo)\w*)\b[^{]*\{/g

/**
 * Permissões e políticas de acesso: as constantes de texto de uma classe de permissões (`Permissoes.EquipeGerir =
 * "equipe.gerir"`, com o rótulo do catálogo quando a mesma classe tem `new(EquipeGerir, "Gerir equipe")`), as
 * políticas do ASP.NET (`AddPolicy("x")`) e as permissões do Django (`permissions = [("x", "...")]`). O id é a
 * constante, que fica quando o código da permissão muda.
 */
export const permissionsSource: FactSource = {
  id: 'permissions',
  kinds: ['permission'],
  matches: (file) => CODE.test(file),
  facts(file, text): BackendFact[] {
    const out: BackendFact[] = []
    for (const c of text.matchAll(PERMISSION_CLASS)) {
      const start = (c.index ?? 0) + c[0].length
      const body = text.slice(start, start + 20000)
      for (const m of body.matchAll(/\b(?:public\s+)?(?:const|static\s+readonly|static\s+final|val)\s+(?:string\s+|String\s+)?(\w+)\s*(?::\s*String\s*)?=\s*"([\w.:/-]+)"/g)) {
        const label = new RegExp(`\\bnew\\w*\\(\\s*${esc(m[1]!)}\\s*,\\s*"([^"]+)"`).exec(body)?.[1]
        out.push({ kind: 'permission', id: `${c[1]}.${m[1]}`, name: m[2]!, file, line: lineOf(text, start + (m.index ?? 0)), ...(label && { detail: label }) })
      }
    }
    out.push(
      ...scan(file, text, 'permission', [
        { re: /\.AddPolicy\(\s*"([^"]+)"/g, name: (m) => m[1], detail: () => 'política' },
        { re: /\bpermissions\s*=\s*[[(]\s*\(\s*['"](\w+)['"]\s*,\s*['"]([^'"]+)['"]/g, name: (m) => m[1], detail: (m) => m[2] }
      ])
    )
    const seen = new Set<string>()
    return out.filter((f) => !seen.has(f.name) && seen.add(f.name))
  },
  renameable: ['permission'],
  citation: (f) => citeByName('permission', f.name)
}
