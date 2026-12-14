import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  CircleCheck,
  Copy,
  Eye,
  EyeOff,
  FolderOpen,
  KeyRound,
  Pencil,
  Plus,
  Trash2,
  TriangleAlert
} from 'lucide-react'
import type { ProjectEdit, SecretInventory, SecretState, WorkspaceResult } from '@shared/ipc'
import { useServices } from '../../app/shell/useAppServices'
import {
  Badge,
  Button,
  ContextSelector,
  cx,
  EmptyState,
  ErrorNotice,
  Field,
  InspectorPanel,
  InspectorSection,
  SecretField,
  separator,
  Shortcut,
  table,
  useContextMenu,
  useMenuCommands,
  usePromptDialog,
  useToast,
  type ContextMenuEntries,
  type Tone
} from '../../design-system'
import { copyText } from '../../lib/clipboard'
import { useNavigation } from '../../lib/navigate'
import { WORKSPACE_CHANGED } from '../../panels/useWorkspace'
import { VariableForm } from './VariableForm'
import { SensitiveFields } from './SensitiveFields'
import { GenerateSecret } from './GenerateSecret'
import { Readiness } from './Readiness'
import { EnvironmentSettings } from './EnvironmentSettings'
import { t } from '../../i18n'

const STATE: Record<SecretState, { label: string; tone: Tone; hint: string }> = {
  configured: {
    label: t('Configurado'),
    tone: 'success',
    hint: t('Valor no vault local; o arquivo versionado guarda só __REQUIRED_SECRET__.')
  },
  missing: {
    label: t('Pendente'),
    tone: 'warning',
    hint: t('O ambiente pede este segredo e o vault local ainda não tem valor.')
  },
  plaintext: {
    label: t('Texto puro'),
    tone: 'danger',
    hint: t('Marcado como segredo, mas o valor está no arquivo versionado. O próximo commit pelo app redige.')
  },
  unmarked: {
    label: t('Sem isSecret'),
    tone: 'danger',
    hint: t('Nome de credencial com valor no arquivo versionado e sem isSecret: vai para o Git como está.')
  }
}

/** Ambiente ou variável que o projeto herda do Compartilhado: vale aqui, mas edita-se na raiz. */
const SHARED_HINT =
  t('Vem do ambiente do Compartilhado (a raiz do workspace): edite na raiz. O valor do segredo fica no cofre da raiz.')

const TYPE_LABEL = { string: t('texto'), number: t('número'), boolean: t('sim ou não') } as const

const REVEAL_POLICY =
  t('Só valores do vault local podem ser revelados ou copiados, sempre com confirmação. Um valor no arquivo versionado está à vista nele.')
/** Quanto tempo um valor revelado fica na tela. */
const REVEAL_MS = 10_000

/**
 * Secrets: ambiente, disponibilidade, origem e acesso aos
 * segredos, sem expor nenhum valor. O estado do Secrets Engine vem do shell (a mesma fonte da
 * barra de status).
 */
export default function SecretsModule() {
  const services = useServices()
  const notify = useToast()
  const [result, setResult] = useState<WorkspaceResult<SecretInventory | null> | null>(null)
  const [envId, setEnvId] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  /** Valor revelado (por REVEAL_MS); some ao trocar de segredo ou de ambiente. */
  const [revealed, setRevealed] = useState<{ key: string; value: string; until: number } | null>(null)
  const [editRequest, setEditRequest] = useState(0)
  /** Variável no formulário do inspector: '' cria uma nova; null fecha o formulário. */
  const [editing, setEditing] = useState<string | null>(null)
  /** Campo das configurações do ambiente que um erro citou (database.allowWrite...). */
  const [settingsFocus, setSettingsFocus] = useState<{ field: string | undefined; n: number } | null>(null)
  const hideTimer = useRef<ReturnType<typeof setTimeout>>()
  const ctx = useContextMenu()
  const dialog = usePromptDialog()

  // Várias leituras correm juntas (a do edit, o WORKSPACE_CHANGED, o foco da janela): vale a última
  // pedida. Sem isso, uma resposta antiga chegando depois voltava o nome de antes de renomear e o
  // Excluir ambiente perguntava pelo ambiente com o nome velho.
  const lastRead = useRef(0)
  const reload = useCallback(() => {
    const read = ++lastRead.current
    void window.vvpost.getSecretInventory().then((r) => {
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

  const inventory = result?.ok ? result.value : null
  const env = inventory?.environments.find((e) => e.id === envId) ?? inventory?.environments[0] ?? null
  const secret = env?.secrets.find((s) => s.variable === selected) ?? null
  const counts = useMemo(() => {
    const c: Record<SecretState, number> = { configured: 0, missing: 0, plaintext: 0, unmarked: 0 }
    for (const s of env?.secrets ?? []) c[s.state]++
    return c
  }, [env])

  const engine = services.engine
  const engineRunning = engine?.status === 'running'
  const engineLabel = engineRunning
    ? t('Local Mock em :{port}', { port: engine.port }) + (engine.environment ? ` · ${engine.environment}` : '')
    : engine?.status === 'starting'
      ? t('Iniciando…')
      : engine?.status === 'error'
        ? (engine.message ?? t('Erro'))
        : t('Desligado')

  const open = () =>
    void window.vvpost.openWorkspace().then((r) => {
      if (r.ok && r.value) window.dispatchEvent(new Event(WORKSPACE_CHANGED))
      reload()
    })

  /** Ambientes e variáveis pela mesma camada em lote do projeto; os outros módulos releem o workspace. */
  const edit = async (ops: ProjectEdit[], done: string): Promise<boolean> => {
    const r = await window.vvpost.editProject(ops)
    if (!r.ok) {
      notify(r.message, 'danger')
      return false
    }
    notify(done, 'success')
    reload()
    window.dispatchEvent(new Event(WORKSPACE_CHANGED))
    return true
  }

  const slug = (name: string) =>
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
  const createEnvironment = async () => {
    const taken = new Set(inventory?.environments.map((e) => e.id))
    const name = await dialog.prompt({
      title: t('Novo ambiente'),
      label: t('Nome'),
      confirmLabel: t('Criar'),
      validate: (v) =>
        slug(v)
          ? taken.has(`env.${slug(v)}`)
            ? t('{file} já existe.', { file: `env.${slug(v)}` })
            : undefined
          : t('Use ao menos uma letra ou dígito.')
    })
    if (!name) return
    const id = `env.${slug(name)}`
    if (
      await edit([{ op: 'upsertEnvironment', environment: { id, name } }], t('Ambiente {name} criado em environments/.', { name }))
    ) {
      setEnvId(id)
      setSelected(null)
    }
  }
  const renameEnvironment = async () => {
    if (!env) return
    const name = await dialog.prompt({ title: t('Renomear {name}', { name: env.name }), label: t('Nome'), initial: env.name })
    if (name && name !== env.name)
      await edit([{ op: 'upsertEnvironment', environment: { id: env.id, name } }], t('Ambiente renomeado para {name}.', { name }))
  }
  const deleteEnvironment = async () => {
    if (!env) return
    const ok = await dialog.confirm({
      title: t('Excluir o ambiente {name}?', { name: env.name }),
      message: t('O arquivo {file} é apagado, com as {length} variáveis. Os valores do vault local de {name} continuam em {storeFile}.', { file: env.file, length: env.variables.length, name: env.name, storeFile: inventory?.storeFile }),
      confirmLabel: t('Excluir'),
      danger: true
    })
    if (ok && (await edit([{ op: 'deleteEnvironment', id: env.id }], t('Ambiente {name} excluído.', { name: env.name })))) setEnvId('')
  }
  const deleteVariable = async (name: string) => {
    if (!env) return
    const ok = await dialog.confirm({
      title: t('Excluir a variável {name}?', { name }),
      message: t('Requisições, cenários e fluxos que usam {ref} em {environment} deixam de ter valor para ela.', { ref: `{{${name}}}`, environment: env.name }),
      confirmLabel: t('Excluir'),
      danger: true
    })
    if (
      ok &&
      (await edit([{ op: 'deleteVariable', environmentId: env.id, name }], t('{name} excluída de {name2}.', { name, name2: env.name })))
    ) {
      if (selected === name) setSelected(null)
      if (editing === name) setEditing(null)
    }
  }

  /** Alterar secret: escopo e impacto antes, sem o valor antigo aparecer. */
  const replaceValue = async (variable: string, value: string) => {
    if (!env) return
    const ok = await dialog.confirm({
      title: t('Substituir o valor de {variable} em {name}?', { variable, name: env.name }),
      message: t('O valor atual do vault local é trocado e não dá para recuperá-lo pelo app. Requisições, cenários e fluxos que usam {ref} em {environment} passam a usar o novo, e os tokens em cache são descartados.', { ref: `{{${variable}}}`, environment: env.name }),
      confirmLabel: t('Substituir'),
      danger: true
    })
    if (!ok) return
    const r = await window.vvpost.replaceSecret({ environmentId: env.id, variable, value })
    if (r.ok) notify(t('{variable} substituído no vault local de {name}.', { variable, name: env.name }), 'success')
    else notify(r.message, 'danger')
    setRevealed(null)
    reload()
  }

  const setValue = async (variable: string, value: string) => {
    if (!env) return
    const r = await window.vvpost.saveSecrets([{ environmentId: env.id, variable, value }])
    if (r.ok) notify(t('{variable} gravado no vault local de {name}.', { variable, name: env.name }), 'success')
    else notify(r.message, 'danger')
    reload()
  }

  /** Botão Gerar: o main gera e grava (regras do `vvpost secrets gen`); o valor não volta, a chave pública sim. */
  const generateValue = async (variable: string, rotate: boolean, input: { format: string; size?: number }) => {
    if (!env) return null
    if (rotate) {
      const ok = await dialog.confirm({
        title: t('Gerar outro valor para {variable} em {name}?', { variable, name: env.name }),
        message: t('O valor gerado antes é trocado e não dá para recuperá-lo. O que já usa a chave antiga (tokens assinados, dados cifrados) deixa de valer.'),
        confirmLabel: t('Gerar outro'),
        danger: true
      })
      if (!ok) return null
    }
    const r = await window.vvpost.generateSecret({ environmentId: env.id, variable, ...input, ...(rotate && { rotate: true }) })
    if (r.ok) notify(t('{variable} gerado no vault local de {name} ({format}).', { variable, name: env.name, format: r.value.format }), 'success')
    else notify(r.message, 'danger')
    setRevealed(null)
    reload()
    return r.ok ? r.value : null
  }

  useNavigation('secrets', (target) => {
    if (target.environmentId) setEnvId(target.environmentId)
    if (target.variable) setSelected(target.variable)
    // Um erro de configuração do ambiente (o banco não libera escrita): rola até o campo.
    if (target.section === 'settings') setSettingsFocus({ field: target.field, n: Date.now() })
  })
  const keyOf = (environmentId: string, variable: string) => `${environmentId}/${variable}`
  useEffect(() => {
    if (revealed && revealed.key !== keyOf(env?.id ?? '', selected ?? '')) setRevealed(null)
  }, [env?.id, selected, revealed])
  useEffect(() => () => clearTimeout(hideTimer.current), [])

  const reveal = async (variable: string) => {
    if (!env) return
    const ok = await dialog.confirm({
      title: t('Revelar {variable}?', { variable }),
      message: t('O valor de {name} aparece no inspector por {seconds} segundos. Confira se ninguém está vendo a sua tela.', { name: env.name, seconds: REVEAL_MS / 1000 }),
      confirmLabel: t('Revelar')
    })
    if (!ok) return
    const r = await window.vvpost.revealSecret(env.id, variable, false)
    if (!r.ok || r.value.value === undefined) return notify(r.ok ? t('Sem valor no vault local.') : r.message, 'danger')
    setSelected(variable)
    setRevealed({ key: keyOf(env.id, variable), value: r.value.value, until: Date.now() + REVEAL_MS })
    clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => setRevealed(null), REVEAL_MS)
  }
  const copyValue = async (variable: string) => {
    if (!env) return
    const ok = await dialog.confirm({
      title: t('Copiar o valor de {variable}?', { variable }),
      message:
        t('O valor vai para a área de transferência sem passar pela tela e é apagado dela em 30 segundos, se ainda estiver lá.'),
      confirmLabel: t('Copiar')
    })
    if (!ok) return
    const r = await window.vvpost.revealSecret(env.id, variable, true)
    notify(
      r.ok ? t('{variable} copiado; a área de transferência é limpa em 30 s.', { variable }) : r.message,
      r.ok ? 'success' : 'danger'
    )
  }
  const copy = (text: string, what: string) =>
    void copyText(text, what).then(
      (m) => notify(m, 'success'),
      () => notify(t('Não deu para copiar.'), 'danger')
    )
  const revealFile = (path: string) =>
    void window.vvpost.revealInFolder({ workspacePath: path }).then((r) => !r.ok && notify(r.message, 'danger'))

  const secretEntries = (s: { variable: string; state: SecretState }): ContextMenuEntries => [
    {
      id: 'copy-ref',
      label: t('Copiar a referência {ref}', { ref: `{{${s.variable}}}` }),
      icon: <Copy size={14} aria-hidden />,
      shortcut: Shortcut.copy,
      run: () => copy(`{{${s.variable}}}`, t('Referência copiada'))
    },
    s.state === 'missing' && {
      id: 'set',
      label: t('Definir valor…'),
      icon: <KeyRound size={14} aria-hidden />,
      run: () => {
        setSelected(s.variable)
        setEditRequest((n) => n + 1)
      }
    },
    s.state === 'configured' && {
      id: 'reveal',
      label: t('Revelar valor…'),
      icon: <Eye size={14} aria-hidden />,
      run: () => void reveal(s.variable)
    },
    s.state === 'configured' && {
      id: 'copy-value',
      label: t('Copiar valor…'),
      icon: <KeyRound size={14} aria-hidden />,
      run: () => void copyValue(s.variable)
    },
    separator,
    env && {
      id: 'reveal-env',
      label: t('Revelar o arquivo do ambiente'),
      icon: <FolderOpen size={14} aria-hidden />,
      shortcut: Shortcut.reveal,
      run: () => revealFile(env.file)
    },
  ]
  useMenuCommands(
    'Secrets',
    secret
      ? secretEntries(secret).map((e) =>
          e && typeof e === 'object' && 'label' in e && 'id' in e
            ? { ...e, label: `${secret.variable}: ${e.label}` }
            : e
        )
      : [],
    { shortcuts: true }
  )
  const shownValue = secret && env && revealed?.key === keyOf(env.id, secret.variable) ? revealed.value : null

  return (
    <div className="flex h-full">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex shrink-0 flex-wrap items-end gap-4 border-b border-border px-4 py-3">
          {!inventory ? (
            <div className="flex items-center gap-3 text-xs text-muted">
              <Button size="sm" icon={<FolderOpen size={14} aria-hidden />} onClick={open}>
                {t('Abrir workspace…')}
              </Button>
              {result && !result.ok && <span className="text-danger">{result.message}</span>}
            </div>
          ) : (
            <ContextSelector
              label={t('Escopo dos segredos')}
              fields={[
                {
                  label: t('Ambiente'),
                  ariaLabel: t('Ambiente dos segredos'),
                  value: env?.id ?? '',
                  status: env
                    ? counts.missing
                      ? 'warn'
                      : counts.plaintext + counts.unmarked
                        ? 'error'
                        : 'ok'
                    : undefined,
                  onChange: (id) => {
                    setEnvId(id)
                    setSelected(null)
                    setEditing(null)
                  },
                  options: inventory.environments.map((e) => ({ value: e.id, label: e.name }))
                }
              ]}
            />
          )}
          {inventory && (
            <div className="flex items-center gap-1">
              <Button size="sm" icon={<Plus size={14} aria-hidden />} onClick={() => void createEnvironment()}>
                {t('Novo ambiente')}
              </Button>
              {env && (
                <>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Pencil size={14} aria-hidden />}
                    disabled={!!env.problem || !!env.shared}
                    title={env.shared ? SHARED_HINT : undefined}
                    onClick={() => void renameEnvironment()}
                  >
                    {t('Renomear')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Trash2 size={14} aria-hidden />}
                    disabled={!!env.problem || !!env.shared}
                    title={env.shared ? SHARED_HINT : undefined}
                    onClick={() => void deleteEnvironment()}
                  >
                    {t('Excluir ambiente')}
                  </Button>
                </>
              )}
            </div>
          )}
          <div className="ml-auto flex h-8 items-center gap-2 rounded-[var(--radius-control)] border border-border bg-elevated px-2.5 text-xs">
            <KeyRound size={14} className={engineRunning ? 'text-success' : 'text-muted'} aria-hidden />
            <span>{t('Secrets Engine')}</span>
            <Badge tone={engineRunning ? 'success' : engine?.status === 'error' ? 'danger' : 'neutral'}>
              {engineLabel}
            </Badge>
            <Button
              size="sm"
              variant="ghost"
              disabled={services.busy !== null || engine?.status === 'starting'}
              onClick={services.toggleEngine}
            >
              {engineRunning ? t('Desligar') : t('Ligar mock')}
            </Button>
          </div>
        </div>

        {!inventory ? (
          <EmptyState
            icon={<KeyRound size={20} aria-hidden />}
            title={t('Nenhum workspace aberto')}
            description={t('Abra o workspace para ver os segredos de cada ambiente.')}
          />
        ) : !env ? (
          <EmptyState
            icon={<KeyRound size={20} aria-hidden />}
            title={t('Nenhum ambiente no workspace')}
            description={t('Ambientes são arquivos environments/*.env.json; variáveis com isSecret ficam aqui.')}
          >
            <Button size="sm" icon={<Plus size={14} aria-hidden />} onClick={() => void createEnvironment()}>
              {t('Novo ambiente')}
            </Button>
          </EmptyState>
        ) : (
          <div className="min-h-0 flex-1 overflow-auto">
            {env.secrets.length === 0 ? (
              <p className="flex items-center gap-2 px-4 py-3 text-xs text-muted">
                <CircleCheck size={14} className="text-success" aria-hidden />
                {t('{name} não tem segredos. Marque uma variável como segredo para guardá-la fora do Git.', { name: env.name })}
              </p>
            ) : (
              <>
                <div className="flex flex-wrap gap-3 px-4 py-2 text-xs text-muted" aria-label={t('Resumo dos segredos')}>
                  <span className="text-success">{t('{n} configurado', { n: counts.configured, plural: '{n} configurados' })}</span>
                  <span className={counts.missing ? 'text-warning' : ''}>{t('{n} pendente', { n: counts.missing, plural: '{n} pendentes' })}</span>
                  <span className={counts.plaintext + counts.unmarked ? 'text-danger' : ''}>
                    {t('{n} exposto no arquivo versionado', { n: counts.plaintext + counts.unmarked, plural: '{n} expostos no arquivo versionado' })}
                  </span>
                </div>
                <table className={table.root} aria-label={t('Segredos de {name}', { name: env.name })}>
                  <thead className={table.head}>
                    <tr>
                      <th className={table.th}>{t('Variável')}</th>
                      <th className={table.th}>{t('Estado')}</th>
                      <th className={table.th}>{t('Descrição')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {env.secrets.map((s) => (
                      <tr
                        key={s.variable}
                        className={cx(table.row, 'cursor-pointer', selected === s.variable && 'bg-accent/10')}
                        onClick={() => setSelected(s.variable)}
                        {...ctx.bind(t('Segredo {variable}', { variable: s.variable }), () => secretEntries(s))}
                      >
                        <td className={table.td}>
                          <button
                            type="button"
                            className="min-h-6 font-mono text-fg"
                            aria-pressed={selected === s.variable}
                            onClick={(e) => {
                              e.stopPropagation()
                              setSelected(s.variable)
                            }}
                          >
                            {s.variable}
                          </button>
                          {s.shared && (
                            <Badge className="ml-2" title={SHARED_HINT}>
                              {t('Compartilhado')}
                            </Badge>
                          )}
                        </td>
                        <td className={table.td}>
                          <Badge tone={STATE[s.state].tone} title={STATE[s.state].hint}>
                            {s.state === 'configured' ? (
                              <CircleCheck size={11} aria-hidden />
                            ) : (
                              <TriangleAlert size={11} aria-hidden />
                            )}
                            {STATE[s.state].label}
                          </Badge>
                          {s.generated && (
                            <Badge className="ml-1" title={t('O VVPost gerou este valor (secrets gen ou o botão Gerar).')}>
                              {t('Gerado')}
                            </Badge>
                          )}
                        </td>
                        <td className={`${table.td} text-muted`}>{s.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
            <div className="mt-4 flex items-center gap-2 px-4 py-2">
              <h3 className="text-[13px] font-semibold">{t('Variáveis de {name}', { name: env.name })}</h3>
              <span className="text-xs text-muted">{env.file}</span>
              <Button
                size="sm"
                className="ml-auto"
                icon={<Plus size={14} aria-hidden />}
                disabled={!!env.problem || !!env.shared}
                title={env.shared ? SHARED_HINT : undefined}
                onClick={() => setEditing('')}
              >
                {t('Nova variável')}
              </Button>
            </div>
            {env.problem && (
              <ErrorNotice
                compact
                className="mx-4 mb-2"
                title={t('Ambiente fora do schema')}
                code="SCHEMA_INVALID"
                message={t('{file} não passa no schema ({problem}).', { file: env.file, problem: env.problem })}
                location={env.file}
                hint={t('Corrija o arquivo para editar este ambiente no app; um segredo em texto puro precisa voltar a __REQUIRED_SECRET__, com o valor no vault local.')}
              />
            )}
            {env.variables.length === 0 ? (
              <p className="px-4 text-xs text-muted">{t('Nenhuma variável ainda.')}</p>
            ) : (
              <table className={table.root} aria-label={t('Variáveis de {name}', { name: env.name })}>
                <thead className={table.head}>
                  <tr>
                    <th className={table.th}>{t('Variável')}</th>
                    <th className={table.th}>{t('Tipo')}</th>
                    <th className={table.th}>{t('Valor')}</th>
                    <th className={table.th}>{t('Descrição')}</th>
                    <th className={`${table.th} w-20`}>
                      <span className="sr-only">{t('Ações')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {env.variables.map((v) => (
                    <tr key={v.name} className={cx(table.row, editing === v.name && 'bg-accent/10')}>
                      <td className={`${table.td} font-mono`}>
                        {v.name}
                        {v.shared && (
                          <Badge className="ml-2 font-sans" title={SHARED_HINT}>
                            {t('Compartilhado')}
                          </Badge>
                        )}
                      </td>
                      <td className={`${table.td} text-muted`}>{v.isSecret ? t('segredo') : TYPE_LABEL[v.type]}</td>
                      <td className={`${table.td} font-mono break-all`}>
                        {v.value !== undefined ? (
                          String(v.value)
                        ) : (
                          <span className="tracking-widest text-muted" aria-label={t('valor oculto')}>
                            ••••••
                          </span>
                        )}
                      </td>
                      <td className={`${table.td} text-muted`}>{v.description}</td>
                      <td className={table.td}>
                        <span className="flex gap-1">
                          <button
                            type="button"
                            className="rounded p-1.5 text-muted hover:text-fg disabled:opacity-40"
                            disabled={!!env.problem || !!v.shared}
                            title={v.shared ? SHARED_HINT : undefined}
                            aria-label={t('Editar {name}', { name: v.name })}
                            onClick={() => setEditing(v.name)}
                          >
                            <Pencil size={13} aria-hidden />
                          </button>
                          <button
                            type="button"
                            className="rounded p-1.5 text-muted hover:text-danger disabled:opacity-40"
                            disabled={!!env.problem || !!v.shared}
                            title={v.shared ? SHARED_HINT : undefined}
                            aria-label={t('Excluir {name}', { name: v.name })}
                            onClick={() => void deleteVariable(v.name)}
                          >
                            <Trash2 size={13} aria-hidden />
                          </button>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <EnvironmentSettings
              key={env.id}
              env={env}
              field={settingsFocus?.field}
              {...(settingsFocus && { focus: settingsFocus.n })}
              readOnly={env.shared ? SHARED_HINT : env.problem ? t('Corrija o arquivo para editar este ambiente no app.') : undefined}
              onSave={(op, done) => edit([op], done)}
            />
            <Readiness environmentId={env.id} />
            <SensitiveFields />
          </div>
        )}
      </div>

      {ctx.menu}
      {dialog.element}
      <InspectorPanel id="secrets" title={t('Inspector')}>
        {editing !== null && env ? (
          <InspectorSection title={editing ? t('Variável {editing}', { editing }) : t('Nova variável em {name}', { name: env.name })}>
            <VariableForm
              key={`${env.id}/${editing}`}
              environment={env}
              {...(editing &&
                env.variables.find((v) => v.name === editing) && {
                  variable: env.variables.find((v) => v.name === editing)!
                })}
              taken={env.variables.map((v) => v.name)}
              onSave={(op) =>
                edit([op], editing ? t('{name} salva em {file}.', { name: op.name, file: env.file }) : t('{name} criada em {name2}.', { name: op.name, name2: env.name }))
              }
              onCancel={() => setEditing(null)}
            />
          </InspectorSection>
        ) : secret && env && inventory ? (
          <>
            <InspectorSection title={secret.variable}>
              <Field label={t('Referência')}>
                <span className="font-mono text-cyan">{`{{${secret.variable}}}`}</span>
              </Field>
              <Field label={t('Escopo')}>{env.name}</Field>
              <Field label={t('Declarado em')}>
                <span className="font-mono" title={env.file}>
                  {env.file}
                </span>
              </Field>
              <Field label={t('Valor em')}>
                <span className="font-mono">
                  {secret.state === 'configured' || secret.state === 'missing' ? inventory.storeFile : env.file}
                </span>
              </Field>
              <Field label={t('Estado')}>
                <Badge tone={STATE[secret.state].tone}>{STATE[secret.state].label}</Badge>
              </Field>
              <p className="mt-2 text-xs text-muted">{STATE[secret.state].hint}</p>
            </InspectorSection>
            <InspectorSection title={t('Valor')}>
              <SecretField
                label={secret.variable}
                hasValue={secret.state !== 'missing'}
                revealPolicy={REVEAL_POLICY}
                placeholder={secret.placeholder}
                editRequest={editRequest}
                onReveal={secret.state === 'configured' && !shownValue ? () => void reveal(secret.variable) : undefined}
                onCopy={secret.state === 'configured' ? () => void copyValue(secret.variable) : undefined}
                onSet={
                  secret.state === 'missing'
                    ? (v) => setValue(secret.variable, v)
                    : secret.state === 'configured'
                      ? (v) => replaceValue(secret.variable, v)
                      : undefined
                }
              />
              {(secret.state === 'missing' || secret.state === 'configured') && (
                <GenerateSecret
                  key={`${env.id}/${secret.variable}`}
                  label={secret.variable}
                  rotate={!!secret.generated}
                  blocked={
                    env.protected
                      ? t('Ambiente protegido (produção): o valor vem da pessoa.')
                      : secret.shared
                        ? SHARED_HINT
                        : secret.state === 'configured' && !secret.generated
                          ? t('O valor foi gravado por uma pessoa: o VVPost não gera por cima.')
                          : null
                  }
                  onGenerate={(input) => generateValue(secret.variable, !!secret.generated, input)}
                />
              )}
              {shownValue !== null && (
                <div className="mt-2 flex flex-col gap-1" role="status">
                  <code
                    className="rounded-[var(--radius-control)] border border-warning/40 bg-warning/10 px-2 py-1.5 font-mono text-xs break-all text-fg"
                    aria-label={t('Valor de {variable}', { variable: secret.variable })}
                  >
                    {shownValue}
                  </code>
                  <span className="flex items-center gap-2 text-[11px] text-muted">
                    {t('Some em {seconds} s.', { seconds: REVEAL_MS / 1000 })}
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<EyeOff size={13} aria-hidden />}
                      onClick={() => setRevealed(null)}
                    >
                      {t('Ocultar agora')}
                    </Button>
                  </span>
                </div>
              )}
            </InspectorSection>
            <InspectorSection title={t('Permissões')}>
              <Field label={t('Revelar')}>
                {secret.state === 'configured' ? t('com confirmação, por {seconds} s', { seconds: REVEAL_MS / 1000 }) : t('não se aplica')}
              </Field>
              <Field label={t('Copiar')}>
                {secret.state === 'configured' ? t('com confirmação; limpa em 30 s') : t('não se aplica')}
              </Field>
              <Field label={t('Gravar')}>
                {secret.state === 'missing'
                  ? t('só escrita')
                  : secret.state === 'configured'
                    ? t('substituir, com confirmação; só escrita')
                    : t('fora do app')}
              </Field>
            </InspectorSection>
          </>
        ) : (
          <EmptyState
            title={t('Nenhum segredo selecionado')}
            description={t('Escolha uma variável para ver escopo, origem e estado.')}
          />
        )}
      </InspectorPanel>
    </div>
  )
}
