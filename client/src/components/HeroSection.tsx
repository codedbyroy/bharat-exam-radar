import { Search } from 'lucide-react'
import type { Filters, Meta } from '../types'
export function HeroSection({ filters, setFilters }: { filters: Filters; setFilters: (f: Filters) => void; meta: Meta }) { return <section className="compact-hero wrap"><div><h1>Find your next opportunity.</h1><p>Search government exams and openings across India.</p></div><div className="search-box"><Search size={19}/><input aria-label="Search exams and jobs" placeholder="Search exams, jobs or organisations" value={filters.search} onChange={e=>setFilters({...filters,search:e.target.value})}/></div></section> }
