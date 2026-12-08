import { RefreshCw } from 'lucide-react'
import type { Meta, Portal } from '../types'

const minute = 60_000
const hour = 60 * minute
const day = 24 * hour

const istDateFormat = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

const istDateTimeFormat = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

function validPastTimestamp(value?: string, now = Date.now()): { ts: number; futureSkew: boolean; hasRaw: boolean } {
  const raw = value?.trim() || ''
  if (!raw) return { ts: NaN, futureSkew: false, hasRaw: false }
  const ts = Date.parse(raw)
  if (!Number.isFinite(ts)) return { ts: NaN, futureSkew: false, hasRaw: true }
  const futureSkew = ts - now > minute
  return { ts, futureSkew, hasRaw: true }
}

export function portalStatusText(portal: Portal, now = Date.now()): string {
  const { ts, futureSkew, hasRaw } = validPastTimestamp(portal.lastSynced, now)
  const validTimestamp = Number.isFinite(ts) && !futureSkew
  if (portal.status === 'ok') {
    return validTimestamp ? 'Last sync succeeded' : 'Last sync succeeded (time unknown)'
  }
  if (portal.status === 'cached' && portal.error) {
    return 'Sync failed; retained results shown'
  }
  if (portal.status === 'cached') {
    if (validTimestamp) return 'Using cached results'
    if (hasRaw) return 'Using cached results (time unknown)'
    return 'Not synced yet'
  }
  if (portal.status === 'error') return 'Sync failed; no cached results'
  return 'Not synced yet'
}

export function relativeSyncTime(timestamp: Date, now = Date.now()): string {
  const age = now - timestamp.getTime()
  if (age < -minute) return 'unknown (clock skew)'
  if (age < minute) return 'just now'
  if (age < hour) return `${Math.floor(age / minute)}m ago`
  if (age < day) return `${Math.floor(age / hour)}h ago`
  if (age < 7 * day) return `${Math.floor(age / day)}d ago`
  return istDateFormat.format(timestamp)
}

function formatIstDetailTimestamp(value?: string, now = Date.now()): string {
  const { ts, futureSkew, hasRaw } = validPastTimestamp(value, now)
  if (!hasRaw) return 'Never'
  if (!Number.isFinite(ts)) return 'Unknown (invalid timestamp)'
  if (futureSkew) return `Unknown (clock skew: ${istDateTimeFormat.format(ts)} IST)`
  return `${istDateTimeFormat.format(ts)} IST`
}

export type SyncAnnouncement = { tone: 'ok' | 'error'; text: string } | null

export function SyncStatusBar({ meta, sync, syncing, syncStatus }: { meta: Meta; sync: () => void; syncing: boolean; syncStatus?: SyncAnnouncement }) {
  const now = Date.now()
  const portals = meta.portals ?? []
  const portalUpdates = portals.map(portal => {
    const parsed = validPastTimestamp(portal.lastSynced, now)
    return {
      portal,
      timestamp: parsed.ts,
      futureSkew: parsed.futureSkew,
      hasRaw: parsed.hasRaw,
      validPast: Number.isFinite(parsed.ts) && !parsed.futureSkew,
      failed: portal.status === 'error' || (portal.status === 'cached' && !!portal.error),
    }
  })

  const latestSync = portalUpdates.reduce((latest, { timestamp, validPast }) => (
    validPast && timestamp > latest ? timestamp : latest
  ), -Infinity)
  const hasFutureSkew = portalUpdates.some(update => update.futureSkew)
  const failed = portalUpdates.filter(update => update.failed).map(update => update.portal)
  const lagging = Number.isFinite(latestSync)
    ? portalUpdates.filter(update => !update.failed && update.validPast && latestSync - update.timestamp > 15 * minute).length
    : 0
  const hasOk = portals.some(portal => portal.status === 'ok')
  const hasCachedWithTime = portals.some(portal => portal.status === 'cached' && !portal.error && !!portal.lastSynced?.trim())

  const hasIssues = failed.length > 0 || lagging > 0 || hasFutureSkew || syncStatus?.tone === 'error'
  const dotTone = syncing ? 'syncing' : failed.length > 0 || syncStatus?.tone === 'error' ? 'error' : lagging > 0 || hasFutureSkew ? 'warn' : Number.isFinite(latestSync) || hasOk ? 'ok' : 'idle'
  const latestUpdate = Number.isFinite(latestSync) ? new Date(latestSync) : null
  const refreshText = syncing ? 'Syncing...' : import.meta.env.VITE_CF_DEPLOY ? 'Refresh listings' : 'Sync all portals'

  return (
    <div className="sync-wrap">
      <div className="sync-bar">
        <span className={`sync-dot sync-dot--${dotTone}`} aria-hidden="true" />
        <small className={hasIssues ? 'muted sync-warning' : 'muted'} aria-live="polite" aria-atomic="true">
          {syncing ? (
            'Syncing…'
          ) : (
            <>
              {latestUpdate
                ? <>Updated <time dateTime={latestUpdate.toISOString()}>{relativeSyncTime(latestUpdate, now)}</time></>
                : hasFutureSkew
                  ? 'Sync time unknown (clock skew)'
                  : failed.length > 0
                    ? 'Sync failed'
                    : hasOk
                      ? 'Synced (time unknown)'
                      : hasCachedWithTime
                        ? 'Cached (time unknown)'
                        : 'Not synced yet'}
              {failed.length > 0 && ` · ${failed.length} failed`}
              {lagging > 0 && ` · ${lagging} lagging behind latest`}
              {syncStatus?.text && ` · ${syncStatus.text}`}
            </>
          )}
        </small>
        <details className="portals">
          <summary>Portal sync status</summary>
          <div className="portals-popover">
            {failed.length > 0 && (
              <div className="notice">
                <strong>Sync failed for these portals. Retained listings may be stale.</strong>
                {failed.map(portal => <div key={portal.name}>{portal.name} · Last successful sync: {formatIstDetailTimestamp(portal.lastSynced, now)}</div>)}
              </div>
            )}
            {portals.map(portal => {
              const parsed = validPastTimestamp(portal.lastSynced, now)
              const isLagging = !portal.error && portal.status !== 'error' && Number.isFinite(latestSync) && Number.isFinite(parsed.ts) && !parsed.futureSkew && latestSync - parsed.ts > 15 * minute
              return (
                <span key={portal.name}>
                  {portal.name}: {portalStatusText(portal, now)}
                  {isLagging ? ' (lagging behind latest)' : ''}
                  {portal.lastSynced && ` · Last successful sync: ${formatIstDetailTimestamp(portal.lastSynced, now)}`}
                </span>
              )
            })}
          </div>
        </details>
        <button type="button" onClick={sync} disabled={syncing} aria-label={refreshText} title={refreshText}>
          <RefreshCw size={14} className={syncing ? 'spin' : ''} aria-hidden="true" />
          <span className="sync-btn-label">{refreshText}</span>
        </button>
      </div>
    </div>
  )
}
