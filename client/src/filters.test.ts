import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFilters } from './App'
import { FilterSidebar } from './components/FilterSidebar'
import { defaultFilters } from './types'

describe('unverified filters', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('ignores stale centre and deadline URL parameters', () => {
    vi.stubGlobal('window', { location: { search: '?center=Patna&center=Delhi&sort=Closing+Soonest&status=Closing+Soon&search=teacher' } })
    expect(readFilters()).toMatchObject({ centers: [], sort: 'Latest', status: '', search: 'teacher' })
  })

  it('preserves supported URL filters', () => {
    vi.stubGlobal('window', { location: { search: '?sort=Most+Vacancies&status=Active' } })
    expect(readFilters()).toMatchObject({ sort: 'Most Vacancies', status: 'Active' })
  })

  it('labels and disables unsupported controls', () => {
    const html = renderToStaticMarkup(createElement(FilterSidebar, { filters: defaultFilters, setFilters: () => {}, clear: () => {} }))
    expect(html).toContain('EXAM CENTRE PREFERENCE (unavailable until verified)')
    expect(html).toMatch(/<button disabled="">Patna<\/button>/)
    expect(html).toContain('<option value="Closing Soonest" disabled="">Closing Soonest (unavailable until deadlines are verified)</option>')
    expect(html).toContain('<option value="Closing Soon" disabled="">Closing Soon (unavailable until deadlines are verified)</option>')
  })
})
