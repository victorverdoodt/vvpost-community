import type { PluginCatalogItem, PluginInfo, PluginInstallPreview } from '@shared/ipc'

/** A single explicit Update click is sufficient only for an unchanged, verified trust boundary. */
export function quickUpdate(item: PluginCatalogItem, installed: PluginInfo | undefined, preview: PluginInstallPreview): boolean {
  const next = preview.plugin
  if (!next || !installed || installed.source !== 'user' || !item.installedFromHere || item.blocked || item.revoked ||
      !preview.canInstall || preview.problems.length || preview.conflicts?.length || preview.build?.installScripts.length ||
      item.id !== installed.id || next.id !== installed.id || next.version !== item.latest ||
      installed.version !== item.installed || installed.version !== preview.replaces) return false
  const stable = /^\d+\.\d+\.\d+$/
  if (!stable.test(next.version) || !stable.test(installed.version) ||
      next.version.localeCompare(installed.version, 'en', { numeric: true }) <= 0) return false
  const old = installed.origin
  const source = preview.origin
  const signature = installed.signature
  return old?.kind === 'catalog' && source.kind === 'catalog' &&
    old.registry === item.source.url && source.registry === old.registry &&
    old.repository === item.repository && source.repository === old.repository &&
    signature?.status === 'trusted' && preview.signature.status === 'trusted' &&
    !!signature.publicKey && signature.publicKey === preview.signature.publicKey &&
    signature.fingerprintPq === preview.signature.fingerprintPq &&
    JSON.stringify(installed.permissions) === JSON.stringify(next.permissions)
}
