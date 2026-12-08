import type { DriftItem } from '../architecture'
import type { BackendFact } from '../backend-facts'
import { codeWhere } from './where'

// O extrator (os fatos flag e flag-value) fica nos plugins oficiais: packages/extractors/src/flags.ts. Aqui, o modelo
// que junta a leitura no código com o valor por ambiente, o {{> flags}} e o lint code-flag-unread.

export interface FeatureFlag {
  name: string
  /** Como o código lê: a seção da configuração, o SDK (OpenFeature, LaunchDarkly...), a variável de ambiente. */
  via: string[]
  /** Onde o código lê (vazio: só a configuração tem). */
  reads: { file: string; line: number }[]
  /** Ambiente → ligada, desligada, condicional ou o número. */
  values: Record<string, string>
  /** Onde a configuração dá o valor. */
  declared: { env: string; file: string; line: number }[]
}

/** As flags do código e da configuração, pelo nome (sem diferença de maiúsculas). */
export function flagsModel(facts: readonly Pick<BackendFact, 'kind' | 'name' | 'detail' | 'file' | 'line' | 'attributes'>[]): FeatureFlag[] {
  const byName = new Map<string, FeatureFlag>()
  const get = (name: string) => {
    const k = name.toLowerCase()
    let f = byName.get(k)
    if (!f) byName.set(k, (f = { name, via: [], reads: [], values: {}, declared: [] }))
    return f
  }
  for (const f of facts) {
    if (f.kind !== 'flag') continue
    const flag = get(f.name)
    flag.name = f.name
    if (f.detail && !flag.via.includes(f.detail)) flag.via.push(f.detail)
    flag.reads.push({ file: f.file, line: f.line })
  }
  for (const f of facts) {
    if (f.kind !== 'flag-value') continue
    const a = f.attributes ?? {}
    const at = f.name.lastIndexOf('@')
    const name = typeof a['flag'] === 'string' ? a['flag'] : f.name.slice(0, at)
    const env = typeof a['env'] === 'string' ? a['env'] : f.name.slice(at + 1)
    const value = typeof a['value'] === 'string' ? a['value'] : (f.detail ?? '')
    const flag = get(name)
    flag.values[env] = value
    flag.declared.push({ env, file: f.file, line: f.line })
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/** Os ambientes das colunas: o padrão primeiro, os outros em ordem. */
export function flagEnvironments(model: readonly FeatureFlag[]): string[] {
  const envs = [...new Set(model.flatMap((f) => Object.keys(f.values)))]
  return envs.sort((a, b) => (a === 'padrão' ? -1 : b === 'padrão' ? 1 : a.localeCompare(b)))
}

const cell = (s: string) => s.replace(/\|/g, '\\|')

/**
 * `{{> flags [prefixo]}}`: uma linha por flag, com como o código lê, o valor em cada ambiente (o que a configuração não
 * diz fica —) e onde o código a lê. '' sem nenhuma flag.
 */
export function renderFlagsMarkdown(model: readonly FeatureFlag[], prefix = ''): string {
  const rows = model.filter((f) => !prefix || f.name.toLowerCase().startsWith(prefix.toLowerCase()))
  if (!rows.length) return ''
  const envs = flagEnvironments(rows).slice(0, 8)
  return [
    `| Flag | Lida por |${envs.map((e) => ` ${cell(e)} |`).join('')} Onde |`,
    `| --- | --- |${envs.map(() => ' :-: |').join('')} --- |`,
    ...rows.map((f) => {
      const where = f.reads[0] ? codeWhere(f.reads[0].file, f.reads[0].line) : f.declared[0] ? codeWhere(f.declared[0].file, f.declared[0].line) : undefined
      return `| \`${cell(f.name)}\` | ${f.via.length ? cell(f.via.join(', ')) : 'só a configuração'} |${envs.map((e) => ` ${cell(f.values[e] ?? '—')} |`).join('')} ${where ?? '—'} |`
    })
  ].join('\n')
}

/** A flag que a configuração dá e o código não lê mais (code-flag-unread). */
export function flagsDrift(model: readonly FeatureFlag[], fromWs: (file: string) => string): DriftItem[] {
  return model
    .filter((f) => !f.reads.length && f.declared.length)
    .map((f) => ({
      code: 'code-flag-unread' as const,
      message: `flag ${f.name} configurada (${f.declared.map((d) => `${d.env}: ${f.values[d.env]}`).join(', ')}) e o código não a lê`,
      hint: 'Tire a flag da configuração (a funcionalidade já está no código para todos ou saiu), ou leia-a no código.',
      file: fromWs(f.declared[0]!.file),
      line: f.declared[0]!.line,
      label: f.name
    }))
}
