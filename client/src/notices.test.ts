import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { eligibilityMatches, matchesProfile } from './App'
import { JobCard } from './components/JobCard'
import { JobDetailModal } from './components/JobDetailModal'
import { SyncStatusBar } from './components/SyncStatusBar'
import { emptyProfile, type Job } from './types'

const job: Job = { id: '1', title: 'Exam notice', organization: 'Board', category: 'SSC', qualification: [], minAge: 0, maxAge: 0, state: 'All India', notificationUrl: 'https://example.org/notice', applyUrl: 'https://example.org/notice' }
describe('notice presentation', () => {
 it('includes unknown eligibility in personalised results', () => {
  expect(eligibilityMatches(job, 'Graduate', '')).toBe(true)
  expect(eligibilityMatches(job, '', 25)).toBe(true)
  expect(matchesProfile(job, { ...emptyProfile, age: 25 })).toBe(true)
  expect(matchesProfile({ ...job, minAge: 18, maxAge: 30 }, { ...emptyProfile, age: 25 })).toBe(true)
 })
 it('labels unknown details and suppresses a duplicate application link', () => {
  const card = renderToStaticMarkup(createElement(JobCard, { job, bookmarked: false, onBookmark: () => {}, onOpen: () => {} }))
  const detail = renderToStaticMarkup(createElement(JobDetailModal, { job, close: () => {}, bookmarked: false, onBookmark: () => {} }))
  expect(card).toContain('Location: All India')
  expect(card).toContain('Eligibility unknown')
  expect(card).toContain('Deadline unknown')
  expect(detail).toContain('Unknown. Refer to the official notification.')
  expect(card).not.toContain('% MATCH')
  expect(detail).toContain('Status: Unknown')
  expect(detail).toContain('Qualification: Unknown')
  expect(detail).toContain('Unverified lead')
  const dated = renderToStaticMarkup(createElement(JobDetailModal, { job: { ...job, importantDates: [{ label: 'Exam date', date: '2026-12-31' }] }, close: () => {}, bookmarked: false, onBookmark: () => {} }))
  expect(dated).toContain('Exam date')
  expect(dated).toContain('<span>Last date to apply</span><strong>Unknown</strong>')
  expect(detail).toContain('View source notice')
  expect(detail).not.toContain('View source-provided application link')
  expect(renderToStaticMarkup(createElement(JobDetailModal, { job: { ...job, applyUrl: 'https://example.org/apply' }, close: () => {}, bookmarked: false, onBookmark: () => {} }))).toContain('View source-provided application link')
 })
 it('distinguishes failed syncs and displays last successful sync', () => {
  const html = renderToStaticMarkup(createElement(SyncStatusBar, { meta: { portals: [ { name: 'A', status: 'cached', error: 'failed', lastSynced: '2026-01-01T00:00:00Z' }, { name: 'B', status: 'error' }, { name: 'C', status: 'cached' } ] }, sync: () => {}, syncing: false }))
  expect(html).toContain('Sync failed; retained results shown')
  expect(html).toContain('Sync failed; no cached results')
  expect(html).toContain('Last successful sync:')
  expect(html).toContain('Not synced yet')
  expect(html).toContain('Retained listings may be stale')
  expect(html).toContain('B · Last successful sync: Never')
  expect(html).not.toContain('online')
 })
})
