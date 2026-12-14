import { useRef, useState } from 'react'
import { Paperclip, X } from 'lucide-react'
import type { PluginChatAttachSpec } from '@shared/ipc'
import { cx, formatBytes, IconButton } from '../../design-system'
import { t } from '../../i18n'

/** Um arquivo escolhido na caixa do chat, já em base64, como vai ao plugin (params.attachments). */
export interface ChatAttachment {
  name: string
  type: string
  size: number
  data: string
}

function base64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let out = ''
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(out)
}

/**
 * Os anexos da caixa: o clipe abre o seletor, e colar uma imagem na caixa também anexa. O que passa do teto da página
 * (quantos e o tamanho) não entra, com o motivo em `problem`.
 */
export function useChatAttachments(spec: PluginChatAttachSpec | undefined) {
  const [files, setFiles] = useState<ChatAttachment[]>([])
  const [problem, setProblem] = useState<string | null>(null)
  const add = async (list: Iterable<File>) => {
    if (!spec) return
    setProblem(null)
    const novos: ChatAttachment[] = []
    for (const f of list) {
      if (files.length + novos.length >= spec.max) {
        setProblem(t('Até {n} anexos por mensagem.', { n: spec.max }))
        break
      }
      if (f.size > spec.maxBytes) {
        setProblem(t('{name} passa de {size}.', { name: f.name, size: formatBytes(spec.maxBytes) }))
        continue
      }
      // A imagem colada vem sem nome de arquivo útil ("image.png"): ganha a hora, para duas não terem o mesmo.
      const name = f.name && f.name !== 'image.png' ? f.name : `colada-${Date.now()}.${(f.type.split('/')[1] || 'png').replace(/\W/g, '')}`
      novos.push({ name, type: f.type, size: f.size, data: base64(await f.arrayBuffer()) })
    }
    if (novos.length) setFiles((atual) => [...atual, ...novos])
  }
  return {
    spec,
    files,
    problem,
    add,
    remove: (i: number) => setFiles((atual) => atual.filter((_, k) => k !== i)),
    clear: () => {
      setFiles([])
      setProblem(null)
    },
    /** O colar da caixa de texto: imagem ou arquivo copiado vira anexo; texto segue para a caixa. */
    onPaste: (e: React.ClipboardEvent) => {
      if (!spec) return
      const colados = Array.from(e.clipboardData.files)
      if (!colados.length) return
      e.preventDefault()
      void add(colados)
    }
  }
}

export type ChatAttachmentsState = ReturnType<typeof useChatAttachments>

/** O clipe: abre o seletor de arquivos com o accept da página. */
export function AttachButton({ state, disabled }: { state: ChatAttachmentsState; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  if (!state.spec) return null
  return (
    <>
      <IconButton label={t('Anexar arquivo')} className="h-6 w-6" disabled={disabled || state.files.length >= state.spec.max} onClick={() => input.current?.click()}>
        <Paperclip size={13} aria-hidden />
      </IconButton>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        aria-label={t('Arquivos para anexar')}
        {...(state.spec.accept && { accept: state.spec.accept })}
        onChange={(e) => {
          const escolhidos = Array.from(e.target.files ?? [])
          e.target.value = ''
          void state.add(escolhidos)
        }}
      />
    </>
  )
}

/** Os anexos escolhidos, cada um com o tamanho e o X para tirar, e o motivo do que não entrou. */
export function AttachChips({ state }: { state: ChatAttachmentsState }) {
  if (!state.files.length && !state.problem) return null
  return (
    <div className="flex flex-wrap items-center gap-1" aria-label={t('Anexos')}>
      {state.files.map((f, i) => (
        <span key={`${f.name}-${i}`} className={cx('inline-flex items-center gap-1 rounded border border-border px-1.5 text-[11px] text-muted')}>
          <Paperclip size={10} aria-hidden />
          {f.name} · {formatBytes(f.size)}
          <button type="button" aria-label={t('Tirar {name}', { name: f.name })} className="text-faint hover:text-fg" onClick={() => state.remove(i)}>
            <X size={10} aria-hidden />
          </button>
        </span>
      ))}
      {state.problem && <span className="text-[11px] text-danger">{state.problem}</span>}
    </div>
  )
}
