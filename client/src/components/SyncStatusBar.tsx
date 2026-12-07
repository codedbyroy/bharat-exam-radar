import { RefreshCw } from 'lucide-react'
import type { Meta, Portal } from '../types'
export function portalStatusText(portal: Portal): string {
 if (portal.status === 'ok') return 'Last sync succeeded'
 if (portal.status === 'cached' && portal.error) return 'Sync failed; retained results shown'
 if (portal.status === 'error') return 'Sync failed; no cached results'
 return 'Not synced yet'
}
export function SyncStatusBar({ meta, sync, syncing }: { meta: Meta; sync: ()=>void; syncing: boolean }) {
 const failed = meta.portals?.filter(portal => portal.status === 'error' || (portal.status === 'cached' && portal.error)) || []
 const latestSync = (meta.portals ?? []).reduce((latest, portal) => {
  const timestamp = Date.parse(portal.lastSynced ?? '')
  return timestamp > latest ? timestamp : latest
 }, -Infinity)
 const freshness = Number.isFinite(latestSync)
  ? `Last sync: ${new Date(latestSync).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`
  : 'Not synced yet'
 return <div className="sync-wrap"><div className="sync-bar wrap"><div className="sync-title">PORTAL NETWORK</div>
 <small className="muted" aria-live="polite">{syncing ? 'Syncing...' : freshness}</small>
 <details className="portals"><summary>Portal sync status</summary>{failed.length > 0 && <div className="wrap notice" role="status"><strong>Sync failed for these portals. Retained listings may be stale.</strong>{failed.map(portal=><div key={portal.name}>{portal.name} · Last successful sync: {portal.lastSynced ? new Date(portal.lastSynced).toLocaleString() : 'Never'}</div>)}</div>}{meta.portals?.map(portal=><span key={portal.name}>{portal.name}: {portalStatusText(portal)}{portal.lastSynced && ` · Last successful sync: ${new Date(portal.lastSynced).toLocaleString()}`}</span>)}</details><button onClick={sync} disabled={syncing}><RefreshCw size={14} className={syncing?'spin':''}/>{syncing?'Syncing...':import.meta.env.VITE_CF_DEPLOY?'Refresh listings':'Sync all portals'}</button></div></div>
}
