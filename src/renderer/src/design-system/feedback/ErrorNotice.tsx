import { useEffect, type ReactNode } from 'react'
import { track } from '../../lib/ux-study'
import { CircleAlert, CircleSlash, KeyRound, Settings2 } from 'lucide-react'
import type { ConfigFix } from '@shared/ipc'
import { navigate } from '../../lib/navigate'
import { cx } from '../cx'
import { Badge } from '../primitives/Badge'
import { Button } from '../primitives/Button'
import { describeError } from './errors'
import { configDestination } from './config-destination'

/**
 * Padrão único de erro: título, causa, categoria e localização, e a
 * próxima ação. Os módulos passam o código e a mensagem do motor; a categoria, a cor e a dica vêm
 * de describeError, então o mesmo erro tem a mesma cara em todo lugar. Todo erro de configuração
 * leva à tela onde se corrige (configDestination): o `fix` do motor (o ambiente que não libera
 * escrita no banco, o conector sem baseUrl, a política da organização) ou, sem ele, o que o código
 * e a mensagem dizem (o segredo sem valor leva ao cofre, o plugin que falta a Extensões). A mensagem
 * vira link e ganha o botão.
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
  /** Onde corrigir, como o motor disse (HttpError.fix, o erro do nó); null: a tela já dá a ação certa (sem atalho). */
  fix?: ConfigFix | null
  compact?: boolean
  className?: string
}) {
  const d = describeError(props.code)
  const destination = props.fix === null ? null : configDestination(props.code, props.message, props.fix, props.environmentId)
  const openConfig = destination ? () => navigate(destination.target) : undefined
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
      {openConfig ? (
        <button
          type="button"
          className="break-words text-left text-fg/90 underline decoration-dotted underline-offset-2 hover:decoration-solid"
          title={destination!.title}
          onClick={openConfig}
        >
          {props.message}
        </button>
      ) : (
        <p className="break-words text-fg/90">{props.message}</p>
      )}
      <p className="text-muted">{props.hint ?? destination?.hint ?? d.hint}</p>
      {(props.actions || openConfig) && (
        <div className="flex flex-wrap gap-2 pt-1">
          {openConfig && (
            <Button
              size="sm"
              icon={destination!.target.module === 'secrets' && !('section' in destination!.target && destination!.target.section) ? <KeyRound size={13} aria-hidden /> : <Settings2 size={13} aria-hidden />}
              title={destination!.title}
              onClick={openConfig}
            >
              {destination!.label}
            </Button>
          )}
          {props.actions}
        </div>
      )}
    </div>
  )
}
