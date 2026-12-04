import { createContext, useContext, type ReactNode } from 'react'
import { t } from '../../i18n'

/** Peças do formulário do inspector, divididas entre o Inspector e os editores de nó próprios (QueryNode). */

export const controlClass = 'min-w-0 border px-2 py-1 text-xs disabled:opacity-50'
export const selectClass = `w-full ${controlClass}`

/** Propriedade do nó apontada pelo erro da última execução (`request.url`, `python.code`...). */
export const InvalidProperty = createContext<string | undefined>(undefined)

/** O caminho do arquivo do fluxo como o formulário chama o campo. */
export function propertyLabel(path: string): string {
  const [, group, rest] = /^(?:request|python|condition|plugin)\.([A-Za-z]+)(?:[.[](.*))?$/.exec(path) ?? []
  const name = rest?.replace(/\]$/, '')
  switch (group) {
    case 'url':
      return 'URL'
    case 'connector':
      return t('Conector')
    case 'endpoint':
      return 'Endpoint'
    case 'body':
      return t('Corpo')
    case 'headers':
      return name ? `header ${name}` : 'Headers'
    case 'query':
      return name ? `query ${name}` : 'Query'
    case 'pathParams':
      return name ? t('parâmetro {name}', { name: `{${name}}` }) : t('Parâmetros')
    case 'poll':
      return t('Polling')
    case 'code':
      return t('Script Python')
    case 'version':
      return t('Python mínimo')
    case 'target':
      return t('Valor testado')
    case 'expected':
      return t('Esperado')
    case 'config':
      return name ? t('campo {name}', { name }) : t('Configuração')
    default:
      return path
  }
}

export const matches = (invalid: string | undefined, path: string) =>
  !!invalid && (invalid === path || invalid.startsWith(`${path}.`) || invalid.startsWith(`${path}[`))

/**
 * Área de um campo do nó: com o erro da última execução apontando para ela, a borda e a
 * mensagem ficam em vermelho. "Ir para a propriedade" foca o campo.
 */
export function Prop({ path, children }: { path: string; children: ReactNode }) {
  const invalid = useContext(InvalidProperty)
  const hit = matches(invalid, path)
  return (
    <div
      data-property={path}
      aria-invalid={hit || undefined}
      className={hit ? 'rounded-[var(--radius-control)] outline outline-1 outline-offset-2 outline-danger' : undefined}
    >
      {children}
      {hit && (
        <p className="mt-1 text-[11px] text-danger" role="note">
          {t('O erro da última execução vem de {x}.', { x: propertyLabel(invalid!) })}
        </p>
      )}
    </div>
  )
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs">
      <span className="text-muted">{label}</span>
      {children}
      {hint && <span className="text-[11px] text-muted">{hint}</span>}
    </label>
  )
}
