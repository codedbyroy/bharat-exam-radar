import { describe, expect, it } from 'vitest'
import { reconcileBookmarks, reconcileSavedJobs } from './App'
import type { Job } from './types'

describe('reconcileBookmarks', () => {
 it('replays only newer saves and removes, deduplicating IDs', () => {
  const incoming = [1, '1', 2]
  const mutations = [
   { id: 3, saved: true, sequence: 1 },
   { id: '2', saved: false, sequence: 2 },
   { id: 1, saved: false, sequence: 3 },
   { id: '1', saved: true, sequence: 4 },
  ]
  expect(reconcileBookmarks(incoming, mutations, 1)).toEqual(['1'])
  expect(incoming).toEqual([1, '1', 2])
 })
})

describe('reconcileSavedJobs', () => {
 it('preserves newer saves and removes newer deletions from stale snapshots', () => {
  const job = (id: string | number, title: string): Job => ({ id, title, organization: 'Org', category: 'Exam' })
  const incoming = [job(1, 'stale'), job(2, 'removed'), job(3, 'unchanged')]
  const previous = [job('1', 'new save'), job(4, 'new job')]
  const mutations = [
   { id: 3, saved: false, sequence: 1 },
   { id: '2', saved: false, sequence: 2 },
   { id: 1, saved: true, sequence: 3 },
   { id: '4', saved: true, sequence: 4 },
   { id: 4, saved: false, sequence: 5 },
   { id: 4, saved: true, sequence: 6 },
  ]
  expect(reconcileSavedJobs(incoming, previous, mutations, 1)).toEqual([previous[0], incoming[2], previous[1]])
  expect(incoming.map(item => item.id)).toEqual([1, 2, 3])
 })
})
