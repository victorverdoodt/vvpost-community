import type { BackendFact, FactSource } from '../../core/src/docs/backend-facts'
import { C_LIKE, citeByName, CODE, lineOf, withoutComments } from '../../core/src/docs/facts/shared'
import { ENV_FILE } from './ecosystems'

/**
 * Feature flags. Dois fatos: a flag que o código lê (`flag`, citável: `flag:Atividade`) e o valor dela num ambiente
 * (`flag-value`, `Atividade@Production`, interno: o {{> flags}} monta a coluna de cada ambiente e o lint
 * `code-flag-unread` acusa a flag configurada que o código não lê mais).
 *
 * O código lê uma flag pela seção de configuração das flags (`cfg.GetValue<bool>("Funcionalidades:Marcadores")`,
 * `FeatureManagement:X`, `features.x`), pelo `IFeatureManager`/`[FeatureGate]` do .NET, pelos SDKs (OpenFeature,
 * LaunchDarkly, Unleash, GrowthBook, Flagsmith, Django Waffle, FF4j) e pelas variáveis `FEATURE_X`, `FF_X`, `ENABLE_X`.
 * O valor vem do appsettings.<Ambiente>.json, do application-<perfil>.yml/properties, do .env.<ambiente> e do
 * environment do compose e do Kubernetes. Só ligado, desligado, condicional ou um número: nenhum outro valor sai.
 */

/** A seção de configuração das flags. */
const SECTION = /^(?:feature[-_]?(?:s|flags?|toggles?|management)|funcionalidades|flags|toggles)$/i
const SECTION_SRC = '(?:Feature(?:s|Flags?|Toggles?|Management)|feature[-_.]?(?:s|flags?|toggles?)|Funcionalidades|funcionalidades|Flags|flags|Toggles|toggles)'
/** A variável de ambiente de uma flag. */
const ENV_FLAG = /^(?:FEATURE|FEATURES|FF|FLAG|ENABLE|FEATURE_FLAG)_[A-Z0-9_]+$/

const PROVIDERS: [RegExp, string][] = [
  [/IFeatureManager|IVariantFeatureManager|FeatureGate|Microsoft\.FeatureManagement/, 'FeatureManagement'],
  [/OpenFeature|openfeature/, 'OpenFeature'],
  [/LaunchDarkly|launchdarkly|ldclient|LDClient|ld-client/, 'LaunchDarkly'],
  [/[uU]nleash/, 'Unleash'],
  [/GrowthBook|growthbook/, 'GrowthBook'],
  [/[fF]lagsmith/, 'Flagsmith'],
  [/\bwaffle\b/, 'Django Waffle'],
  [/\bff4j\b|FF4j/, 'FF4j']
]

/** As chamadas dos SDKs: `need` é o SDK que o arquivo tem de usar (o nome da chamada é comum demais sem ele). */
const SDK_CALLS: { re: RegExp; need?: string; by?: string }[] = [
  // OpenFeature: client.getBooleanValue('x', false), GetBooleanValueAsync("x"), client.BooleanValue(ctx, "x", ...).
  { re: /\b[gG]et(?:Boolean|String|Number|Integer|Double|Float|Object)(?:Value|Details)(?:Async)?\(\s*['"]([^'"\n]+)['"]/g, need: 'OpenFeature' },
  { re: /\.(?:Boolean|String|Int|Float|Object)Value(?:Details)?\(\s*\w+\s*,\s*"([^"\n]+)"/g, need: 'OpenFeature' },
  { re: /\b(?:variation|variationDetail|boolVariation|stringVariation|numberVariation|intVariation|doubleVariation|jsonVariation|bool_variation|BoolVariation|StringVariation|IntVariation|Float64Variation|JSONVariation)\(\s*['"]([^'"\n]+)['"]/g, need: 'LaunchDarkly' },
  // Unleash, IFeatureManager (IsEnabledAsync("X")) e os outros: o provedor é o do arquivo.
  { re: /\b(?:isEnabled|is_enabled|IsEnabled|IsEnabledAsync|getVariant|get_variant|GetVariantAsync)\(\s*['"]([^'"\n]+)['"]/g },
  { re: /\bIsEnabledAsync\(\s*nameof\(\s*(?:[\w.]+\.)?(\w+)\s*\)/g, need: 'FeatureManagement' },
  { re: /\b(?:isOn|isOff|is_on|is_off|IsOn|IsOff|getFeatureValue|evalFeature|eval_feature)\(\s*['"]([^'"\n]+)['"]/g, need: 'GrowthBook' },
  { re: /\b(?:hasFeature|has_feature|isFeatureEnabled|is_feature_enabled)\(\s*['"]([^'"\n]+)['"]/g, need: 'Flagsmith' },
  { re: /\b(?:flag_is_active|switch_is_active|sample_is_active)\(\s*(?:\w+\s*,\s*)?['"]([^'"\n]+)['"]/g, by: 'Django Waffle' },
  { re: /@waffle_(?:flag|switch)\(\s*['"]([^'"\n]+)['"]/g, by: 'Django Waffle' },
  { re: /\bff4j\.check\(\s*"([^"\n]+)"/g, by: 'FF4j' }
]

/** As flags que o código lê. */
function codeFlags(file: string, raw: string): BackendFact[] {
  const text = C_LIKE.test(file) ? withoutComments(raw) : raw
  const provider = PROVIDERS.find(([re]) => re.test(text))?.[1]
  const out: BackendFact[] = []
  const seen = new Set<string>()
  const add = (name: string | undefined, index: number, detail: string) => {
    if (!name || seen.has(name)) return
    seen.add(name)
    out.push({ kind: 'flag', name, file, line: lineOf(text, index), detail })
  }
  // A chave da seção das flags numa string: "Funcionalidades:Marcadores", "FeatureManagement:Beta", "${features.beta:false}".
  const key = new RegExp(`["'](?:\\$\\{)?(${SECTION_SRC})(:|__|\\.)([A-Za-z][\\w-]*)(?:\\.enabled)?(?::[^}"']*)?\\}?["']`, 'g')
  for (const m of text.matchAll(key)) add(m[3], m.index ?? 0, `configuração ${m[1]}${m[2]}${m[3]}`)
  if (/FeatureGate/.test(text)) {
    for (const m of text.matchAll(/\[FeatureGate\(\s*(?:"([^"]+)"|nameof\(\s*(?:[\w.]+\.)?(\w+)\s*\))/g)) add(m[1] ?? m[2], m.index ?? 0, 'FeatureManagement · [FeatureGate]')
    for (const m of text.matchAll(/\.WithFeatureGate\(\s*"([^"]+)"/g)) add(m[1], m.index ?? 0, 'FeatureManagement · FeatureGate')
  }
  for (const { re, need, by } of SDK_CALLS) {
    if (need && provider !== need) continue
    const who = by ?? need ?? provider
    if (!who) continue
    for (const m of text.matchAll(re)) add(m[1], m.index ?? 0, who)
  }
  // As variáveis de ambiente de flag.
  for (const m of text.matchAll(/\b(?:process\.env\.|process\.env\[\s*['"]|os\.environ(?:\.get)?[[(]\s*['"]|os\.getenv\(\s*['"]|os\.Getenv\(\s*"|System\.getenv\(\s*"|ENV\[\s*['"]|ENV\.fetch\(\s*['"]|getenv\(\s*['"]|GetEnvironmentVariable\(\s*")([A-Z][A-Z0-9_]+)/g)) {
    if (ENV_FLAG.test(m[1]!)) add(m[1], m.index ?? 0, 'variável de ambiente')
  }
  return out
}

/** ligado, desligado, condicional ou o número; undefined para o resto (que não é flag ou pode ser segredo). */
function flagValue(v: unknown): string | undefined {
  if (typeof v === 'boolean') return v ? 'ligada' : 'desligada'
  if (typeof v === 'number') return String(v)
  if (typeof v === 'string') {
    const s = v.trim().replace(/^['"]|['"]$/g, '').toLowerCase()
    if (/^(true|on|yes|enabled|1)$/.test(s)) return 'ligada'
    if (/^(false|off|no|disabled|0)$/.test(s)) return 'desligada'
    if (/^\d+(\.\d+)?%?$/.test(s)) return s
    return undefined
  }
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    if ('EnabledFor' in o || 'enabled_for' in o || 'Variants' in o) return 'condicional'
    if ('Enabled' in o || 'enabled' in o) return flagValue(o['Enabled'] ?? o['enabled'])
  }
  return undefined
}

/** O ambiente pelo nome do arquivo: appsettings.Production.json, application-prod.yml, .env.staging, docker-compose.prod.yml. */
function envOf(file: string): string {
  const base = file.slice(file.lastIndexOf('/') + 1)
  const m = /^appsettings\.([\w-]+)\.json$/i.exec(base) ?? /^application-([\w-]+)\.(?:ya?ml|properties)$/i.exec(base) ?? /^\.env\.([\w-]+)$/i.exec(base) ?? /^(?:docker-)?compose[.-]([\w-]+)\.ya?ml$/i.exec(base)
  if (m) return m[1]!
  if (/^(?:docker-)?compose\.ya?ml$/i.test(base)) return 'compose'
  return 'padrão'
}

const valueFact = (flag: string, env: string, value: string, file: string, line: number): BackendFact => ({
  kind: 'flag-value',
  name: `${flag}@${env}`,
  file,
  line,
  detail: value,
  attributes: { flag, env, value }
})

/** Os valores das flags num appsettings*.json: as chaves das seções de flags. */
function jsonValues(file: string, text: string): BackendFact[] {
  let json: unknown
  try {
    json = JSON.parse(text.replace(/^﻿/, '').replace(/^\s*\/\/.*$/gm, ''))
  } catch {
    return []
  }
  if (!json || typeof json !== 'object') return []
  const env = envOf(file)
  const out: BackendFact[] = []
  for (const [section, body] of Object.entries(json as Record<string, unknown>)) {
    if (!SECTION.test(section) || !body || typeof body !== 'object') continue
    const from = text.indexOf(`"${section}"`)
    for (const [flag, v] of Object.entries(body as Record<string, unknown>)) {
      const value = flagValue(v)
      if (!value) continue
      const at = text.indexOf(`"${flag}"`, Math.max(0, from))
      out.push(valueFact(flag, env, value, file, lineOf(text, Math.max(0, at))))
    }
  }
  return out
}

/** Os valores das flags num .properties, YAML do Spring, .env, compose ou manifesto do Kubernetes. */
function textValues(file: string, text: string): BackendFact[] {
  const env = envOf(file)
  const out: BackendFact[] = []
  const push = (flag: string, raw: string, index: number) => {
    const value = flagValue(raw)
    if (value && !out.some((f) => f.name === `${flag}@${env}`)) out.push(valueFact(flag, env, value, file, lineOf(text, index)))
  }
  // features.beta=true, Funcionalidades__Atividade: "true", FEATURE_BETA=1, - name: FEATURE_BETA \n value: "true"
  const pair = new RegExp(`^[\\t -]*(?:export\\s+)?["']?(?:${SECTION_SRC}(?:\\.|__|:)([A-Za-z][\\w-]*?)(?:\\.enabled)?|([A-Z][A-Z0-9_]+))["']?\\s*[=:]\\s*([^\\n#]+)$`, 'gm')
  for (const m of text.matchAll(pair)) {
    if (m[2] && !ENV_FLAG.test(m[2])) continue
    push(m[1] ?? m[2]!, m[3]!, m.index ?? 0)
  }
  for (const m of text.matchAll(/^\s*-\s*name\s*:\s*['"]?([\w.-]+)['"]?\s*\n\s*value\s*:\s*([^\n#]+)$/gm)) {
    const k = new RegExp(`^${SECTION_SRC}(?:__|\\.)([A-Za-z][\\w-]*)$`).exec(m[1]!)
    if (k) push(k[1]!, m[2]!, m.index ?? 0)
    else if (ENV_FLAG.test(m[1]!)) push(m[1]!, m[2]!, m.index ?? 0)
  }
  // YAML do Spring aninhado: features:\n  beta: true
  if (/\.ya?ml$/i.test(file)) {
    for (const s of text.matchAll(/^([\w-]+)\s*:\s*\n((?:[ \t]+[^\n]*\n?)+)/gm)) {
      if (!SECTION.test(s[1]!)) continue
      const start = (s.index ?? 0) + s[0].indexOf('\n') + 1
      const indent = /^[ \t]+/.exec(s[2]!)![0].length
      for (const c of s[2]!.matchAll(/^([ \t]+)([A-Za-z][\w-]*)[ \t]*:[ \t]*([^\n#]*)$/gm)) {
        if (c[1]!.length !== indent) continue
        const value = c[3]!.trim() ? c[3]! : /^\s+enabled\s*:\s*(\S+)/m.exec(s[2]!.slice((c.index ?? 0) + c[0].length))?.[1]
        if (value) push(c[2]!, value, start + (c.index ?? 0))
      }
    }
  }
  return out
}

const SETTINGS = /(^|\/)appsettings[^/]*\.json$/i
const TEXT_SETTINGS = /(^|\/)application[^/]*\.properties$|\.ya?ml$/i

export const flagsSource: FactSource = {
  id: 'flags',
  kinds: ['flag', 'flag-value'],
  matches: (file) => CODE.test(file) || SETTINGS.test(file) || TEXT_SETTINGS.test(file) || ENV_FILE.test(file),
  facts(file, text) {
    if (SETTINGS.test(file)) return jsonValues(file, text)
    if (CODE.test(file)) return /[Ff]eature|[Ff]lag|[Ff]uncionalidades|[Tt]oggle|ariation|[Uu]nleash|ENABLE_|FF_|waffle|ff4j|isOn\(/.test(text) ? codeFlags(file, text) : []
    // Os YAML do Kubernetes e do compose só com uma flag no texto.
    if (!/[Ff]eature|[Ff]uncionalidades|[Ff]lags?\b|[Tt]oggles|FEATURE|FF_|ENABLE_|FLAG_/.test(text)) return []
    return textValues(file, text)
  },
  renameable: ['flag'],
  // A flag da seção também aparece com a seção (`Funcionalidades:Marcadores`, `Funcionalidades__Marcadores`).
  citation: (f) => (f.kind === 'flag' ? citeByName('flag', f.name) : undefined)
}
