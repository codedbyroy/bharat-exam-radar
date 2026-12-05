import { RefreshCw } from 'lucide-react'
import type { Meta, Portal } from '../types'
export function portalStatusText(portal: Portal): string {
 if (portal.status === 'ok') return 'Last sync succeeded'
 if (portal.status === 'cached' && portal.error) return 'Sync failed; retained results shown'
 if (portal.status === 'error') return 'Sync failed; no cached results'
 return 'Not synced yet'
}
export function SyncStatusBar({ meta, sync, syncing }: { meta: Meta; sync: ()=>void; syncing: boolean }) {
 return <div className="sync-wrap"><div className="sync-bar wrap"><div className="sync-title">PORTAL NETWORK</div><details className="portals"><summary>Portal sync status</summary>{meta.portals?.map(portal=><span key={portal.name}>{portal.name}: {portalStatusText(portal)}{portal.lastSynced && ` · Last successful sync: ${new Date(portal.lastSynced).toLocaleString()}`}</span>)}</details><button onClick={sync} disabled={syncing}><RefreshCw size={14} className={syncing?'spin':''}/>{syncing?'Syncing...':'Sync all portals'}</button></div></div>
}
