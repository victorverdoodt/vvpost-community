import { useEffect, useRef, useState } from 'react'
import type { PluginChatOption } from '@shared/ipc'
import { WORKSPACE_CHANGED } from '../../panels/useWorkspace'

const CHANGED = 'vvpost:project-preferences'
type ProjectPreferences = { dir: string | null; options: PluginChatOption[] }

export function useProjectPreferences() {
  const [project, setProject] = useState<ProjectPreferences | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const version = useRef(0)
  async function refresh(dir?: string, options?: Record<string, string>) {
    const id = ++version.current
    setSaving(true)
    setError('')
    const result = await window.vvpost.pluginChat({
      pluginId: 'vvpost', pageId: 'central', op: 'action',
      params: { action: 'project-settings', dir, options }
    })
    if (id !== version.current) return
    setSaving(false)
    if (result.ok) {
      setProject(result.value as ProjectPreferences)
      if (options) window.dispatchEvent(new CustomEvent(CHANGED, { detail: result.value }))
    }
    else setError(result.message)
  }
  useEffect(() => {
    const load = () => {
      setProject(null)
      void refresh()
    }
    const sync = (event: Event) => {
      const next = (event as CustomEvent<ProjectPreferences>).detail
      setProject(p => p?.dir === next.dir ? next : p)
    }
    window.addEventListener(CHANGED, sync)
    load()
    window.addEventListener(WORKSPACE_CHANGED, load)
    return () => { version.current++; window.removeEventListener(CHANGED, sync); window.removeEventListener(WORKSPACE_CHANGED, load) }
  }, [])
  const dir = project?.dir
  return {project, dir, error, saving, refresh}
}
