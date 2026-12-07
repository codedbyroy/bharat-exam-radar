import { Search } from 'lucide-react'
import type { Filters } from '../types'
import { SplitText } from './reactbits/SplitText'
import { ShinyText } from './reactbits/ShinyText'
import { RotatingText } from './reactbits/RotatingText'
export function HeroSection({ filters, setFilters }: { filters: Filters; setFilters: (f: Filters) => void }) {

 return <section className="compact-hero wrap"><div className="hero-main"><div><h1><SplitText text="Explore exam notices."/></h1><p><ShinyText>Search notices and verify details at the source.</ShinyText></p></div><div><div className="search-box"><Search size={19}/><input aria-label="Search exams and jobs" placeholder="Search exams, jobs or organisations" value={filters.search} onChange={e=>setFilters({...filters,search:e.target.value})}/></div><div className="example-hint">Try <RotatingText/></div></div></div></section>
}
