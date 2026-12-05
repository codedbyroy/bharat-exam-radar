import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { deadline, matchesCenter, readFilters } from './App'
import { FilterSidebar } from './components/FilterSidebar'
import { defaultFilters } from './types'

describe('centre and deadline filters', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('restores centre and deadline URL parameters', () => {
    vi.stubGlobal('window', { location: { search: '?center=Patna&center=Delhi+NCR&sort=Closing+Soonest&status=Closing+Soon&search=teacher' } })
    expect(readFilters()).toMatchObject({ centers: ['Patna', 'Delhi NCR'], sort: 'Closing Soonest', status: 'Closing Soon', search: 'teacher' })
  })

  it('enables controls when data is available', () => {
    const html = renderToStaticMarkup(createElement(FilterSidebar, { filters: defaultFilters, setFilters: () => {}, clear: () => {}, hasCenters: true, hasDeadlines: true }))
    expect(html).toContain('EXAM CENTRE PREFERENCE')
    expect(html).toMatch(/<button class="">Patna<\/button>/)
    expect(html).toContain('<option value="Closing Soonest">Closing Soonest</option>')
    expect(html).toContain('<option value="Closing Soon">Closing Soon</option>')
  })

  it('matches Delhi NCR to both centre spellings', () => {
    expect(matchesCenter('Delhi NCR', 'Delhi')).toBe(true)
    expect(matchesCenter('Delhi NCR', 'Delhi NCR')).toBe(true)
    expect(matchesCenter('Delhi NCR', 'Patna')).toBe(false)
  })

  it('disables controls without data and sorts invalid deadlines last', () => {
    const html = renderToStaticMarkup(createElement(FilterSidebar, { filters: defaultFilters, setFilters: () => {}, clear: () => {}, hasCenters: false, hasDeadlines: false }))
    expect(html).toMatch(/<button disabled="" class="">Patna<\/button>/)
    expect(html).toContain('<option value="Closing Soon" disabled="">Closing Soon</option>')
    expect(deadline('invalid')).toBe(Infinity)
    expect(deadline('2026-12-31')).toBeLessThan(deadline(undefined))
  })
})
