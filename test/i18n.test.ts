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
const PENDING = new Set<string>([])

interface Key { at: string; key: string; ctx?: string; plural?: string; vars: string[]; dynamic?: boolean }
interface Loose { file: string; at: string; text: string }
const { keys, loose } = scan() as { keys: Key[]; loose: Loose[] }

const AREAS = join(RENDERER, 'i18n/en')
const areas: Record<string, Catalog> = {}
for (const f of readdirSync(AREAS).filter((f) => f.endsWith('.ts') && f !== 'index.ts')) {
  areas[f] = ((await import(join(AREAS, f))) as { default: Catalog }).default
}
const en: Catalog = ((await import(join(AREAS, 'index.ts'))) as { default: Catalog }).default

/**
 * O processo main (diálogos, avisos e erros que chegam à interface) tem o catálogo dele, em
 * src/main/i18n/en.ts. O MCP fica em português (decisão do plano), e o agente próprio (src/main/agent) também: o texto
 * dele é para o modelo, não para a interface.
 */
const MAIN = join(RENDERER, '../../main')
const MAIN_SKIP = /^src\/main\/(mcp|agent)\//
const MAIN_PENDING = new Set<string>([])
const mainScan = scan(MAIN) as { keys: Key[]; loose: Loose[] }
const mainKeys = mainScan.keys.filter((k) => !MAIN_SKIP.test(k.at))
const mainLoose = mainScan.loose.filter((l) => !MAIN_SKIP.test(l.file))
const mainEn: Catalog = ((await import(join(MAIN, 'i18n/en.ts'))) as { default: Catalog }).default

const same = (a: string[], b: string[]) => [...new Set(a)].sort().join() === [...new Set(b)].sort().join()

function catalogChecks(keys: Key[], en: Catalog, areas: Record<string, Catalog>) {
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
}

/**
 * O motor (@vvpost/core) tem o catálogo dele, em packages/core/src/i18n-en.ts (com as mensagens do
 * @vvpost/open-backend, que usa o t() do motor quando está no app): o main e o renderer
 * carregam os dois. A geração de documentação (core/src/docs) segue o idioma do projeto e fica fora.
 */
const CORE = join(RENDERER, '../../../packages/core/src')
const CORE_SKIP = /^packages\/core\/src\/docs\//
// As mensagens de erro do Open Backend (repositório victorverdoodt/open-backend, em node_modules) passam pelo t() do
// motor e ficam no catálogo dele.
const OB = join(RENDERER, '../../../node_modules/@vvpost/open-backend/src')
const coreScan = [scan(CORE), scan(OB)].reduce((a, b) => ({ keys: [...a.keys, ...b.keys], loose: [...a.loose, ...b.loose] })) as { keys: Key[]; loose: Loose[] }
const coreKeys = coreScan.keys.filter((k) => !CORE_SKIP.test(k.at))
const coreLoose = coreScan.loose.filter((l) => !CORE_SKIP.test(l.file))
const coreEn: Catalog = ((await import(join(CORE, 'i18n-en.ts'))) as { default: Catalog }).default

describe('catálogo inglês', () => catalogChecks(keys, en, areas))
describe('catálogo inglês do main', () => catalogChecks(mainKeys, mainEn, { 'main/i18n/en.ts': mainEn }))
describe('catálogo inglês do motor', () => catalogChecks(coreKeys, coreEn, { 'core/src/i18n-en.ts': coreEn }))

describe('texto fora do t()', () => {
  it('os arquivos já traduzidos não têm texto de interface solto', () => {
    const rel = (f: string) => f.replace('src/renderer/src/', '')
    expect(loose.filter((l) => !PENDING.has(rel(l.file))).map((l) => `${l.at}  ${l.text}`)).toEqual([])
  })

  it('a lista de pendentes só encolhe', () => {
    const withText = new Set(loose.map((l) => l.file.replace('src/renderer/src/', '')))
    expect([...PENDING].filter((f) => !withText.has(f))).toEqual([])
  })

  it('o main não tem texto de interface solto (fora o MCP e o CLI)', () => {
    const rel = (f: string) => f.replace('src/main/', '')
    expect(mainLoose.filter((l) => !MAIN_PENDING.has(rel(l.file))).map((l) => `${l.at}  ${l.text}`)).toEqual([])
  })

  it('a lista de pendentes do main só encolhe', () => {
    const withText = new Set(mainLoose.map((l) => l.file.replace('src/main/', '')))
    expect([...MAIN_PENDING].filter((f) => !withText.has(f))).toEqual([])
  })

  it('o motor não tem texto de interface solto (fora a geração de documentação)', () => {
    expect(coreLoose.map((l) => `${l.at}  ${l.text}`)).toEqual([])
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

describe('idioma no main', () => {
  it('o main traduz pelo catálogo dele, e o MCP (withLocale) continua em português', async () => {
    const { setMainLocale, withLocale, t: mainT } = await import('../src/main/i18n')
    setMainLocale('en')
    try {
      expect(mainT('Caminho inválido.')).toBe('Invalid path.')
      expect(withLocale('pt-BR', () => mainT('Caminho inválido.'))).toBe('Caminho inválido.')
      // O contexto atravessa o await, como numa chamada de ferramenta do MCP.
      const later = await withLocale('pt-BR', async () => {
        await new Promise((r) => setTimeout(r, 1))
        return mainT('Caminho inválido.')
      })
      expect(later).toBe('Caminho inválido.')
      expect(mainT('Caminho inválido.')).toBe('Invalid path.')
    } finally {
      setMainLocale('pt-BR')
    }
  })
})
