import { useEffect, useState } from 'react'
import { RotateCcw, SlidersHorizontal } from 'lucide-react'
import { categories, centers, defaultFilters, qualifications, states, type Filters } from '../types'
import { useI18n } from '../i18n'

export const urgencyFilters = [['today', 'Expiring Today'], ['week', 'This Week']] as const
type Urgency = typeof urgencyFilters[number][0]
export type NoticeFilters = Filters & { urgency?: Urgency }

function selectedCategory(filters: Filters): string {
  return filters.categories[0] || filters.category || ''
}

export function isInvalidAgeInput(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return false
  if (!/^\d+$/.test(trimmed)) return true
  const num = Number(trimmed)
  return !Number.isInteger(num) || num < 16 || num > 100
}

export function getActiveFilters(
  filters: NoticeFilters,
  setFilters: (filters: NoticeFilters) => void,
  baseline: NoticeFilters = defaultFilters,
) {
  const activeCategory = selectedCategory(filters)
  const baseCategory = selectedCategory(baseline)

  return [
   ...urgencyFilters.filter(([id]) => filters.urgency !== baseline.urgency && filters.urgency === id).map(([, label]) => ({
    label,
    remove: () => setFilters({ ...filters, urgency: baseline.urgency }),
   })),
   ...(filters.includeNational !== baseline.includeNational ? [{ label: 'Exclude All-India exams', remove: () => setFilters({ ...filters, includeNational: baseline.includeNational }) }] : []),
   ...(filters.level !== baseline.level ? [{ label: `level: ${filters.level}`, remove: () => setFilters({ ...filters, level: baseline.level }) }] : []),
   ...(filters.bookmarked !== baseline.bookmarked ? [{ label: 'Bookmarked only', remove: () => setFilters({ ...filters, bookmarked: baseline.bookmarked }) }] : []),
   ...(filters.hideExpired !== baseline.hideExpired ? [{ label: filters.hideExpired ? 'Hide expired openings' : 'Include expired openings', remove: () => setFilters({ ...filters, hideExpired: baseline.hideExpired }) }] : []),
   ...(filters.sort !== baseline.sort ? [{ label: `sort: ${filters.sort}`, remove: () => setFilters({ ...filters, sort: baseline.sort }) }] : []),
   ...(activeCategory && activeCategory !== baseCategory ? [{
    label: activeCategory,
    remove: () => setFilters({ ...filters, category: baseCategory, categories: baseCategory ? [baseCategory] : [] }),
   }] : []),
   ...filters.centers.filter(center => !baseline.centers.includes(center)).map(center => ({
    label: center,
    remove: () => setFilters({ ...filters, centers: filters.centers.filter(value => value !== center) }),
   })),
   ...(['state', 'qualification', 'age', 'status', 'search'] as const).filter(key => filters[key] !== baseline[key]).map(key => ({
    label: `${key}: ${filters[key] || 'All'}`,
    remove: () => setFilters({ ...filters, [key]: baseline[key] }),
   })),
   ...(filters.reservation !== baseline.reservation ? [{ label: `reservation: ${filters.reservation}`, remove: () => setFilters({ ...filters, reservation: baseline.reservation }) }] : []),
   ...(filters.women ? [{ label: filters.women === 'friendly' ? 'women-friendly' : 'women-only', remove: () => setFilters({ ...filters, women: baseline.women }) }] : []),
  ]
}

interface FilterSidebarProps {
  filters: NoticeFilters
  setFilters: (filters: NoticeFilters) => void
  clear: () => void
  hasCenters: boolean
  hasDeadlines: boolean
  baseline?: Filters
  onAgeInvalidChange?: (invalid: boolean) => void
}

const statusOptions: readonly [string, string][] = [
  ['Open Now (Active & Closing Soon)', 'confirmed_open'],
  ['All Recruitment Notices (incl. Upcoming & Unverified)', 'openings'],
  ['Active (excl. Closing Soon)', 'active'],
  ['Closing Soon', 'closing_soon'],
  ['Upcoming', 'upcoming'],
  ['Unverified', 'unverified'],
  ['Admit Card', 'admit_card'],
  ['Result', 'result'],
]

export function FilterSidebar({ filters: f, setFilters: set, clear, hasCenters, hasDeadlines, baseline, onAgeInvalidChange }: FilterSidebarProps) {
  const { t } = useI18n()
  const [ageDraft, setAgeDraft] = useState(f.age)
  useEffect(() => {
    setAgeDraft(f.age)
    onAgeInvalidChange?.(false)
  }, [f.age, onAgeInvalidChange])

  const activeFilterCount = getActiveFilters(f, set, baseline).length
  const activeCategory = selectedCategory(f)
  const normStatus = f.status.trim().toLowerCase().replace(/[\s-]+/g, '_')
  const selectStatusValue = f.urgency === 'today' ? '__urgency_today__' : f.urgency === 'week' ? '__urgency_week__' : normStatus
  const ageInvalid = isInvalidAgeInput(ageDraft)

  const handleAgeChange = (raw: string) => {
    setAgeDraft(raw)
    const invalid = isInvalidAgeInput(raw)
    onAgeInvalidChange?.(invalid)
    if (!invalid) {
      const trimmed = raw.trim()
      set({ ...f, age: trimmed ? String(Number(trimmed)) : '' })
    }
  }

  const clearAgeDraft = () => {
    setAgeDraft('')
    onAgeInvalidChange?.(false)
    if (f.age) set({ ...f, age: '' })
  }

  const handleClearAll = () => {
    setAgeDraft('')
    onAgeInvalidChange?.(false)
    clear()
  }

  return (
    <aside className="filter-panel">
      <div className="filter-heading">
        <div><SlidersHorizontal size={17} /> <strong>Filters{activeFilterCount > 0 && ` (${activeFilterCount})`}</strong></div>
        {(activeFilterCount > 0 || ageInvalid) && (
          <button type="button" className="text-button" onClick={handleClearAll}>
            <RotateCcw size={13} /> {t('clearFilters')}
          </button>
        )}
      </div>
      <div className="filter-body">
        <div className="filter-section">
          <label>LEVEL</label>
          <div className="filter-segment">
            {(['All', 'National', 'State'] as const).map(v => (
              <button aria-pressed={f.level === v} className={f.level === v ? 'active' : ''} onClick={() => set({ ...f, level: v })} key={v}>{v}</button>
            ))}
          </div>
        </div>
        <div className="filter-section">
          <label htmlFor="state">STATE / UT</label>
          <select id="state" value={f.state} onChange={e => set({ ...f, state: e.target.value })}>
            <option value="">All states &amp; UTs</option>
            {states.map(x => <option key={x} value={x}>{x}</option>)}
          </select>
          <div className="chips">
            {['Uttar Pradesh', 'Bihar', 'Rajasthan', 'Delhi', 'Maharashtra'].map(x => (
              <button key={x} aria-pressed={f.state === x} className={f.state === x ? 'active' : ''} onClick={() => set({ ...f, state: f.state === x ? '' : x })}>{x}</button>
            ))}
          </div>
        </div>
        <div className="filter-section">
          <label>EXAM CATEGORY</label>
          <div className="chips">
            <button aria-pressed={!activeCategory} className={!activeCategory ? 'active' : ''} onClick={() => set({ ...f, category: '', categories: [] })}>All</button>
            {categories.map(x => (
              <button key={x} aria-pressed={activeCategory === x} className={activeCategory === x ? 'active' : ''} onClick={() => set({ ...f, category: activeCategory === x ? '' : x, categories: activeCategory === x ? [] : [x] })}>{x}</button>
            ))}
          </div>
        </div>
        <div className="filter-section">
          <label>EXAM CENTRE PREFERENCE</label>
          <div className="chips">
            {centers.map(x => (
              <button key={x} disabled={!hasCenters} aria-pressed={f.centers.includes(x)} className={f.centers.includes(x) ? 'active' : ''} onClick={() => set({ ...f, centers: f.centers.includes(x) ? f.centers.filter(c => c !== x) : [...f.centers, x] })}>{x}</button>
            ))}
          </div>
        </div>
        <div className="filter-section">
          <label htmlFor="qualification">QUALIFICATION</label>
          <select id="qualification" value={f.qualification} onChange={e => set({ ...f, qualification: e.target.value })}>
            <option value="">Any qualification</option>
            {qualifications.map(x => <option key={x} value={x}>{x}</option>)}
          </select>
        </div>
        <p className="filter-helper">Selected eligibility filters exclude notices with unknown requirements.</p>
        <div className="filter-section">
          <label htmlFor="age">ASPIRANT AGE</label>
          <input
            id="age"
            type="number"
            min="16"
            max="100"
            placeholder="Enter your age"
            aria-invalid={ageInvalid || undefined}
            aria-describedby={ageInvalid ? 'filter-age-error' : undefined}
            value={ageDraft}
            onChange={e => handleAgeChange(e.target.value)}
          />
          {ageInvalid && (
            <div id="filter-age-error" className="filter-error" role="status">
              <span>Enter a whole age between 16 and 100.</span>{' '}
              <button type="button" className="text-button" onClick={clearAgeDraft}>Clear</button>
            </div>
          )}
        </div>
        <div className="filter-section">
          <label htmlFor="reservation">{t('reservationLabel').toUpperCase()}</label>
          <select id="reservation" value={f.reservation} onChange={e => set({ ...f, reservation: e.target.value })}>
            <option value="General">{t('general')}</option>
            <option value="SC">{t('sc')}</option>
            <option value="ST">{t('st')}</option>
            <option value="OBC">{t('obc')}</option>
            <option value="EWS">{t('ews')}</option>
            <option value="Ex-Servicemen">{t('exServicemen')}</option>
          </select>
          <p className="filter-helper">Uses age relaxation for the selected category (SC/ST +5, OBC +3).</p>
        </div>
        <div className="filter-section">
          <label>{t('womenFriendly').toUpperCase()} / {t('womenOnly').toUpperCase()}</label>
          <div className="chips">
            <button aria-pressed={f.women === 'friendly'} className={f.women === 'friendly' ? 'active' : ''} onClick={() => set({ ...f, women: f.women === 'friendly' ? '' : 'friendly' })}>{t('womenFriendly')}</button>
            <button aria-pressed={f.women === 'only'} className={f.women === 'only' ? 'active' : ''} onClick={() => set({ ...f, women: f.women === 'only' ? '' : 'only' })}>{t('womenOnly')}</button>
          </div>
        </div>
        <div className="filter-section">
          <label htmlFor="status">STATUS</label>
          <select id="status" value={selectStatusValue} onChange={e => set({ ...f, urgency: undefined, status: e.target.value })}>
            {f.urgency === 'today' && <option value="__urgency_today__" disabled>Expiring Today (status bar)</option>}
            {f.urgency === 'week' && <option value="__urgency_week__" disabled>This Week (status bar)</option>}
            <option value="">All statuses</option>
            {statusOptions.map(([label, value]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <p className="filter-helper">Synced with the top status bar. Open Now includes confirmed Active and Closing Soon applications; Upcoming and Unverified notices are separated.</p>
        </div>
        <div className="filter-section">
          <label htmlFor="sort">SORT BY</label>
          <select id="sort" value={f.sort} onChange={e => set({ ...f, sort: e.target.value })}>
            {['Latest', 'Closing Soonest', 'Most Vacancies'].map(x => (
              <option key={x} value={x} disabled={x === 'Closing Soonest' && !hasDeadlines}>{x}</option>
            ))}
          </select>
        </div>
        <label className="toggle-row">
          <span>Hide expired openings</span>
          <input type="checkbox" checked={f.hideExpired} disabled={['result', 'admit_card'].includes(normStatus)} onChange={e => set({ ...f, hideExpired: e.target.checked })} />
        </label>
        <label className="toggle-row">
          <span>Bookmarked only</span>
          <input type="checkbox" checked={f.bookmarked} onChange={e => set({ ...f, bookmarked: e.target.checked })} />
        </label>
      </div>
    </aside>
  )
}
