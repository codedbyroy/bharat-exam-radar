import { useEffect, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
const examples = ['UPSC CSE', 'SSC CGL', 'BPSC AEDO', 'RRB NTPC', 'IBPS PO']
export function RotatingText() {
 const [index, setIndex] = useState(0)
 const reduced = useReducedMotion()
 useEffect(() => { if (reduced) return; const timer = window.setInterval(() => setIndex(i => (i + 1) % examples.length), 3000); return () => window.clearInterval(timer) }, [reduced])
 return <span className="rotating-text" aria-hidden="true"><AnimatePresence mode="wait"><motion.span key={index} initial={reduced ? false : { opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} exit={reduced ? {} : { opacity: 0, y: -5 }}>{examples[index]}</motion.span></AnimatePresence></span>
}
