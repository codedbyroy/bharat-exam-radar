import { describe, expect, it } from 'vitest'
import { reconcileBookmarks } from './App'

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
