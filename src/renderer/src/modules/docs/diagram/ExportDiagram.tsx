import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { Button, SegmentedControl, useToast } from '../../../design-system'
import { renderMermaid } from '../../../design-system/content/Markdown'
import { exportFileName, pngSize, standaloneSvg, type DiagramFormat } from './diagram-export'
import { t } from '../../../i18n'

type Theme = 'dark' | 'light'
type Fill = 'transparent' | 'color'

const DEFAULT_BG: Record<Theme, string> = { dark: '#11141a', light: '#ffffff' }

/** O SVG no tema pedido: o escuro é o da prévia; o claro desenha de novo (um %%{init}%% do código vale mais). */
async function themedSvg(code: string, preview: string, theme: Theme): Promise<string | null> {
  if (theme === 'dark' || /^\s*%%\{\s*init/.test(code)) return preview
  const r = await renderMermaid(`%%{init: {"theme": "default"}}%%\n${code}`)
  return 'svg' in r ? r.svg : null
}

/** PNG pelo canvas: o SVG entra como imagem data: (nenhum script roda) e o fundo é pintado antes. */
async function toPng(svg: string, background: string | null, scale: number): Promise<string | null> {
  const size = pngSize(svg, scale)
  if (!size) return null
  const img = new Image()
  const bytes = new TextEncoder().encode(standaloneSvg(svg, null))
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  img.src = `data:image/svg+xml;base64,${btoa(binary)}`
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const g = canvas.getContext('2d')
  if (!g) return null
  if (background) {
    g.fillStyle = background
    g.fillRect(0, 0, size.width, size.height)
  }
  g.drawImage(img, 0, 0, size.width, size.height)
  return canvas.toDataURL('image/png').split(',')[1] ?? null
}

/** Botão Exportar do editor de diagramas: SVG ou PNG, tema escuro ou claro, fundo transparente ou de uma cor. */
export function ExportDiagram(props: { code: string; svg: string | null; label: string }) {
  const notify = useToast()
  const [open, setOpen] = useState(false)
  const [format, setFormat] = useState<DiagramFormat>('png')
  const [theme, setTheme] = useState<Theme>('light')
  const [fill, setFill] = useState<Fill>('color')
  const [color, setColor] = useState(DEFAULT_BG.light)
  const [scale, setScale] = useState('2')
  const [busy, setBusy] = useState(false)
  const panel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: KeyboardEvent | MouseEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !panel.current?.parentElement?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('keydown', close)
    window.addEventListener('mousedown', close)
    return () => {
      window.removeEventListener('keydown', close)
      window.removeEventListener('mousedown', close)
    }
  }, [open])

  const chooseTheme = (next: Theme) => {
    // A cor que ainda é a padrão do outro tema acompanha a troca.
    if (color === DEFAULT_BG[theme]) setColor(DEFAULT_BG[next])
    setTheme(next)
  }

  const save = async () => {
    if (!props.svg) return
    setBusy(true)
    try {
      const svg = await themedSvg(props.code, props.svg, theme)
      if (!svg) throw new Error(t('O diagrama tem erro e não foi desenhado.'))
      const background = fill === 'color' ? color : null
      const data = format === 'svg' ? standaloneSvg(svg, background) : await toPng(svg, background, Number(scale))
      if (!data) throw new Error(t('O diagrama não virou imagem.'))
      const r = await window.vvpost.saveResponse({
        fileName: exportFileName(props.label, format),
        data,
        encoding: format === 'svg' ? 'utf8' : 'base64',
        purpose: 'diagram'
      })
      if (r.ok) {
        notify(t('Diagrama exportado em {path}', { path: r.path }), 'success', { copy: r.path })
        setOpen(false)
      } else if (r.reason === 'error') notify(r.message, 'danger')
    } catch (err) {
      notify((err as Error).message, 'danger')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative">
      <Button size="sm" icon={<Download size={14} aria-hidden />} disabled={!props.svg} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {t('Exportar')}
      </Button>
      {open && (
        <div
          ref={panel}
          role="dialog"
          aria-label={t('Exportar diagrama')}
          className="absolute top-full right-0 z-20 mt-1 flex w-64 flex-col gap-2 rounded-card border border-border bg-elevated p-3 text-xs shadow-lg"
        >
          <span className="text-muted">{t('Formato')}</span>
          <SegmentedControl
            label={t('Formato')}
            size="xs"
            value={format}
            onChange={setFormat}
            options={[
              { value: 'png', label: 'PNG' },
              { value: 'svg', label: 'SVG' }
            ]}
          />
          <span className="text-muted">{t('Tema')}</span>
          <SegmentedControl
            label={t('Tema')}
            size="xs"
            value={theme}
            onChange={chooseTheme}
            options={[
              { value: 'light', label: t('Claro') },
              { value: 'dark', label: t('Escuro') }
            ]}
          />
          <span className="text-muted">{t('Fundo')}</span>
          <div className="flex items-center gap-2">
            <SegmentedControl
              label={t('Fundo')}
              size="xs"
              value={fill}
              onChange={setFill}
              options={[
                { value: 'color', label: t('Cor') },
                { value: 'transparent', label: t('Transparente') }
              ]}
            />
            <input
              type="color"
              aria-label={t('Cor do fundo')}
              value={color}
              disabled={fill !== 'color'}
              onChange={(e) => setColor(e.target.value)}
              className="h-6 w-8 cursor-pointer rounded border border-border bg-transparent disabled:opacity-40"
            />
          </div>
          {format === 'png' && (
            <>
              <span className="text-muted">{t('Escala')}</span>
              <SegmentedControl
                label={t('Escala')}
                size="xs"
                value={scale}
                onChange={setScale}
                options={[
                  { value: '1', label: '1×' },
                  { value: '2', label: '2×' },
                  { value: '3', label: '3×' }
                ]}
              />
            </>
          )}
          <Button size="sm" variant="primary" disabled={busy} onClick={() => void save()}>
            {t('Salvar arquivo…')}
          </Button>
        </div>
      )}
    </div>
  )
}
