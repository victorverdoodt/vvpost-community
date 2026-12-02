import { X } from 'lucide-react'
import type { Flow } from '@shared/ipc'
import { planFlowRows } from '@vvpost/core/flows/dependencies'
import { t } from '../../i18n'
import { TagsField } from '../connectors/editor/fields'

const selectClass = 'w-full min-w-0 border px-2 py-1 text-xs'

/**
 * O dependsOn do fluxo, com nenhum nó selecionado (docs/flows.md, Ordem entre fluxos): os fluxos
 * (ou casos) que rodam antes deste no mesmo ambiente. Um ciclo ou um fluxo que sumiu aparece logo
 * abaixo, com a mesma mensagem que a execução daria.
 */
export function FlowDependencies({ flow, flows, onChange }: { flow: Flow; flows: readonly Flow[]; onChange(flow: Flow): void }) {
  const deps = flow.dependsOn ?? []
  const set = (next: string[]) => {
    const { dependsOn: _old, ...rest } = flow
    onChange(next.length ? { ...rest, dependsOn: next } : rest)
  }
  const options = flows
    .filter((f) => f.id !== flow.id)
    .flatMap((f) => [{ ref: f.id, label: f.name }, ...(f.cases ?? []).map((c) => ({ ref: `${f.id}#${c.id}`, label: `${f.name} · ${c.name}` }))])
    .filter((o) => !deps.includes(o.ref))
  const problem = deps.length ? planFlowRows([{ flow }], flows).errors[0]?.error : undefined
  return (
    <section aria-label={t('Ordem do fluxo')} className="mb-4 flex flex-col gap-2">
      <div>
        <h3 className="text-xs font-semibold text-fg">{t('Roda depois de')}</h3>
        <p className="mt-1 text-[11px] text-muted">
          {t('Fluxos que rodam antes deste, no mesmo ambiente, na tela de Testes, no vvpost run, no MCP e aqui. Se um deles não passar, este não roda.')}
        </p>
      </div>
      {deps.map((ref) => (
        <div key={ref} className="flex items-center gap-2 text-xs">
          <span className="min-w-0 flex-1 truncate font-mono" title={ref}>
            {ref}
          </span>
          <button type="button" className="text-muted hover:text-fg" aria-label={t('Tirar {ref}', { ref })} onClick={() => set(deps.filter((d) => d !== ref))}>
            <X size={12} aria-hidden />
          </button>
        </div>
      ))}
      <select
        aria-label={t('Adicionar fluxo que roda antes')}
        className={selectClass}
        value=""
        onChange={(e) => e.target.value && set([...deps, e.target.value])}
      >
        <option value="">{t('Adicionar fluxo…')}</option>
        {options.map((o) => (
          <option key={o.ref} value={o.ref}>
            {o.label} ({o.ref})
          </option>
        ))}
      </select>
      {problem && (
        <p role="alert" className="text-[11px] text-danger">
          {problem}
        </p>
      )}
    </section>
  )
}

/**
 * As tags (grupos) do fluxo, com nenhum nó selecionado: o vvpost run --tag/--exclude-tag e o filter
 * do MCP escolhem por elas. Cada caso do fluxo herda estas e soma as dele (no arquivo ou pelo MCP).
 */
export function FlowTags({ flow, onChange }: { flow: Flow; onChange(flow: Flow): void }) {
  return (
    <section aria-label={t('Tags do fluxo')} className="mb-4">
      <TagsField
        label={t('Tags')}
        value={flow.tags}
        onChange={(tags) => {
          const { tags: _old, ...rest } = flow
          onChange(tags ? { ...rest, tags } : rest)
        }}
        hint={t('Grupos do fluxo, separados por vírgula: vvpost run --tag smoke roda só eles, --exclude-tag tira. Os casos herdam.')}
      />
    </section>
  )
}
