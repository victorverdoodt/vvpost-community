import { t } from '../i18n'

/**
 * As regras de um tipo de documento de plugin (contributes.docTypes[].rules): um ruleset no formato de sempre em que `$`
 * é a página do tipo. `given: $.numbers[*]` vira `$.docs[?(@.docType == '<plugin>/<id>')].numbers[*]`, então a regra só
 * olha as páginas com `type:` daquele tipo. O nome ganha o tipo na frente (`<plugin>/<id>/<regra>`), para não colidir
 * com as do VVPost nem com as de outro tipo, e é por ele que o ruleset do time troca a severidade ou desliga.
 *
 * O arquivo só traz `rules` (e `aliases`, com o mesmo `$`): `extends` e `overrides` ficam de fora, com aviso; o time é
 * quem decide onde a regra vale.
 */
export function scopeTypeRuleset(data: unknown, typeName: string, origin: string): { data: Record<string, unknown>; issues: string[] } {
  const issues: string[] = []
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return { data: {}, issues: [t('{origin}: as regras do tipo precisam ser um objeto (rules)', { origin })] }
  }
  const src = data as Record<string, unknown>
  for (const key of Object.keys(src)) {
    if (key === 'rules' || key === 'aliases' || key === 'description' || key === 'documentationUrl') continue
    issues.push(t('{origin}: "{key}" não vale nas regras de um tipo de documento (só rules e aliases); ignorado', { origin, key }))
  }
  const page = `$.docs[?(@.docType == '${typeName.replace(/'/g, "\\'")}')]`
  const scope = (given: unknown): unknown => {
    if (typeof given === 'string') return given.startsWith('$') ? page + given.slice(1) : given
    return Array.isArray(given) ? given.map(scope) : given
  }
  const out: Record<string, unknown> = {}
  if (src['aliases'] && typeof src['aliases'] === 'object' && !Array.isArray(src['aliases'])) {
    out['aliases'] = Object.fromEntries(Object.entries(src['aliases'] as Record<string, unknown>).map(([k, v]) => [k, scope(v)]))
  }
  if (src['rules'] !== undefined) {
    if (typeof src['rules'] !== 'object' || src['rules'] === null || Array.isArray(src['rules'])) {
      issues.push(`${origin}: ${t('rules precisa ser um objeto { nome: regra }')}`)
    } else {
      out['rules'] = Object.fromEntries(
        Object.entries(src['rules'] as Record<string, unknown>).map(([name, def]) => {
          const rule = typeof def === 'object' && def !== null && !Array.isArray(def) ? { ...(def as Record<string, unknown>) } : def
          if (rule && typeof rule === 'object' && 'given' in rule) (rule as Record<string, unknown>)['given'] = scope((rule as Record<string, unknown>)['given'])
          return [`${typeName}/${name}`, rule]
        })
      )
    }
  }
  return { data: out, issues }
}
