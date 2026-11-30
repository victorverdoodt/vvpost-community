import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { isValidElement, type ReactElement } from 'react'
import { describe, expect, it } from 'vitest'
import { catalogKey, placeholders, RENDERER, scan } from '../scripts/i18n-scan.mjs'
import { localeOf, resolveLocale } from '@shared/locale'
import { locale, setLocale, t, tr, type Catalog, type Message } from '../src/renderer/src/i18n'

/**
 * Localização da interface (plano no vvpost-enterprise): todo t('…') do renderer tem inglês, o
 * catálogo não guarda sobras e os arquivos já traduzidos não voltam a ter texto solto.
 */

/**
 * Arquivos que ainda têm texto de interface fora do t(): cada etapa da localização tira os seus.
 * Arquivo que sai daqui não pode voltar a ter texto solto (o teste falha); arquivo daqui sem
 * texto solto também falha, para a lista só encolher. Texto que não é para pessoas (HTML gerado,
 * código, unidade) leva `// i18n-ignore` na linha.
 */
const PENDING = new Set([
  'app/workspace/Explorer.tsx',
  'app/workspace/NewItemDialog.tsx',
  'app/workspace/docs.ts',
  'app/workspace/editors/BrandTab.tsx',
  'app/workspace/editors/DiagramTab.tsx',
  'app/workspace/editors/EndpointTab.tsx',
  'app/workspace/editors/MarkdownTab.tsx',
  'app/workspace/explorer-menus.ts',
  'design-system/response/ResponseBody.tsx',
  'main.tsx',
  'modules/connectors/AiReview.tsx',
  'modules/connectors/ConnectorsModule.tsx',
  'modules/connectors/LintPanel.tsx',
  'modules/connectors/editor/ConnectorEditor.tsx',
  'modules/connectors/editor/EndpointSchemaEditor.tsx',
  'modules/connectors/editor/OAuth2Fields.tsx',
  'modules/connectors/editor/ScenarioEditor.tsx',
  'modules/connectors/editor/fields.tsx',
  'modules/connectors/menus.tsx',
  'modules/docs/DocsEditor.tsx',
  'modules/docs/DocsModule.tsx',
  'modules/docs/DocsOutline.tsx',
  'modules/docs/DocsViewer.tsx',
  'modules/docs/MarkdownToolbar.tsx',
  'modules/docs/MarkdownView.tsx',
  'modules/docs/PublishDialog.tsx',
  'modules/docs/diagram/DiagramStudio.tsx',
  'modules/docs/diagram/blocks.ts',
  'modules/docs/diagram/monaco-mermaid.ts',
  'modules/docs/directives.ts',
  'modules/docs/markdown-format.ts',
  'modules/docs/monaco-docs.ts',
  'modules/docs/monaco-inline.ts',
  'modules/docs/open.ts',
  'modules/docs/references.ts',
  'modules/extensions/ExtensionsModule.tsx',
  'modules/flow-studio/DataPicker.tsx',
  'modules/flow-studio/EndpointPalette.tsx',
  'modules/flow-studio/FlowStudioModule.tsx',
  'modules/flow-studio/Inspector.tsx',
  'modules/flow-studio/PluginFields.tsx',
  'modules/flow-studio/PythonEditor.tsx',
  'modules/flow-studio/TemplateInput.tsx',
  'modules/flow-studio/model.ts',
  'modules/flow-studio/nodes.tsx',
  'modules/git/ConflictView.tsx',
  'modules/git/DiffView.tsx',
  'modules/git/GitModule.tsx',
  'modules/git/SecretsWizard.tsx',
  'modules/history/HistoryModule.tsx',
  'modules/history/HistorySettings.tsx',
  'modules/mcp/McpModule.tsx',
  'modules/quick-request/CompareDialog.tsx',
  'modules/quick-request/FormBodyEditor.tsx',
  'modules/quick-request/GraphqlBodyEditor.tsx',
  'modules/quick-request/PluginRequestForm.tsx',
  'modules/quick-request/QuickContext.tsx',
  'modules/quick-request/QuickInspector.tsx',
  'modules/quick-request/QuickRequestModule.tsx',
  'modules/quick-request/RealtimePanel.tsx',
  'modules/quick-request/RequestEditor.tsx',
  'modules/quick-request/draft.ts',
  'modules/quick-request/graphql.ts',
  'modules/quick-request/menus.tsx',
  'modules/secrets/SecretsModule.tsx',
  'modules/secrets/VariableForm.tsx',
  'modules/tests/FlowDetail.tsx',
  'modules/tests/Hints.tsx',
  'modules/tests/RemoteRun.tsx',
  'modules/tests/ScenarioDetail.tsx',
  'modules/tests/TestsModule.tsx',
  'modules/webhooks/TunnelControls.tsx',
  'modules/webhooks/WebhooksModule.tsx',
  'panels/ImportExportPanel.tsx',
  'panels/import-export/ArchiveViews.tsx',
  'panels/import-export/ExportView.tsx',
  'panels/import-export/ImportInspector.tsx',
  'panels/import-export/ImportTree.tsx',
  'panels/import-export/ImportView.tsx',
  'panels/import-export/model.ts',
])

interface Key { at: string; key: string; ctx?: string; plural?: string; vars: string[]; dynamic?: boolean }
interface Loose { file: string; at: string; text: string }
const { keys, loose } = scan() as { keys: Key[]; loose: Loose[] }

const AREAS = join(RENDERER, 'i18n/en')
const areas: Record<string, Catalog> = {}
for (const f of readdirSync(AREAS).filter((f) => f.endsWith('.ts') && f !== 'index.ts')) {
  areas[f] = ((await import(join(AREAS, f))) as { default: Catalog }).default
}
const en: Catalog = ((await import(join(AREAS, 'index.ts'))) as { default: Catalog }).default

const same = (a: string[], b: string[]) => [...new Set(a)].sort().join() === [...new Set(b)].sort().join()

describe('catálogo inglês', () => {
  it('toda chave é um literal', () => {
    expect(keys.filter((k) => k.dynamic).map((k) => k.at)).toEqual([])
  })

  it('toda chave do código tem inglês, com o plural quando o código pede', () => {
    const missing = keys.filter((k) => en[catalogKey(k)] === undefined).map((k) => `${k.at}  ${catalogKey(k)}`)
    expect(missing).toEqual([])
    const shape = keys
      .filter((k) => typeof en[catalogKey(k)] !== (k.plural ? 'object' : 'string'))
      .map((k) => `${k.at}  ${catalogKey(k)}: ${k.plural ? 'falta { one, other }' : 'plural sem plural no código'}`)
    expect(shape).toEqual([])
  })

  it('nenhuma tradução sobrando', () => {
    const used = new Set(keys.map(catalogKey))
    expect(Object.keys(en).filter((k) => !used.has(k))).toEqual([])
  })

  it('uma chave fica num arquivo só', () => {
    const seen = new Map<string, string>()
    const dup: string[] = []
    for (const [file, msgs] of Object.entries(areas))
      for (const k of Object.keys(msgs)) {
        if (seen.has(k)) dup.push(`${k} (${seen.get(k)} e ${file})`)
        seen.set(k, file)
      }
    expect(dup).toEqual([])
  })

  it('o inglês usa as mesmas variáveis do português', () => {
    const bad: string[] = []
    for (const k of keys) {
      const msg: Message | undefined = en[catalogKey(k)]
      if (msg === undefined) continue
      const ptOne = placeholders(k.key) as string[]
      if (typeof msg === 'string') {
        if (!same(ptOne, placeholders(msg))) bad.push(`${k.at}  ${k.key} → ${msg}`)
        continue
      }
      // No singular o número pode sumir ("Um arquivo" / "One file").
      const noN = (v: string[]) => v.filter((x) => x !== 'n')
      if (!same(noN(ptOne), noN(placeholders(msg.one)))) bad.push(`${k.at}  ${k.key} → ${msg.one}`)
      if (k.plural && !same(placeholders(k.plural), placeholders(msg.other))) bad.push(`${k.at}  ${k.plural} → ${msg.other}`)
    }
    expect(bad).toEqual([])
  })
})

describe('texto fora do t()', () => {
  it('os arquivos já traduzidos não têm texto de interface solto', () => {
    const rel = (f: string) => f.replace('src/renderer/src/', '')
    expect(loose.filter((l) => !PENDING.has(rel(l.file))).map((l) => `${l.at}  ${l.text}`)).toEqual([])
  })

  it('a lista de pendentes só encolhe', () => {
    const withText = new Set(loose.map((l) => l.file.replace('src/renderer/src/', '')))
    expect([...PENDING].filter((f) => !withText.has(f))).toEqual([])
  })
})

describe('t()', () => {
  const catalog: Catalog = {
    Abrir: 'Open',
    'arquivo|Abrir': 'Open file',
    'Abrir {nome}': 'Open {nome}',
    '{n} arquivo': { one: '{n} file', other: '{n} files' },
    'Liga com {flag}': 'Turn on with {flag}'
  }

  it('em português devolve a chave, com as variáveis e o plural', () => {
    setLocale('pt-BR', catalog)
    expect(locale()).toBe('pt-BR')
    expect(t('Abrir')).toBe('Abrir')
    expect(t('Abrir {nome}', { nome: 'x' })).toBe('Abrir x')
    expect(t('{n} arquivo', { n: 1, plural: '{n} arquivos' })).toBe('1 arquivo')
    expect(t('{n} arquivo', { n: 3, plural: '{n} arquivos' })).toBe('3 arquivos')
  })

  it('em inglês usa o catálogo, o contexto e o plural; sem tradução, cai no português', () => {
    setLocale('en', catalog)
    try {
      expect(t('Abrir')).toBe('Open')
      expect(t('Abrir', { ctx: 'arquivo' })).toBe('Open file')
      expect(t('Abrir {nome}', { nome: 'x' })).toBe('Open x')
      expect(t('{n} arquivo', { n: 1, plural: '{n} arquivos' })).toBe('1 file')
      expect(t('{n} arquivo', { n: 0, plural: '{n} arquivos' })).toBe('0 files')
      expect(t('Sem tradução')).toBe('Sem tradução')
      const node = tr('Liga com {flag}', { flag: 'x' }) as ReactElement<{ children: unknown[] }>
      expect(isValidElement(node)).toBe(true)
      expect(node.props.children).toEqual(['Turn on with ', 'x'])
    } finally {
      setLocale('pt-BR', null)
    }
  })
})

describe('idioma', () => {
  it('pt* vira pt-BR e o resto vira inglês', () => {
    expect(localeOf('pt')).toBe('pt-BR')
    expect(localeOf('pt-PT')).toBe('pt-BR')
    expect(localeOf('pt_BR')).toBe('pt-BR')
    expect(localeOf('en-US')).toBe('en')
    expect(localeOf('es-ES')).toBe('en')
    expect(localeOf('')).toBeNull()
  })

  it('a escolha ganha da variável, que ganha do sistema', () => {
    expect(resolveLocale('en', 'pt-BR', ['pt-BR'], true)).toBe('en')
    expect(resolveLocale('system', 'pt-BR', ['en-US'], true)).toBe('pt-BR')
    expect(resolveLocale(undefined, undefined, ['pt-BR', 'en-US'], true)).toBe('pt-BR')
    expect(resolveLocale('system', undefined, ['de-DE'], true)).toBe('en')
    expect(resolveLocale('system', undefined, [], true)).toBe('en')
  })

  it('enquanto o inglês não cobre tudo, o sistema não leva ao inglês; a escolha e a variável levam', () => {
    expect(resolveLocale('system', undefined, ['en-US'], false)).toBe('pt-BR')
    expect(resolveLocale('system', 'en', ['pt-BR'], false)).toBe('en')
    expect(resolveLocale('en', undefined, ['pt-BR'], false)).toBe('en')
  })
})
