import { describe, expect, it } from 'vitest'
import { createFetcher, describeNetworkError, RegistryError } from '@vvpost/core/plugins/registry'

/**
 * Tela de extensões: o catálogo da Comunidade abria no navegador e o app mostrava só "fetch failed". O app passa
 * o net.fetch do Electron (proxy e certificados do sistema) e o erro diz o motivo.
 */
const URL = 'https://victorverdoodt.github.io/vvpost-plugins/index.json'
const failed = (code: string, message = code) => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error(message), { code }) })

describe('download do catálogo de plugins', () => {
  it('usa o fetch dado (o net.fetch do app) e devolve o corpo', async () => {
    const seen: string[] = []
    const fetcher = createFetcher(async (url) => {
      seen.push(url)
      return new Response('{"ok":true}', { status: 200 })
    })
    expect((await fetcher(URL, { maxBytes: 1024 })).toString()).toBe('{"ok":true}')
    expect(seen).toEqual([URL])
  })

  it('regressão: "fetch failed" vira o motivo (certificado, DNS, proxy, rede)', async () => {
    const fetcher = createFetcher(async () => {
      throw failed('UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'unable to get local issuer certificate')
    })
    const err = await fetcher(URL, { maxBytes: 1024 }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(RegistryError)
    expect((err as Error).message).toContain(URL)
    expect((err as Error).message).toContain('certificado HTTPS não foi reconhecido')
    expect((err as Error).message).not.toMatch(/: fetch failed$/)
  })

  it('explica os erros do Node e do Electron', () => {
    expect(describeNetworkError(failed('SELF_SIGNED_CERT_IN_CHAIN'))).toContain('antivírus ou proxy')
    expect(describeNetworkError(new Error('net::ERR_CERT_AUTHORITY_INVALID'))).toContain('certificado')
    expect(describeNetworkError(failed('ENOTFOUND', 'getaddrinfo ENOTFOUND x'))).toContain('DNS')
    expect(describeNetworkError(new Error('net::ERR_NAME_NOT_RESOLVED'))).toContain('DNS')
    expect(describeNetworkError(new Error('net::ERR_INTERNET_DISCONNECTED'))).toBe('sem conexão com a internet')
    expect(describeNetworkError(new Error('net::ERR_PROXY_CONNECTION_FAILED'))).toContain('proxy')
    expect(describeNetworkError(failed('UND_ERR_CONNECT_TIMEOUT'))).toContain('demorou')
    expect(describeNetworkError(failed('ECONNRESET', 'read ECONNRESET'))).toContain('ECONNRESET')
    expect(describeNetworkError(failed('EWHATEVER', 'algo novo'))).toBe('algo novo (EWHATEVER)')
  })
})

describe('rede dos downloads internos', () => {
  it('o app troca o fetch de todos os downloads (catálogo, drivers, kit) com setNetworkFetch', async () => {
    const { setNetworkFetch } = await import('@vvpost/core/net')
    const { defaultFetcher } = await import('@vvpost/core/plugins/registry')
    const seen: string[] = []
    setNetworkFetch(async (url) => {
      seen.push(url)
      return new Response('net')
    })
    try {
      expect((await defaultFetcher(URL, { maxBytes: 1024 })).toString()).toBe('net')
      expect(seen).toEqual([URL])
    } finally {
      setNetworkFetch(null)
    }
  })

  it('a importação por URL usa a mesma rede e explica a falha', async () => {
    const { setNetworkFetch } = await import('@vvpost/core/net')
    const { fetchImportUrl } = await import('../src/main/importers/source')
    setNetworkFetch(async () => {
      throw new Error('net::ERR_PROXY_CONNECTION_FAILED')
    })
    try {
      await expect(fetchImportUrl('https://api.exemplo.test/openapi.json')).rejects.toThrow(/proxy do sistema recusou/)
    } finally {
      setNetworkFetch(null)
    }
  })
})
