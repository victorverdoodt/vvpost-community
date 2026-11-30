import { useEffect, type ReactNode } from 'react'
import { track } from '../../lib/ux-study'
import { CircleAlert, CircleSlash, KeyRound } from 'lucide-react'
import { navigate } from '../../lib/navigate'
import { cx } from '../cx'
import { Badge } from '../primitives/Badge'
import { Button } from '../primitives/Button'
import { describeError, missingVariable } from './errors'
import { t } from '../../i18n'

/**
 * Padrão único de erro: título, causa, categoria e localização, e a
 * próxima ação. Os módulos passam o código e a mensagem do motor; a categoria, a cor e a dica vêm
 * de describeError, então o mesmo erro tem a mesma cara em todo lugar. Um erro de segredo sem valor
 * (ou de variável que o ambiente não define) leva ao Secrets, no ambiente e na variável: a mensagem
 * vira link e ganha o botão "Abrir no cofre".
 */
export function ErrorNotice(props: {
  /** O que falhou, do ponto de vista do usuário ("Falha ao executar a requisição"). */
  title: string
  code: string
  /** Causa, como o motor descreveu. */
  message: string
  /** Onde: ambiente, nó, cenário, arquivo. */
  location?: string
  /** Próxima ação; sem ela, a dica padrão da categoria. */
  hint?: ReactNode
  /** Botões da próxima ação. */
  actions?: ReactNode
  /** Ambiente em que o erro aconteceu: o atalho para o Secrets abre nele. */
  environmentId?: string
  compact?: boolean
  className?: string
}) {
  const d = describeError(props.code)
  const missing = missingVariable(props.code, props.message)
  const openSecrets = missing
    ? () =>
        navigate({
          module: 'secrets',
          ...(props.environmentId && { environmentId: props.environmentId }),
          variable: missing.name
        })
    : undefined
  const secretsLabel = missing?.secret ? t('Abrir {name} no cofre', { name: missing.name }) : t('Definir {name} em Secrets', { name: missing?.name })
  // Teste com usuários: quais erros as pessoas viram, por categoria (sem a mensagem).
  useEffect(() => track('error-shown', { code: props.code, category: d.category }), [props.code, d.category])
  const Icon = d.tone === 'neutral' ? CircleSlash : CircleAlert
  return (
    <div
      role="alert"
      className={cx(
        'flex min-w-0 flex-col gap-1.5 rounded-[var(--radius-card)] border text-xs',
        d.tone === 'neutral' ? 'border-border bg-elevated' : 'border-danger/35 bg-danger/10',
        props.compact ? 'p-2' : 'p-3',
        props.className
      )}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Icon size={14} aria-hidden className={cx('shrink-0', d.tone === 'neutral' ? 'text-muted' : 'text-danger')} />
        <span className="font-semibold text-fg">{props.title}</span>
        <Badge tone={d.tone}>{d.category}</Badge>
        {props.location && <Badge>{props.location}</Badge>}
        <span className="font-mono text-[11px] text-faint">{props.code}</span>
      </div>
      {openSecrets ? (
        <button
          type="button"
          className="break-words text-left text-fg/90 underline decoration-dotted underline-offset-2 hover:decoration-solid"
          title={secretsLabel}
          onClick={openSecrets}
        >
          {props.message}
        </button>
      ) : (
        <p className="break-words text-fg/90">{props.message}</p>
      )}
      <p className="text-muted">{props.hint ?? d.hint}</p>
      {(props.actions || openSecrets) && (
        <div className="flex flex-wrap gap-2 pt-1">
          {openSecrets && (
            <Button size="sm" icon={<KeyRound size={13} aria-hidden />} onClick={openSecrets}>
              {missing?.secret ? t('Abrir no cofre') : t('Definir em Secrets')}
            </Button>
          )}
          {props.actions}
        </div>
      )}
    </div>
  )
}
