import { useEffect, useState } from 'react'
import { RotateCcw, SlidersHorizontal } from 'lucide-react'
import { categories, centers, defaultFilters, qualifications, states, type Filters } from '../types'

export const urgencyFilters = [['today', 'Expiring Today'], ['week', 'This Week']] as const
type Urgency = typeof urgencyFilters[number][0]
export type NoticeFilters = Filters & { urgency?: Urgency }

export function getActiveFilters(
  filters: NoticeFilters,
  setFilters: (filters: NoticeFilters) => void,
  baseline: NoticeFilters = defaultFilters,
) {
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
   ...filters.categories.filter(category => !baseline.categories.includes(category)).map(category => ({
    label: category,
    remove: () => setFilters({ ...filters, categories: filters.categories.filter(value => value !== category) }),
   })),
   ...filters.centers.filter(center => !baseline.centers.includes(center)).map(center => ({
    label: center,
    remove: () => setFilters({ ...filters, centers: filters.centers.filter(value => value !== center) }),
   })),
   ...(['state', 'qualification', 'age', 'status', 'search'] as const).filter(key => filters[key] !== baseline[key]).map(key => ({
    label: `${key}: ${filters[key] || 'All'}`,
    remove: () => setFilters({ ...filters, [key]: baseline[key] }),
   })),
  ]
}

interface FilterSidebarProps {
  filters: NoticeFilters
  setFilters: (filters: NoticeFilters) => void
  clear: () => void
  hasCenters: boolean
  hasDeadlines: boolean
  baseline?: Filters
}

function isValidAge(value: string) {
  const age = Number(value)
  return value === '' || (Number.isInteger(age) && age >= 16 && age <= 100)
}

export function FilterSidebar({ filters: f, setFilters: set, clear, hasCenters, hasDeadlines, baseline }: FilterSidebarProps) {
  const activeFilterCount = getActiveFilters(f, set, baseline).length
  const status = f.status.trim().toLowerCase().replace(/[\s-]+/g, '_')
  const [invalidAge, setInvalidAge] = useState<string | null>(null)
  const age = invalidAge ?? f.age
  const ageError = invalidAge !== null || !isValidAge(age)
  useEffect(() => setInvalidAge(null), [f.age])

  const activeUrgency = urgencyFilters.find(([id]) => id === f.urgency)

  return <section className="filter-panel" lang="en"><div className="filter-heading"><div><SlidersHorizontal size={17}/> <strong>Filters{activeFilterCount > 0 && ` (${activeFilterCount})`}</strong></div>{(activeFilterCount > 0)&&<button className="text-button" onClick={() => { setInvalidAge(null); clear() }}><RotateCcw size={13}/> Clear all</button>}</div><div className="filter-body"><div className="filter-section"><label>LEVEL</label><div className="filter-segment">{(['All','National','State'] as const).map(v=><button aria-pressed={f.level===v} className={f.level===v?'active':''} onClick={()=>set({...f,level:v})} key={v}>{v}</button>)}</div></div><div className="filter-section"><label htmlFor="state">STATE / UT</label><select id="state" value={f.state} onChange={e=>set({...f,state:e.target.value})}><option value="">All states & UTs</option>{states.map(x=><option key={x}>{x}</option>)}</select><div className="chips">{['Uttar Pradesh','Bihar','Rajasthan','Delhi','Maharashtra'].map(x=><button key={x} aria-pressed={f.state===x} className={f.state===x?'active':''} onClick={()=>set({...f,state:f.state===x?'':x})}>{x}</button>)}</div></div>
  <div className="filter-section">
    <label>EXAM CATEGORY</label>
    <div className="chips">{categories.map(category => {
      const selected = f.categories.includes(category)
      return <button key={category} aria-pressed={selected} className={selected ? 'active' : ''}
        onClick={() => set({ ...f, category: '', categories: selected && f.categories.length === 1 ? [] : [category] })}>
        {category}
      </button>
    })}</div>
  </div>
  <div className="filter-section"><label>EXAM CENTRE PREFERENCE</label><div className="chips">{centers.map(x=><button key={x} disabled={!hasCenters} aria-pressed={f.centers.includes(x)} className={f.centers.includes(x)?'active':''} onClick={()=>set({...f,centers:f.centers.includes(x)?f.centers.filter(c=>c!==x):[...f.centers,x]})}>{x}</button>)}</div></div><div className="filter-section"><label htmlFor="qualification">QUALIFICATION</label><select id="qualification" value={f.qualification} onChange={e=>set({...f,qualification:e.target.value})}><option value="">Any qualification</option>{qualifications.map(x=><option key={x}>{x}</option>)}</select></div><p className="filter-helper">Selected eligibility filters exclude notices with unknown requirements.</p><div className="filter-section">
    <label htmlFor="age">ASPIRANT AGE</label>
    <input id="age" type="number" min="16" max="100" step="1" placeholder="Enter your age"
      value={age} aria-invalid={ageError} aria-describedby={ageError ? 'filter-age-error' : undefined}
      onChange={event => {
        const { value, validity } = event.currentTarget
        if (validity.badInput || !isValidAge(value)) {
          setInvalidAge(value)
          return
        }
        setInvalidAge(null)
        set({ ...f, age: value })
      }}/>
    {ageError && <p id="filter-age-error" className="filter-helper" role="alert">Enter a whole-number age from 16 to 100.</p>}
  </div>
  <div className="filter-section">
    <label htmlFor="status">STATUS</label>
    <select id="status" value={activeUrgency?.[0] ?? status}
      onChange={event => set({ ...f, status: event.target.value, urgency: undefined })}>
      {activeUrgency && <option value={activeUrgency[0]} disabled>{activeUrgency[1]}</option>}
      <option value="">All statuses</option>
      {[['Active', 'active'], ['Closing Soon', 'closing_soon'], ['Admit Card', 'admit_card'], ['Result', 'result']].map(([label, value]) =>
        <option key={value} value={value}>{label}</option>
      )}
    </select>
  </div>
  <div className="filter-section"><label htmlFor="sort">SORT BY</label><select id="sort" value={f.sort} onChange={e=>set({...f,sort:e.target.value})}>{['Latest','Closing Soonest','Most Vacancies'].map(x=><option key={x} value={x} disabled={x==='Closing Soonest'&&!hasDeadlines}>{x}</option>)}</select></div><label className="toggle-row"><span>Hide expired openings</span><input type="checkbox" checked={f.hideExpired} disabled={['result','admit_card'].includes(status)} onChange={e=>set({...f,hideExpired:e.target.checked})}/></label><label className="toggle-row"><span>Bookmarked only</span><input type="checkbox" checked={f.bookmarked} onChange={e=>set({...f,bookmarked:e.target.checked})}/></label></div></section> }
