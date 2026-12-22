import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { setPluginDocFolders, setPluginDocTypes, type PluginDocType } from '@vvpost/core/docs'
import { pageStructure } from '@vvpost/core/lint'
import { validatePluginManifest } from '@vvpost/schemas'
import { lintWorkspace } from '../src/main/lint'
import { main, type Io } from '../src/main/cli'

const dirs: string[] = []
afterEach(() => {
  setPluginDocFolders(null)
  setPluginDocTypes(null)
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function folder(prefix: string, files: Record<string, string>): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  dirs.push(dir)
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  return dir
}

const MANUAL: PluginDocType = {
  pluginId: 'kit-teste',
  id: 'manual-usuario',
  title: 'Manual de usuário',
  base: 'plugin:kit-teste/tipos/manual.md',
  rules: 'plugin:kit-teste/tipos/manual.rules.yaml'
}

const TYPE_RULES = `rules:
  numero-a-mao:
    description: Número técnico só por {{> value}}
    message: "{{value}} escrito à mão"
    severity: error
    given: $.numbers[*].text
    then: { function: falsy }
  seguranca:
    message: O manual precisa da seção Segurança
    given: $.sections[*].title
    then: { function: enumeration, functionOptions: { values: [Segurança] } }
`

function plugin(rules = TYPE_RULES, types: PluginDocType[] = [MANUAL]): void {
  const dir = folder('vvpost-plugin-regras-', { 'tipos/manual.md': '## Segurança\n\nLeia antes.\n', 'tipos/manual.rules.yaml': rules })
  setPluginDocFolders(async () => ({ 'kit-teste': dir }))
  setPluginDocTypes(async () => types)
}

async function lint(pages: Record<string, string>, ruleset?: string) {
  const dir = folder('vvpost-ws-', { ...pages, ...(ruleset && { '.vvpost/ruleset.yaml': ruleset }) })
  const result = await lintWorkspace(dir, { noHistory: true })
  return { found: result.findings.filter((f) => !f.code.startsWith('doc-')).map((f) => `${f.code} ${f.file}:${f.line} ${f.message}`), issues: result.issues }
}

describe('a página para as regras do time (page-structure)', () => {
  it('lê cabeçalho, seções com as subseções, citações e números com unidade fora de código e diretiva', () => {
    const page = [
      '---',
      'tipo: Manual-Usuario',
      'status: rascunho',
      '---',
      '# Ybytu {#topo}',
      '',
      'Comprimento de 775 mm e 1.234,5 g; pressão de {{> value ybytu/params.json#pressao_bar}} bar.',
      '',
      '## Uso',
      '',
      'Gire 90° e espere 2 h. Veja `120 mm` no código e [o link](https://x.y/10mm).',
      '',
      '### Detalhe',
      '',
      'Aperto de 3,5 N·m, 12% e o modelo X10mm.',
      '',
      '```',
      '500 mm dentro do bloco',
      '```',
      '',
      '## Fim'
    ].join('\n')
    const s = pageStructure(page)
    expect(s.header).toEqual({ type: 'Manual-Usuario', status: 'rascunho' })
    expect(s.type).toBe('manual-usuario')
    expect(s.docType).toBeUndefined()
    expect(s.sections.map((x) => `${x.level} ${x.title} ${x.id ?? '-'} ${x.line}`)).toEqual(['1 Ybytu topo 5', '2 Uso - 9', '3 Detalhe - 13', '2 Fim - 21'])
    expect(s.sections[1]!.text).toContain('Aperto de 3,5')
    expect(s.sections[2]!.text).not.toContain('Gire')
    expect(s.citations).toEqual([{ directive: 'value', arg: 'ybytu/params.json#pressao_bar', line: 7, section: 'Ybytu' }])
    expect(s.numbers.map((n) => `${n.value} ${n.unit} ${n.line} ${n.section}`)).toEqual([
      '775 mm 7 Ybytu',
      '1234.5 g 7 Ybytu',
      '90 ° 11 Uso',
      '2 h 11 Uso',
      '3.5 N·m 15 Detalhe',
      '12 % 15 Detalhe'
    ])
  })

  it('o type: de um plugin ligado vira docType <plugin>/<id>', () => {
    expect(pageStructure('---\ntype: manual-usuario\n---\n# A\n', [MANUAL]).docType).toBe('kit-teste/manual-usuario')
  })
})

describe('regras sobre páginas (L3)', () => {
  it('o ruleset do time lê as páginas pelo tipo e acusa o número à mão na linha dele', async () => {
    const ruleset = `extends: [[vvpost:recommended, off]]
rules:
  numero-a-mao:
    message: "{{value}}"
    severity: error
    given: "$.docs[?(@.type == 'manual')].numbers[?(@.unit == 'mm')]"
    then: { field: text, function: falsy }
  status-valido:
    given: $.docs[*].header.status
    then: { function: enumeration, functionOptions: { values: [rascunho, publicado] } }
`
    const { found } = await lint(
      {
        'docs/manual.md': '---\ntype: manual\nstatus: pronto\n---\n# Manual\n\nTem 775 mm e 20 g.\n',
        'docs/outra.md': '# Outra\n\nTem 10 mm.\n'
      },
      ruleset
    )
    expect(found).toEqual(['status-valido docs/manual.md:3 "pronto" não é um de "rascunho", "publicado"', 'numero-a-mao docs/manual.md:7 775 mm'])
  })

  it('as regras de um tipo de plugin valem só nas páginas do tipo, com $ sendo a página', async () => {
    plugin()
    const { found, issues } = await lint({
      'docs/manual.md': '---\ntype: manual-usuario\n---\n## Uso\n\nMede 775 mm.\n\n## Segurança\n\nOk.\n',
      'docs/solta.md': '# Solta\n\nMede 10 mm.\n'
    })
    expect(issues).toEqual([])
    expect(found).toEqual([
      'kit-teste/manual-usuario/seguranca docs/manual.md:4 O manual precisa da seção Segurança',
      'kit-teste/manual-usuario/numero-a-mao docs/manual.md:6 775 mm escrito à mão'
    ])
  })

  it('sem página do tipo, as regras dele nem são lidas', async () => {
    plugin('isto: [não é ruleset')
    const { found, issues } = await lint({ 'docs/solta.md': '# Solta\n\nMede 10 mm.\n' })
    expect(found).toEqual([])
    expect(issues).toEqual([])
  })

  it('o time desliga ou rebaixa uma regra do tipo pelo nome', async () => {
    plugin()
    const page = { 'docs/manual.md': '---\ntype: manual-usuario\n---\n## Segurança\n\nMede 775 mm.\n' }
    const off = await lint(page, "extends: vvpost:recommended\nrules:\n  kit-teste/manual-usuario/numero-a-mao: off\n")
    expect(off.found).toEqual([])
    expect(off.issues).toEqual([])
    const { findings } = await lintWorkspace(folder('vvpost-ws-', { ...page, '.vvpost/ruleset.yaml': 'rules:\n  kit-teste/manual-usuario/numero-a-mao: warn\n' }), { noHistory: true })
    expect(findings.find((f) => f.code === 'kit-teste/manual-usuario/numero-a-mao')?.severity).toBe('warn')
  })

  it('extends e overrides nas regras do tipo ficam de fora com aviso', async () => {
    plugin(`extends: vvpost:all\noverrides: []\n${TYPE_RULES}`)
    const { issues } = await lint({ 'docs/manual.md': '---\ntype: manual-usuario\n---\n## Segurança\n\nOk.\n' })
    expect(issues).toEqual([
      'plugin:kit-teste/tipos/manual.rules.yaml: "extends" não vale nas regras de um tipo de documento (só rules e aliases); ignorado',
      'plugin:kit-teste/tipos/manual.rules.yaml: "overrides" não vale nas regras de um tipo de documento (só rules e aliases); ignorado'
    ])
  })

  it('vvpost docs types lista as regras do tipo pelo nome do achado', async () => {
    plugin()
    const dir = folder('vvpost-ws-', {})
    let stdout = ''
    const io: Io = { stdout: (x) => (stdout += x), stderr: () => {}, env: { VVPOST_LOCALE: 'pt-BR', VVPOST_NO_PLUGINS: '1' }, cwd: dir, isTTY: false, appDir: dir }
    expect(await main(['docs', 'types', '--workspace', dir, '--json', '-'], io)).toBe(0)
    const [type] = JSON.parse(stdout).types
    expect(type.rulesFile).toBe('plugin:kit-teste/tipos/manual.rules.yaml')
    expect(type.rules).toEqual([
      { name: 'kit-teste/manual-usuario/numero-a-mao', description: 'Número técnico só por {{> value}}' },
      { name: 'kit-teste/manual-usuario/seguranca', description: 'O manual precisa da seção Segurança' }
    ])
  })

  it('o manifesto: rules do tipo é um ruleset dentro da pasta de docFiles', () => {
    const manifest = (rules: string) => ({
      id: 'kit-teste',
      name: 'Kit',
      version: '1.0.0',
      main: 'index.js',
      apiVersion: 1,
      contributes: { docFiles: { folder: 'docs' }, docTypes: [{ id: 'manual-usuario', title: 'Manual', base: 'tipos/manual.md', rules }] }
    })
    expect(validatePluginManifest(manifest('tipos/manual.rules.yaml')).ok).toBe(true)
    expect(validatePluginManifest(manifest('tipos/manual.txt')).ok).toBe(false)
    expect(validatePluginManifest(manifest('../fora.yaml')).ok).toBe(false)
  })
})
