import { Search } from 'lucide-react'
import type { Filters, Meta } from '../types'
import { SplitText } from './reactbits/SplitText'
import { ShinyText } from './reactbits/ShinyText'
import { CountUp } from './reactbits/CountUp'
import { RotatingText } from './reactbits/RotatingText'
export function HeroSection({ filters, setFilters, meta }: { filters: Filters; setFilters: (f: Filters) => void; meta: Meta }) {
 const stats = [['Active New Jobs', meta.kpis?.activeJobs ?? meta.activeOpenings], ['Closing This Week', meta.kpis?.closingThisWeek], ['Total Vacancies', meta.kpis?.totalVacancies ?? meta.totalVacancies], ['Portals Live', meta.kpis?.portalsLive ?? meta.portalsSynced]] as const
 return <section className="compact-hero wrap"><div className="hero-main"><div><h1><SplitText text="Explore exam notices."/></h1><p><ShinyText>Search notices and verify details at the source.</ShinyText></p></div><div><div className="search-box"><Search size={19}/><input aria-label="Search exams and jobs" placeholder="Search exams, jobs or organisations" value={filters.search} onChange={e=>setFilters({...filters,search:e.target.value})}/></div><div className="example-hint">Try <RotatingText/></div></div></div><div className="kpi-strip">{stats.map(([label,value])=><div className="kpi-card" key={label}><span>{label}</span><strong>{value == null ? '—' : <CountUp value={value}/>}</strong></div>)}</div></section>
}
