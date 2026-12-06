import type { BackendFact, FactSource } from '../../core/src/docs/backend-facts'
import { citeByName, CODE, esc, lineOf, scan } from '../../core/src/docs/facts/shared'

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
      // Os nomes de claim (`ClaimTypes`, `PoliticaClaims`) não são permissões.
      if (/claim/i.test(c[1]!)) continue
      const start = (c.index ?? 0) + c[0].length
      // Só a própria classe: as constantes da classe seguinte (de claims, de rotas) não são dela.
      const rest = text.slice(start, start + 20000)
      const next = /\b(?:class|object|enum)\s+\w+/.exec(rest)
      const body = next ? rest.slice(0, next.index) : rest
      for (const m of body.matchAll(/\b(?:public\s+)?(?:const|static\s+readonly|static\s+final|val)\s+(?:string\s+|String\s+)?(\w+)\s*(?::\s*String\s*)?=\s*"([\w.:/-]+)"/g)) {
        // Um prefixo (`Prefixo = "equipe."`) monta permissões, não é uma.
        if (/prefix/i.test(m[1]!) || /[.:/_-]$/.test(m[2]!)) continue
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
