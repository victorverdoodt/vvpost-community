import { locale } from '../i18n'
export function formatMs(ms: number): string {
  return ms < 1000 ? `${ms < 10 ? ms.toFixed(1) : Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s` // i18n-ignore: unidades
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB` // i18n-ignore: unidades
  return `${(bytes / 1024 / 1024).toFixed(1)} MB` // i18n-ignore: unidades
}

// Datas e horas no idioma da interface (Configurações → Idioma), não no do sistema.

/** Hora: 22:38:19. */
export function formatTime(at: number | Date): string {
  return new Date(at).toLocaleTimeString(locale())
}

/** Data e hora: 24/10/2026, 22:38:19. */
export function formatDateTime(at: number | Date): string {
  return new Date(at).toLocaleString(locale())
}
