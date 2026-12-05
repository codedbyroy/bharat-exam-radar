import { useReducedMotion } from 'framer-motion'
import type { TrendingItem } from '../types'
export function TrendingTicker({ items, onSelect }: { items: TrendingItem[]; onSelect: (title: string) => void }) {
 const reduced = useReducedMotion()
 if (!items.length) return null
 const content = (copy: boolean) => items.map((item, i) => <button key={`${i}-${item.url}`} tabIndex={copy ? -1 : undefined} onClick={() => onSelect(item.title)}>{item.title}{item.views != null && <small> · {item.views.toLocaleString('en-IN')} views</small>}</button>)
 return <div className="trending wrap"><strong>Trending</strong><div className="ticker-window"><div className={`ticker-track${reduced ? ' ticker-static' : ''}`}><div className="ticker-items">{content(false)}</div>{!reduced && <div className="ticker-items" aria-hidden="true">{content(true)}</div>}</div></div></div>
}
