import { Search } from 'lucide-react'
import type { Filters, Meta } from '../types'
export function HeroSection({ filters, setFilters }: { filters: Filters; setFilters: (f: Filters) => void; meta: Meta }) { return <section className="compact-hero wrap"><div><h1>Explore exam notices.</h1><p>Search scraped notices and verify details at the source.</p></div><div className="search-box"><Search size={19}/><input aria-label="Search exams and jobs" placeholder="Search exams, jobs or organisations" value={filters.search} onChange={e=>setFilters({...filters,search:e.target.value})}/></div></section> }
