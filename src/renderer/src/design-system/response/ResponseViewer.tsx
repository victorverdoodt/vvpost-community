import { correlationIds } from '@shared/live-logs'
import { CorrelatedLogs } from './CorrelatedLogs'
import { lazy, Suspense, useRef, useState, type ReactNode } from 'react'
import { Copy, Download, FileJson, Timer } from 'lucide-react'
import type { HttpResult } from '@shared/ipc'
import { EmptyState } from '../feedback/EmptyState'
import { ErrorNotice } from '../feedback/ErrorNotice'
import { formatBytes, formatMs } from '../format'
import { Badge, statusTone } from '../primitives/Badge'
import { Tabs } from '../primitives/Tabs'
import { table } from '../tables/ResultsTable'
import { useToast } from '../feedback/Toast'
import { separator, useContextMenu, type ContextMenuEntries } from '../navigation/ContextMenu'
import { parseCookies, suggestedFileName } from './body'
import type { JsonValueActions } from './JsonValueMenu'
import { ScriptReport, scriptTabLabel } from './ScriptReport'
import { t } from '../../i18n'

const ResponseBody = /* @__PURE__ */ lazy(() => import('./ResponseBody'))

type ResponseTab = 'logs' | 'body' | 'cookies' | 'headers' | 'timeline' | 'tests'

/** A requisição foi a um https sem verificar o certificado do servidor (tls.insecure, insecureTls ou --insecure). */
export function InsecureTlsBadge() {
  return (
    <span title={t('O certificado do servidor não foi verificado (tls.insecure do conector, insecureTls do endpoint ou da aba, ou a verificação desligada em Configurações › Rede).')}>
      <Badge tone="warning">{t('TLS não verificado')}</Badge>
    </span>
  )
}

type TlsDetails = NonNullable<Extract<HttpResult, { ok: true }>['response']['tls']>

const tlsVersion = (protocol: string | undefined) => protocol?.replace(/^TLSv/, 'TLS ') ?? 'TLS'

/** O que a conexão TLS foi, numa linha: protocolo, grupo da troca de chaves e cifra. */
export function tlsSummary(tls: TlsDetails): string {
  return [tlsVersion(tls.protocol), tls.group, tls.cipher].filter(Boolean).join(' · ')
}

/**
 * A troca de chaves da conexão: "PQ" em verde quando o grupo usa ML-KEM (o tráfego gravado hoje não
 * se decifra com um computador quântico), só a versão do TLS quando é clássica.
 */
export function TlsBadge(props: { tls: TlsDetails }) {
  const { tls } = props
  if (tls.postQuantum) {
    return (
      <Badge tone="success" mono title={t('{summary}: troca de chaves pós-quântica', { summary: tlsSummary(tls) })}>
        {t('PQ')}
      </Badge>
    )
  }
  return (
    <span
      className="whitespace-nowrap font-mono text-xs text-muted"
      title={t('{summary}: troca de chaves clássica; quem gravar o tráfego hoje pode decifrá-lo com um computador quântico', { summary: tlsSummary(tls) })}
    >
      {tlsVersion(tls.protocol)}
    </span>
  )
}

/**
 * Resposta de uma execução HTTP (Quick Request, cenários): status, duração e tamanho no topo, abas
 * de body, cookies, headers e timeline. O body tem os modos do Postman (Pretty com seleção de
 * linguagem, Raw, Preview, Visualize, Hex e Base64), busca, filtro JSONPath/XPath, quebra de
 * linha, copiar e salvar em arquivo. No Pretty de JSON, clicar num valor abre o DataPicker.
 * `meta` mostra de onde veio a auth e afins; `timeline` acrescenta etapas do motor (auth, retry).
 * Com scripts (fase 13), a aba Testes mostra os testes, o console e as variáveis deles.
 */
export function ResponseViewer(props: {
  result: HttpResult | null
  pending: boolean
  meta?: ReactNode
  /** Onde o erro aconteceu (ambiente, cenário), no padrão de erro. */
  errorLocation?: string
  /** Próxima ação de um erro (abrir Secrets, trocar de ambiente). */
  errorActions?: ReactNode
  /** Ambiente da execução: o erro de segredo sem valor abre o Secrets nele. */
  environmentId?: string
  logScope?: {workspace:string; environmentId:string}
  timeline?: { label: string; ms: number; detail?: string }[]
  emptyHint?: string
  /** Rótulo da aba do corpo (padrão "Resposta"; o painel Webhooks mostra o que chegou). */
  bodyLabel?: string
  /** Template do modo Visualize; sem `onVisualizerChange`, o viewer guarda o template sozinho. */
  visualizer?: string
  onVisualizerChange?: (template: string) => void
  /** Ações do menu de valores do JSON que dependem do módulo (variável no ambiente, próxima requisição). */
  jsonActions?: JsonValueActions
  /** Itens do módulo no menu do painel (comparar com a anterior, gerar cenário). */
  menu?: () => ContextMenuEntries
}) {
  const [tab, setTab] = useState<ResponseTab>('body')
  const [ownTemplate, setOwnTemplate] = useState('')
  const { result } = props
  // Cada resposta que chega depois de montar conta uma chegada: o selo de status remonta com o realce (vv-arrive). A que
  // já estava ao abrir não pisca.
  const arrival = useRef({ result, n: 0 })
  if (arrival.current.result !== result) arrival.current = { result, n: arrival.current.n + 1 }
  const ctx = useContextMenu()
  const notify = useToast()

  /** Menu do painel inteiro; o botão direito num valor do JSON abre o menu do valor (ResponseBody). */
  const panelEntries = (): ContextMenuEntries => {
    if (!result?.ok) return props.menu?.() ?? []
    const r = result.response
    const copy = (text: string, what: string) =>
      void navigator.clipboard.writeText(text).then(() => notify(t('{what} na área de transferência.', { what }), 'success'))
    const selection = window.getSelection()?.toString()
    return [
      selection && { id: 'copy-selection', label: t('Copiar a seleção'), icon: <Copy size={14} aria-hidden />, run: () => copy(selection, t('Seleção copiada')) },
      selection && separator,
      { id: 'copy-body', label: t('Copiar o corpo'), icon: <Copy size={14} aria-hidden />, disabled: !r.body, run: () => copy(r.body, t('Corpo copiado')) },
      {
        id: 'copy-headers',
        label: t('Copiar os headers'),
        icon: <FileJson size={14} aria-hidden />,
        run: () => copy(r.headers.map((h) => `${h.name}: ${h.value}`).join('\n'), t('Headers copiados'))
      },
      {
        id: 'copy-status',
        label: t('Copiar status e tempo'),
        icon: <Timer size={14} aria-hidden />,
        run: () => copy(`${r.status} ${r.statusText} · ${formatMs(r.timings.totalMs)} · ${formatBytes(r.sizeBytes)}`, t('Status copiado'))
      },
      {
        id: 'save',
        label: t('Salvar em arquivo…'),
        icon: <Download size={14} aria-hidden />,
        run: () =>
          void window.vvpost
            .saveResponse({
              fileName: suggestedFileName(r.headers),
              data: r.bodyBase64 ?? r.body,
              encoding: r.bodyBase64 !== undefined ? 'base64' : 'utf8'
            })
            .then((s) => {
              if (s.ok) notify(t('Resposta salva em {path}', { path: s.path }), 'success', { copy: s.path })
              else if (s.reason === 'error') notify(t('Não deu para salvar: {message}', { message: s.message }), 'danger')
            })
      },
      ...(props.menu ? [separator, ...props.menu()] : [])
    ]
  }
  const menu = ctx.bind(t('Resposta'), panelEntries)

  if (!result) {
    return (
      <EmptyState
        title={props.pending ? t('Enviando…') : t('Sem resposta ainda')}
        description={props.pending ? undefined : (props.emptyHint ?? t('A resposta aparecerá aqui.'))}
      />
    )
  }

  if (!result.ok) {
    return (
      <div className="flex flex-1 flex-col gap-3 p-4" {...menu}>
        {ctx.menu}
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs text-muted">{formatMs(result.timings.totalMs)}</span>
          {result.insecureTls && <InsecureTlsBadge />}
          {props.meta}
        </div>
        <ErrorNotice
          title={result.error.code === 'ABORTED' ? t('Requisição cancelada') : t('Falha ao executar a requisição')}
          code={result.error.code}
          message={result.error.message}
          location={props.errorLocation}
          actions={props.errorActions}
          {...(props.environmentId && { environmentId: props.environmentId })}
          {...(result.error.fix && { fix: result.error.fix })}
        />
        {result.scripts && (result.scripts.logs || result.scripts.ran.length > 1) && <ScriptReport scripts={result.scripts} />}
      </div>
    )
  }

  const { response } = result
  const timing = response.timings
  const steps = [
    ...(props.timeline ?? []),
    { label: t('Primeiro byte (TTFB)'), ms: timing.ttfbMs },
    { label: t('Download'), ms: timing.downloadMs },
    { label: t('Total'), ms: timing.totalMs }
  ]
  const max = Math.max(...steps.map((s) => s.ms), 1)
  const cookies = parseCookies(response.headers)
  // A aba Testes só existe com scripts: numa resposta sem eles, volta para o corpo.
  const ids = props.logScope?.workspace ? correlationIds([...response.headers, ...(result.sent?.headers ?? [])]) : []
  const shown: ResponseTab = (tab === 'tests' && !result.scripts) || (tab === 'logs' && !ids.length) ? 'body' : tab

  return (
    <section
      aria-label={t('Resposta')}
      className={`flex min-h-0 flex-1 flex-col ${props.pending ? 'opacity-60' : ''}`}
      {...menu}
    >
      {ctx.menu}
      <Tabs
        label={t('Resposta')}
        variant="segmented"
        value={shown}
        onChange={setTab}
        tabs={[
          { id: 'body', label: props.bodyLabel ?? t('Resposta') },
          { id: 'cookies', label: t('Cookies ({length})', { length: cookies.length }) },
          { id: 'headers', label: t('Headers ({length})', { length: response.headers.length }) },
          ...(ids.length ? [{id:'logs' as const,label:t('Logs')}] : []),
          { id: 'timeline', label: t('Timeline') },
          ...(result.scripts ? [{ id: 'tests' as const, label: scriptTabLabel(result.scripts) }] : [])
        ]}
        right={
          <>
            <Badge key={arrival.current.n} tone={statusTone(response.status)} mono className={arrival.current.n ? 'vv-arrive' : undefined}>
              {response.status} {response.statusText}
            </Badge>
            <span
              className="whitespace-nowrap font-mono text-xs text-muted"
              title={t('TTFB {ms} · download {ms2}', { ms: formatMs(timing.ttfbMs), ms2: formatMs(timing.downloadMs) })}
            >
              {formatMs(timing.totalMs)}
            </span>
            <span className="whitespace-nowrap font-mono text-xs text-muted">{formatBytes(response.sizeBytes)}</span>
            {response.tls && <TlsBadge tls={response.tls} />}
            {result.insecureTls && <InsecureTlsBadge />}
            {props.meta && <span className="truncate text-xs">{props.meta}</span>}
          </>
        }
      />
      {shown === 'logs' && props.logScope && <CorrelatedLogs key={JSON.stringify([props.logScope,ids])} {...props.logScope} ids={ids} />}
      {shown === 'body' && (
        <Suspense fallback={<div className="flex-1" />}>
          <ResponseBody
          response={response}
          template={props.visualizer ?? ownTemplate}
            onTemplateChange={props.onVisualizerChange ?? setOwnTemplate}
            {...(props.jsonActions && { jsonActions: props.jsonActions })}
          />
        </Suspense>
      )}
      {shown === 'cookies' &&
        (cookies.length ? (
          <div className="min-h-0 flex-1 overflow-auto">
            <table className={table.root} aria-label={t('Cookies da resposta')}>
              <thead className={table.head}>
                <tr>
                  {[t('Nome'), t('Valor'), 'Domain', 'Path', t('Expira'), 'HttpOnly', 'Secure', 'SameSite'].map((h) => (
                    <th key={h} className={table.th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="font-mono">
                {cookies.map((c, i) => (
                  <tr key={i} className={table.row}>
                    <td className={table.td}>{c.name}</td>
                    <td className={`${table.td} break-all`}>{c.value}</td>
                    <td className={table.td}>{c.domain ?? ''}</td>
                    <td className={table.td}>{c.path ?? ''}</td>
                    <td className={table.td}>{c.expires ?? (c.maxAge !== undefined ? t('max-age {maxAge}', { maxAge: c.maxAge }) : t('Sessão'))}</td>
                    <td className={table.td}>{c.httpOnly ? t('sim') : t('não')}</td>
                    <td className={table.td}>{c.secure ? t('sim') : t('não')}</td>
                    <td className={table.td}>{c.sameSite ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title={t('Sem cookies')} description={t('A resposta não trouxe nenhum Set-Cookie.')} />
        ))}
      {shown === 'headers' && (
        <table className="w-full font-mono text-xs">
          <tbody>
            {response.headers.map((h, i) => (
              <tr key={i} className="border-b border-border-subtle">
                <td className="w-1/3 px-3 py-1 align-top text-muted">{h.name}</td>
                <td className="px-3 py-1 break-all">{h.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {shown === 'tests' && result.scripts && <ScriptReport scripts={result.scripts} />}
      {shown === 'timeline' && (
        <ol className="flex flex-col gap-2 p-3 text-xs">
          {steps.map((s) => (
            <li key={s.label} className="grid grid-cols-[10rem_1fr_4.5rem] items-center gap-3" title={s.detail}>
              <span className="truncate text-muted">{s.label}</span>
              <span className="h-1.5 rounded-full bg-elevated">
                <span
                  className="block h-full rounded-full bg-info"
                  style={{ width: `${Math.max(2, (s.ms / max) * 100)}%` }}
                />
              </span>
              <span className="text-right font-mono">{formatMs(s.ms)}</span>
            </li>
          ))}
          {response.tls && (
            <li className="grid grid-cols-[10rem_1fr] items-center gap-3 pt-2">
              <span className="truncate text-muted">{t('Conexão')}</span>
              <span className="font-mono">
                {tlsSummary(response.tls)}
                {response.tls.postQuantum ? ` (${t('pós-quântico')})` : ''}
              </span>
            </li>
          )}
        </ol>
      )}
    </section>
  )
}
