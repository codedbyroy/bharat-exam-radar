import { RefreshCw } from 'lucide-react'
import type { Meta, Portal } from '../types'
export function portalStatusText(portal: Portal): string {
 if (portal.status === 'ok') return 'Last sync succeeded'
 if (portal.status === 'cached' && portal.error) return 'Sync failed; retained results shown'
 if (portal.status === 'cached' && Number.isFinite(Date.parse(portal.lastSynced ?? ''))) return 'Using cached results'
 if (portal.status === 'error') return 'Sync failed; no cached results'
 return 'Not synced yet'
}
const minute = 60_000
const hour = 60 * minute
const day = 24 * hour
const staleThresholdMs = 3 * 60 * 60 * 1000

function relativeSyncTime(timestamp: Date): string {
 const age = Date.now() - timestamp.getTime()
 if (age < 0) {
  const remaining = -age
  if (remaining < hour) return `in ${Math.max(1, Math.floor(remaining / minute))}m`
  if (remaining < day) return `in ${Math.floor(remaining / hour)}h`
  if (remaining < 7 * day) return `in ${Math.floor(remaining / day)}d`
  return timestamp.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
 }
 if (age < minute) return 'just now'
 if (age < hour) return `${Math.floor(age / minute)}m ago`
 if (age < day) return `${Math.floor(age / hour)}h ago`
 if (age < 7 * day) return `${Math.floor(age / day)}d ago`
 return timestamp.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

export function SyncStatusBar({ meta, sync, syncing, syncStatus }: { meta: Meta; sync: ()=>void; syncing: boolean; syncStatus?: string }) {
 const portals = meta.portals ?? []
 const portalUpdates = portals.map(portal => ({
  portal,
  timestamp: Date.parse(portal.lastSynced ?? ''),
  failed: portal.status === 'error' || (portal.status === 'cached' && !!portal.error),
 }))
 const latestSync = portalUpdates.reduce((latest, { timestamp }) => (
  timestamp > latest ? timestamp : latest
 ), -Infinity)
 const failed = portalUpdates.filter(update => update.failed).map(update => update.portal)
 const now = Date.now()
 const stale = portalUpdates.filter(({ portal, timestamp, failed }) => (
  !failed && (portal.status !== 'ok' || !Number.isFinite(timestamp) ||
   latestSync - timestamp >= hour || now - timestamp >= staleThresholdMs)
 )).length
 const hasIssues = failed.length > 0 || stale > 0
 const latestUpdate = Number.isFinite(latestSync) ? new Date(latestSync) : null
 const dotStatus = failed.length ? 'failed' : stale ? 'stale' : latestUpdate ? 'current' : 'idle'
 const refreshText = syncing ? 'Syncing...' : import.meta.env.VITE_CF_DEPLOY ? 'Refresh listings' : 'Sync all portals'

 return (
  <div className="sync-wrap" id="network">
   <div className="sync-bar">
    <span className="sync-dot" data-status={dotStatus} aria-hidden="true" />
    <small className={hasIssues ? 'muted sync-warning' : 'muted'} aria-live="polite" aria-atomic="true">
     {syncing ? 'Syncing… · ' : syncStatus && `${syncStatus} · `}
     {latestUpdate ? <>Most recent portal update: <time dateTime={latestUpdate.toISOString()}>{relativeSyncTime(latestUpdate)}</time></> : 'Not synced yet'}
     {failed.length > 0 && ` · ${failed.length} failed`}
     {stale > 0 && ` · ${stale} stale`}
    </small>
    <button type="button" onClick={sync} disabled={syncing} aria-label={refreshText} title={refreshText}>
     <RefreshCw aria-hidden="true" size={14} className={syncing ? 'spin' : ''} />
     <span className="sync-btn-label">{refreshText}</span>
    </button>
    <details className="portals">
     <summary>Portal sync status</summary>
     {failed.length > 0 && (
      <div className="wrap notice" role="status">
       <strong>Sync failed for these portals. Retained listings may be stale.</strong>
       {failed.map(portal => <div key={portal.name}>{portal.name} · Last successful sync: {portal.lastSynced ? new Date(portal.lastSynced).toLocaleString() : 'Never'}</div>)}
      </div>
     )}
     {portals.map(portal => (
      <span key={portal.name}>{portal.name}: {portalStatusText(portal)}{portal.lastSynced && ` · Last successful sync: ${new Date(portal.lastSynced).toLocaleString()}`}</span>
     ))}
    </details>
   </div>
  </div>
 )
}
