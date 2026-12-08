import { RefreshCw } from 'lucide-react'
import type { Meta, Portal } from '../types'
export function portalStatusText(portal: Portal, timestamp = validSyncTime(portal.lastSynced, Date.now())): string {
 if (portal.status === 'ok') return timestamp === null ? 'Last sync succeeded (sync time unknown)' : 'Last sync succeeded'
 if (portal.status === 'cached' && portal.error) return 'Sync failed; retained results shown'
 if (portal.status === 'cached' && timestamp !== null) return 'Using cached results'
 if (portal.status === 'cached' && portal.lastSynced) return 'Using cached results (sync time unknown)'
 if (portal.status === 'cached') return 'Not synced yet · Cached results shown (sync time unknown)'
 if (portal.status === 'error') return 'Sync failed; no cached results'
 return 'Not synced yet'
}
const minute = 60_000
const hour = 60 * minute
const day = 24 * hour
const lagThresholdMs = 15 * minute
const clockSkew = 'unknown (clock skew)'
const portalDateFormat = new Intl.DateTimeFormat('en-IN', {
 timeZone: 'Asia/Kolkata',
 day: 'numeric',
 month: 'short',
 year: 'numeric',
 hour: 'numeric',
 minute: '2-digit',
})

function validSyncTime(value: string | undefined, now: number): number | null {
 const timestamp = Date.parse(value ?? '')
 return Number.isFinite(timestamp) && timestamp <= now ? timestamp : null
}

function portalSyncTime(value: string | undefined, timestamp: number | null): string {
 if (timestamp !== null) return `${portalDateFormat.format(timestamp)} IST`
 return value ? clockSkew : 'Never'
}

function relativeSyncTime(timestamp: Date, now: number): string {
 const age = now - timestamp.getTime()
 if (age < minute) return 'just now'
 if (age < hour) return `${Math.floor(age / minute)}m ago`
 if (age < day) return `${Math.floor(age / hour)}h ago`
 if (age < 7 * day) return `${Math.floor(age / day)}d ago`
 return timestamp.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' })
}

export function SyncStatusBar({ meta, sync, syncing, syncStatus }: { meta: Meta; sync: ()=>void; syncing: boolean; syncStatus?: string }) {
 const portals = meta.portals ?? []
 const now = Date.now()
 const portalUpdates = portals.map(portal => ({
  portal,
  timestamp: validSyncTime(portal.lastSynced, now),
  failed: portal.status === 'error' || (portal.status === 'cached' && !!portal.error),
 }))
 const latestSync = portalUpdates.reduce((latest, { timestamp }) => (
  Math.max(latest, timestamp ?? -Infinity)
 ), -Infinity)
 const failed = portalUpdates.filter(update => update.failed)
 const lagging = portalUpdates.filter(({ timestamp, failed }) => (
  !failed && timestamp !== null && latestSync - timestamp > lagThresholdMs
 )).length
 const hasClockSkew = portalUpdates.some(({ portal, timestamp }) => !!portal.lastSynced && timestamp === null)
 const hasIssues = failed.length > 0 || lagging > 0 || hasClockSkew
 const latestUpdate = Number.isFinite(latestSync) ? new Date(latestSync) : null
 const dotStatus = failed.length ? 'failed' : lagging || hasClockSkew ? 'stale' : latestUpdate ? 'current' : 'idle'
 const refreshText = syncing ? 'Syncing...' : import.meta.env.VITE_CF_DEPLOY ? 'Refresh listings' : 'Sync all portals'

 return (
  <div id="network" className="sync-wrap">
   <div className="sync-bar">
    <span className="sync-dot" data-status={dotStatus} aria-hidden="true" />
    <small className={hasIssues ? 'muted sync-warning' : 'muted'} aria-live="polite" aria-atomic="true">
     {syncing ? 'Syncing… · ' : syncStatus && `${syncStatus} · `}
     {latestUpdate ? <>Most recent portal update: <time dateTime={latestUpdate.toISOString()} title={portalSyncTime(undefined, latestSync)}>{relativeSyncTime(latestUpdate, now)}</time></> : hasClockSkew ? `Most recent portal update: ${clockSkew}` : 'Not synced yet'}
     {failed.length > 0 && ` · ${failed.length} failed`}
     {lagging > 0 && ` · ${lagging} lagging behind latest`}
    </small>
    <button type="button" onClick={sync} disabled={syncing} aria-label={refreshText} title={refreshText}>
     <RefreshCw aria-hidden="true" size={14} className={syncing ? 'spin' : ''} />
     <span className="sync-btn-label">{refreshText}</span>
    </button>
   </div>
   <details className="portals">
    <summary>Portal sync status</summary>
    {failed.length > 0 && (
     <div className="wrap notice">
      <strong>Sync failed for these portals. Retained listings may be stale.</strong>
      {failed.map(({ portal, timestamp }) => <div key={portal.name}>{portal.name} · Last successful sync: {portalSyncTime(portal.lastSynced, timestamp)}</div>)}
     </div>
    )}
    {portalUpdates.map(({ portal, timestamp }) => (
     <span key={portal.name}>{portal.name}: {portalStatusText(portal, timestamp)}{portal.lastSynced && ` · Last successful sync: ${portalSyncTime(portal.lastSynced, timestamp)}`}</span>
    ))}
   </details>
  </div>
 )
}
