import { useCallback, useEffect, useRef, useState } from 'react'
import { FileCode, Save, TriangleAlert } from 'lucide-react'
import type { CodeFile } from '@shared/ipc'
import { Button, CodeEditor, EmptyState, useToast, type CodeLanguage } from '../../../design-system'
import { sameText, useDiskChange } from '../../../lib/disk-changes'
import { filesChanged, type DocTab } from '../docs'
import { t } from '../../../i18n'

/** O destaque que o editor tem para a extensão; o resto abre como texto. */
export function languageOf(file: string): CodeLanguage {
  const ext = file.slice(file.lastIndexOf('.') + 1).toLowerCase()
  if (ext === 'json' || ext === 'jsonc') return 'json'
  if (ext === 'py') return 'python'
  if (['js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'mts', 'cts'].includes(ext)) return 'javascript'
  return 'text'
}

const kb = (size: number) => `${Math.ceil(size / 1024)} KB`

/**
 * Aba de um arquivo do código do projeto (o grupo Código do Explorador, docs/interface.md): o texto num editor, Ctrl+S
 * salva. Gravação de fora com a aba limpa relê sozinha; com mudanças na aba, avisa em vez de sobrescrever.
 */
export default function FileTab(props: { file: string; tab: DocTab }) {
  const notify = useToast()
  const [file, setFile] = useState<CodeFile | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [outside, setOutside] = useState(false)
  const latest = useRef({ text, saved: '' })
  latest.current = { text, saved: file?.text ?? '' }
  const { setDirty } = props.tab

  const load = useCallback(() => {
    void window.vvpost.codeFiles({ op: 'read', file: props.file }).then((r) => {
      if (!r.ok) return setError(r.message)
      setError(null)
      setOutside(false)
      setFile(r.value)
      setText(r.value.text)
    })
  }, [props.file])
  useEffect(load, [load])

  const editable = !!file && !file.binary && !file.tooLarge
  const dirty = editable && !sameText(text, file.text)
  useEffect(() => setDirty(dirty), [dirty, setDirty])

  useDiskChange(
    (f) => f === props.file || f.endsWith(`/${props.file}`),
    () =>
      void window.vvpost.codeFiles({ op: 'read', file: props.file }).then((r) => {
        if (!r.ok) return
        const { text: current, saved } = latest.current
        if (sameText(r.value.text, saved)) return
        if (sameText(current, saved)) load()
        else setOutside(true)
      })
  )

  const save = async () => {
    if (!file || !dirty || !file.version) return
    const r = await window.vvpost.codeFiles({ op: 'write', file: props.file, text, version: file.version })
    if (!r.ok) return notify(t('Não foi possível salvar: {message}', { message: r.message }), 'danger')
    notify(t('Salvo em {file}', { file: r.value.file }), 'success')
    setFile({ ...file, text, version: r.value.version })
    filesChanged()
  }

  if (error) return <EmptyState icon={<TriangleAlert size={20} aria-hidden />} title={t('Não foi possível abrir {file}', { file: props.file })} description={error} />
  if (!file) return <EmptyState icon={<FileCode size={20} aria-hidden />} title={t('Abrindo {file}…', { file: props.file })} />
  if (!editable) {
    return (
      <EmptyState
        icon={<FileCode size={20} aria-hidden />}
        title={props.file}
        description={file.binary ? t('Arquivo binário ({size}): abra num programa próprio.', { size: kb(file.size) }) : t('Arquivo grande demais para o editor ({size}).', { size: kb(file.size) })}
      />
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col" aria-label={t('Arquivo {file}', { file: props.file })}>
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-2 text-xs">
        <FileCode size={14} className="text-accent" aria-hidden />
        <span className="min-w-0 flex-1 truncate font-medium" title={props.file}>
          {props.file}
        </span>
        <Button size="sm" variant="primary" icon={<Save size={14} aria-hidden />} disabled={!dirty} onClick={() => void save()}>
          {t('Salvar')}
        </Button>
      </div>
      {outside && (
        <div role="alert" className="flex shrink-0 items-center gap-2 border-b border-border bg-warning/10 px-4 py-1.5 text-xs">
          <TriangleAlert size={14} className="shrink-0 text-warning" aria-hidden />
          <span className="min-w-0 flex-1">{t('{file} mudou fora do app e a aba tem mudanças não salvas.', { file: props.file })}</span>
          <Button size="sm" onClick={load} title={t('Descarta as mudanças da aba')}>
            {t('Recarregar do disco')}
          </Button>
        </div>
      )}
      <div
        className="min-h-0 flex-1 p-3"
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
            e.preventDefault()
            void save()
          }
        }}
      >
        <CodeEditor value={text} onChange={setText} language={languageOf(props.file)} ariaLabel={t('Conteúdo de {file}', { file: props.file })} className="h-full" />
      </div>
    </div>
  )
}
