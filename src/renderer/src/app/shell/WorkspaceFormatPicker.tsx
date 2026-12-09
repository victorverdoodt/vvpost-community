import { cx } from '../../design-system'
import { t } from '../../i18n'

export type WorkspaceFormatChoice = 'depois' | 'unico' | 'central' | 'hibrido' | 'separados'

/**
 * O passo "Como organizar" do assistente de workspace novo (docs/git-workspace.md, Formatos do workspace): cada formato
 * diz onde ficam a documentação, o VVPost e o código, em uma frase, com um desenho curto da árvore. O mesmo que o
 * vvpost git setup <formato> e o project_git { op: "setup" }.
 */
export function formats(): { id: WorkspaceFormatChoice; name: string; when: string; tree: string }[] {
  return [
    { id: 'unico', name: t('Um repositório só'), when: t('Docs, VVPost e código no mesmo Git. Cada projeto é uma pasta com a doc dele; o Compartilhado fica na raiz. Bom para monorepo.'), tree: 'repo/ ─ loja/ ─ estoque/' },
    { id: 'central', name: t('Docs central e código em repositórios separados'), when: t('Um Git com a documentação e o VVPost de todos os projetos; o código de cada um num Git próprio (pasta codigo), sem as docs.'), tree: 'docs/ ─ loja/codigo (git) ─ estoque/codigo (git)' },
    { id: 'hibrido', name: t('Base compartilhada e projetos que estendem'), when: t('O Compartilhado é o repositório base da organização; cada projeto tem o Git dele, com o VVPost e o código, e herda da base.'), tree: 'base/ ─ loja/ (git, extends) ─ estoque/ (git)' },
    { id: 'separados', name: t('Vários repositórios, cada um com o seu VVPost'), when: t('Cada projeto é um repositório completo; o workspace só junta todos para abrir, buscar e rodar juntos.'), tree: 'loja/ (git) ─ estoque/ (git)' },
    { id: 'depois', name: t('Decidir depois'), when: t('Começa com um projeto só; a árvore do Workspace no Explorador oferece o Git de cada projeto quando precisar.'), tree: '' }
  ]
}

export function WorkspaceFormatPicker(props: { value: WorkspaceFormatChoice; onChange: (v: WorkspaceFormatChoice) => void; projects: string; onProjects: (v: string) => void }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-muted">{t('Como organizar o workspace')}</span>
      <div role="radiogroup" aria-label={t('Formato do workspace')} className="flex flex-col gap-1.5">
        {formats().map((f) => (
          <label key={f.id} className={cx('flex cursor-pointer gap-2.5 rounded-[var(--radius-control)] border p-2', f.id === props.value ? 'border-accent bg-accent/10' : 'border-border hover:bg-border/40')}>
            <input type="radio" name="format" value={f.id} checked={f.id === props.value} onChange={() => props.onChange(f.id)} className="mt-0.5" />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="font-medium text-fg">{f.name}</span>
              <span className="text-muted">{f.when}</span>
              {f.tree && <span className="font-mono text-[10px] text-faint">{f.tree}</span>}
            </span>
          </label>
        ))}
      </div>
      {props.value !== 'depois' && (
        <label className="flex flex-col gap-1">
          <span className="text-muted">{t('Projetos para criar já nesse formato (separados por vírgula, opcional)')}</span>
          <input value={props.projects} onChange={(e) => props.onProjects(e.target.value)} placeholder={t('Loja, Estoque')} className="h-7 rounded-[var(--radius-control)] border border-border bg-transparent px-2" />
        </label>
      )}
    </div>
  )
}
