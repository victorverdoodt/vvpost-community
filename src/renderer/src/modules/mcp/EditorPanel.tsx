import type { EngineAction, EnginePanel, EditorOp } from '@shared/engines'
import { useEffect, useState } from 'react'
import { t } from '../../i18n'
import { Button } from '../../design-system'

export function EditorPanel() {
  const [data, set] = useState<EnginePanel>()
  const [error, problem] = useState(false)
  const [busy, setBusy] = useState(false)
  const [file, select] = useState('')
  const [port, setPort] = useState(48731)
  const [token, setToken] = useState('')
  const [allowed, allow] = useState<EditorOp[]>(['inspect'])
  const names = {
    inspect: t('Inspecionar'),
    test: t('Testar cena'),
    capture: t('Capturar imagem'),
    build: t('Gerar build'),
    apply: t('Aplicar alteração preparada')
  }
  const statuses = {
    pending: t('Aguardando aprovação'),
    running: t('Em execução'),
    completed: t('Concluído'),
    failed: t('Falhou'),
    conflict: t('Confira a revisão e salve o projeto no editor.'),
    unknown: t('Resultado incerto. Confira no editor antes de repetir.'),
    expired: t('Expirado'),
    cancelled: t('Cancelado'),
    license: t('Licença indisponível'),
    unavailable: t('Editor indisponível')
  }
  async function request(action: EngineAction) {
    setBusy(true)
    try {
      const result = await window.vvpost.editorPanel(action)
      set(result)
      problem(false)
      if (action.kind === 'enable') setToken('')
    } catch {
      problem(true)
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    if (busy || !data?.jobs.some((j) => j.status === 'running')) return
    const id = setTimeout(() => void request({ kind: 'list' }), 4000)
    return () => clearTimeout(id)
  }, [data, busy])
  const choice = data?.projects.find((x) => x.file === file) ?? data?.projects[0]
  return (
    <div className="space-y-3 rounded-lg border border-border p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>{t('Godot · Unity · Unreal Engine')}</strong>
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => void request({ kind: 'list' })}>
          {data ? t('Atualizar fila') : t('Detectar projetos no Git')}
        </Button>
      </div>
      {error && <p role="alert">{t('Confira o projeto, a revisão, a porta, a chave e as operações do adaptador local.')}</p>}
      {data && !choice && <p>{t('Nenhum projeto de jogo neste commit.')}</p>}
      {data?.file ? (
        <>
          <div className="break-all">
            {data.file} · {data.version} · {data.revision.slice(0, 12)} · 127.0.0.1:{data.port} ·{' '}
            {data.allowed?.map((x) => names[x]).join(', ')}
          </div>
          <Button variant="secondary" size="sm" onClick={() => void request({ kind: 'disable' })}>
            {t('Revogar acesso')}
          </Button>
          {data.dirty && <p>{t('Há alterações locais. Grave um commit antes de executar.')}</p>}
          {data.jobs.map((j) => (
            <div className="space-y-1 break-all border-t border-border py-2" key={j.id}>
              <strong>
                {names[j.operation]} · {j.scene}
              </strong>
              <p>
                {j.agent} · {j.task} · {j.revision}
              </p>
              <p>
                {statuses[j.status]} {j.version} {j.count} {j.artifact} {j.branch}
              </p>
              {j.status === 'pending' && (
                <Button
                  size="sm"
                  disabled={busy || data.dirty || j.revision !== data.revision || data.jobs.some((x) => x.status === 'running')}
                  onClick={() => void request({ kind: 'approve', id: j.id })}
                >
                  {t('Autorizar uma execução')}
                </Button>
              )}
              {(j.status === 'pending' || j.status === 'running') && (
                <Button size="sm" variant="secondary" onClick={() => void request({ kind: 'cancel', id: j.id })}>
                  {t('Cancelar')}
                </Button>
              )}
            </div>
          ))}
        </>
      ) : (
        choice && (
          <>
            <select className="w-full bg-transparent" value={choice.file} onChange={(e) => select(e.target.value)}>
              {data?.projects.map((x) => (
                <option key={x.file} value={x.file}>
                  {x.file} ({x.count})
                </option>
              ))}
            </select>
            <p>
              {t(
                'Use um adaptador MCP local confiável. O acesso vale nesta sessão. Cada execução pode rodar código e exige sua aprovação.'
              )}
            </p>
            <div className="flex flex-wrap gap-3">
              <label>
                127.0.0.1:
                <input className="w-20 bg-transparent" type="number" value={port} onChange={(e) => setPort(Number(e.target.value))} />
              </label>
              <input
                className="rounded border border-border bg-transparent px-2"
                type="password"
                autoComplete="off"
                placeholder={t('Chave do adaptador')}
                value={token}
                onChange={(e) => setToken(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-3">
              {(Object.keys(names) as EditorOp[]).map((op) => (
                <label key={op}>
                  <input
                    type="checkbox"
                    checked={allowed.includes(op)}
                    onChange={(e) => allow(e.target.checked ? [...allowed, op] : allowed.filter((x) => x !== op))}
                  />{' '}
                  {names[op]}
                </label>
              ))}
            </div>
            <Button
              size="sm"
              disabled={busy || token.length < 20}
              onClick={() =>
                void request({
                  kind: 'enable',
                  file: choice.file,
                  port,
                  token,
                  allowed
                })
              }
            >
              {t('Vincular editor')}
            </Button>
          </>
        )
      )}
    </div>
  )
}
