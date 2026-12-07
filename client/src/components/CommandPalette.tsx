import { useEffect, useState } from 'react'
import { Command } from 'cmdk'
import { categories, states, type Filters, type Job } from '../types'
import './command-palette.css'

export function CommandPalette({ open, setOpen, jobs, onJob, onFilter }: { open: boolean; setOpen: (open: boolean) => void; jobs: Job[]; onJob: (job: Job) => void; onFilter: (filters: Partial<Filters>, saved?: boolean) => void }) {
  const [query, setQuery] = useState('')
  const normalizedQuery = query.trim().toLowerCase()
  const matches = (value: string) => value.toLowerCase().includes(normalizedQuery)
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setOpen(!open)
      }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [open, setOpen])
  const select = (action: () => void) => { setOpen(false); action() }
  return <Command.Dialog shouldFilter={false} open={open} onOpenChange={setOpen} label="Search notices and filters" className="command-dialog" overlayClassName="command-overlay">
    <Command.Input inputMode="search" enterKeyHint="search" aria-label="Search notices, categories, and states" value={query} onValueChange={setQuery} placeholder="Search notices, categories, states…" />
    <button type="button" onClick={() => setOpen(false)}>Close</button>
    <Command.List>
      <Command.Empty>No matches found.</Command.Empty>
      <Command.Group heading="Status">
        {([['Active', 'active'], ['Closing Soon', 'closing_soon'], ['Admit Card', 'admit_card'], ['Result', 'result'], ['Saved', 'saved']] as const).filter(([label]) => matches(label)).map(([label, value]) => <Command.Item key={value} value={label} onSelect={() => select(() => onFilter(value === 'saved' ? {} : { status: value }, value === 'saved'))}>{label}</Command.Item>)}
      </Command.Group>
      <Command.Group heading="Exam categories">{categories.filter(matches).map(category => <Command.Item key={category} value={`category ${category}`} onSelect={() => select(() => onFilter({ categories: [category] }))}>{category}</Command.Item>)}</Command.Group>
      <Command.Group heading="States">{states.filter(matches).map(state => <Command.Item key={state} value={`state ${state}`} onSelect={() => select(() => onFilter({ state }))}>{state}</Command.Item>)}</Command.Group>
      <Command.Group heading="Notices">{jobs.slice(0, 30).filter(job => matches(`${job.title} ${job.organization} ${job.id}`)).map(job => <Command.Item key={job.id} value={`notice ${job.title} ${job.organization} ${job.id}`} onSelect={() => select(() => onJob(job))}>{job.title} <span>{job.organization}</span></Command.Item>)}</Command.Group>
    </Command.List>
  </Command.Dialog>
}
