export type EditorOp = 'inspect' | 'test' | 'capture' | 'build' | 'apply'
export type EngineAction =
  | { kind: 'list' | 'disable' }
  | {
      kind: 'enable'
      port: number
      token: string
      file: string
      allowed: EditorOp[]
    }
  | { kind: 'approve' | 'cancel'; id: string }
export interface EngineJob {
  id: string
  agent: string
  task: string
  operation: EditorOp
  scene: string
  revision: string
  expires: number
  status: 'pending' | 'running' | 'completed' | 'failed' | 'conflict' | 'unknown' | 'expired' | 'cancelled' | 'license' | 'unavailable'
  version?: string
  count?: number
  artifact?: string
  /** apply: branch vvpost/editor/<id> with the change, created next to the checkout without switching to it. */
  branch?: string
}
export interface EnginePanel {
  revision: string
  dirty: boolean
  projects: { file: string; engine: string; count: number }[]
  file?: string
  version?: string
  allowed?: EditorOp[]
  port?: number
  jobs: EngineJob[]
}
