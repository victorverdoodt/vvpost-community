import { useCallback, useEffect, useRef, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import type { PrivacyChange, SensitiveInventory, SensitiveSource, WorkspaceResult } from '@shared/ipc'
import { Badge, ErrorNotice, table, useToast } from '../../design-system'
import { WORKSPACE_CHANGED } from '../../panels/useWorkspace'
import { t, tr } from '../../i18n'

/** Quantas origens aparecem por campo antes do "+N". */
const MAX_SOURCES = 3

function sourceLabel(s: SensitiveSource): string {
  if (s.kind === 'shared') return t('schema {name}', { name: s.name })
  if (s.kind === 'body') return t('{connector} › {endpoint} · corpo', { connector: s.connector, endpoint: s.endpoint })
  return t('{connector} › {endpoint} · resposta {status}', { connector: s.connector, endpoint: s.endpoint, status: s.status })
}

/**
 * Campos sensíveis nas respostas: as marcas `x-sensitive` dos schemas do projeto, credencial
 * (`secret`, pelo Secret Sanitizer) ou dado pessoal (pelo mascaramento de PII), e os interruptores
 * do `.vvpost/privacy.json`. Mesmo lugar dos segredos: é tudo o que o VVPost esconde do agente
 * (e, se pedido, das pessoas). Só nomes de campos chegam aqui, nunca valores.
 */
export function SensitiveFields() {
  const notify = useToast()
  const [result, setResult] = useState<WorkspaceResult<SensitiveInventory | null> | null>(null)
  const [busy, setBusy] = useState(false)
  const lastRead = useRef(0)
  const reload = useCallback(() => {
    const read = ++lastRead.current
    void window.vvpost.getSensitiveInventory().then((r) => {
      if (read === lastRead.current) setResult(r)
    })
  }, [])

  useEffect(() => {
    reload()
    window.addEventListener('focus', reload)
    window.addEventListener(WORKSPACE_CHANGED, reload)
    return () => {
      window.removeEventListener('focus', reload)
      window.removeEventListener(WORKSPACE_CHANGED, reload)
    }
  }, [reload])

  const change = async (c: PrivacyChange) => {
    setBusy(true)
    const r = await window.vvpost.setPrivacy(c)
    setBusy(false)
    if (!r.ok) {
      notify(t('Não foi possível gravar o privacy.json: {message}', { message: r.message }), 'danger')
      return
    }
    ++lastRead.current
    setResult(r)
    notify(t('{file} atualizado.', { file: r.value?.privacy.file ?? '.vvpost/privacy.json' }), 'success')
  }

  if (!result) return null
  if (!result.ok) return <p className="px-4 py-2 text-xs text-danger">{result.message}</p>
  const inv = result.value
  if (!inv) return null
  const { privacy, policy } = inv
  const secrets = inv.fields.filter((f) => f.mark === 'secret').length
  const agentOn = privacy.agentDetect.length > 0 || policy.agentDetect
  const agentLocked = policy.agentDetect || privacy.fromRoot.agentDetect || !!privacy.problem
  const peopleOn = privacy.peopleMask || policy.peopleMask
  const peopleLocked = policy.peopleMask || privacy.fromRoot.peopleMask || !!privacy.problem
  const lockedBy = (byPolicy: boolean) => (byPolicy ? t('Ligado pela política da organização.') : t('Ligado no privacy.json da raiz do workspace.'))

  return (
    <section className="mt-6 border-t border-border pt-2" aria-label={t('Campos sensíveis nas respostas')}>
      <div className="flex items-center gap-2 px-4 py-2">
        <ShieldCheck size={14} className="text-muted" aria-hidden />
        <h3 className="text-[13px] font-semibold">{t('Campos sensíveis nas respostas')}</h3>
        <span className="text-xs text-muted">
          {t('{n} campo marcado', { n: inv.fields.length, plural: '{n} campos marcados' })}
          {secrets > 0 && ` · ${t('{n} credencial', { n: secrets, plural: '{n} credenciais' })}`}
        </span>
      </div>
      <p className="px-4 pb-2 text-xs text-muted">
        {tr('A marca {code} nos schemas do projeto esconde o valor do campo em qualquer resposta: {secret} é credencial e sai como {redacted}, como um segredo do cofre; um tipo de dado pessoal ({types}) sai como {pii}. Vale sempre para o agente (MCP) e para relatórios do CLI; para pessoas no app, com a máscara ligada.', {
          code: <code className="font-mono">x-sensitive</code>,
          secret: <code className="font-mono">"secret"</code>,
          redacted: <code className="font-mono">[REDACTED_SECRET]</code>,
          types: <code className="font-mono">"cpf", "email"…</code>,
          pii: <code className="font-mono">[REDACTED_PII:tipo]</code>
        })}
      </p>

      {privacy.problem && (
        <ErrorNotice
          compact
          className="mx-4 mb-2"
          title={t('privacy.json inválido')}
          code="SCHEMA_INVALID"
          message={privacy.problem}
          location={privacy.file}
          hint={t('O app não grava até o arquivo ser corrigido; enquanto isso, os campos marcados continuam mascarados.')}
        />
      )}

      <div className="flex flex-col gap-1.5 px-4 pb-3 text-xs">
        <label className="flex items-center gap-2" title={agentLocked && agentOn ? lockedBy(policy.agentDetect) : undefined}>
          <input
            type="checkbox"
            checked={agentOn}
            disabled={busy || (agentLocked && agentOn) || !!privacy.problem}
            onChange={(e) => void change({ agentDetect: e.target.checked })}
          />
          {t('Para o agente, mascarar também campos sem marca reconhecidos pelo formato (CPF, CNPJ, e-mail, telefone, cartão)')}
          {privacy.agentDetect.length > 0 && privacy.agentDetect.length < 5 && (
            <span className="font-mono text-muted">{privacy.agentDetect.join(', ')}</span>
          )}
        </label>
        <label className="flex items-center gap-2" title={peopleLocked && peopleOn ? lockedBy(policy.peopleMask) : undefined}>
          <input
            type="checkbox"
            checked={peopleOn}
            disabled={busy || (peopleLocked && peopleOn) || !!privacy.problem}
            onChange={(e) => void change({ peopleMask: e.target.checked })}
          />
          {t('Mascarar dados pessoais também para pessoas (Quick Request, cenários, fluxos, histórico e CLI)')}
        </label>
        <span className="text-[11px] text-muted">
          {t('Gravado em {file}, versionado: vale para o time.', { file: privacy.file })}
        </span>
      </div>

      {inv.fields.length === 0 ? (
        <p className="px-4 pb-3 text-xs text-muted">
          {tr('Nenhum campo marcado. No schema do campo, use {secret} para uma credencial que a API devolve (um token com nome que não parece token) ou o tipo do dado pessoal, como {cpf}.', {
            secret: <code className="font-mono">"x-sensitive": "secret"</code>,
            cpf: <code className="font-mono">"x-sensitive": "cpf"</code>
          })}
        </p>
      ) : (
        <table className={table.root} aria-label={t('Campos marcados com x-sensitive')}>
          <thead className={table.head}>
            <tr>
              <th className={table.th}>{t('Campo')}</th>
              <th className={table.th}>{t('Marca')}</th>
              <th className={table.th}>{t('Marcado em')}</th>
            </tr>
          </thead>
          <tbody>
            {inv.fields.map((f) => (
              <tr key={f.name} className={table.row}>
                <td className={`${table.td} font-mono`}>{f.name}</td>
                <td className={table.td}>
                  {f.mark === 'secret' ? (
                    <Badge tone="danger">{t('credencial')}</Badge>
                  ) : (
                    <Badge tone="warning">{f.mark === 'pii' ? t('dado pessoal') : f.mark}</Badge>
                  )}
                </td>
                <td className={`${table.td} text-muted`}>
                  {f.sources.slice(0, MAX_SOURCES).map(sourceLabel).join('; ')}
                  {f.sources.length > MAX_SOURCES && ` ${t('e mais {n}', { n: f.sources.length - MAX_SOURCES })}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
