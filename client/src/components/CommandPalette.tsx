import { useEffect } from 'react'
import { Command } from 'cmdk'
import { categories, states, type Filters, type Job } from '../types'
import './command-palette.css'

export function CommandPalette({ open, setOpen, jobs, onJob, onFilter }: { open: boolean; setOpen: (open: boolean) => void; jobs: Job[]; onJob: (job: Job) => void; onFilter: (filters: Partial<Filters>, saved?: boolean) => void }) {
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
  return <Command.Dialog open={open} onOpenChange={setOpen} label="Search notices and filters" className="command-dialog" overlayClassName="command-overlay">
    <Command.Input placeholder="Search notices, categories, states…" />
    <Command.List>
      <Command.Empty>No matches found.</Command.Empty>
      <Command.Group heading="Status">
        {([['New Jobs', 'openings'], ['Closing Soon', 'closing_soon'], ['Admit Card', 'admit_card'], ['Result', 'result'], ['Saved', 'saved']] as const).map(([label, value]) => <Command.Item key={value} value={label} onSelect={() => select(() => onFilter(value === 'saved' ? {} : { status: value }, value === 'saved'))}>{label}</Command.Item>)}
      </Command.Group>
      <Command.Group heading="Exam categories">{categories.map(category => <Command.Item key={category} value={`category ${category}`} onSelect={() => select(() => onFilter({ categories: [category] }))}>{category}</Command.Item>)}</Command.Group>
      <Command.Group heading="States">{states.map(state => <Command.Item key={state} value={`state ${state}`} onSelect={() => select(() => onFilter({ state }))}>{state}</Command.Item>)}</Command.Group>
      <Command.Group heading="Notices">{jobs.map(job => <Command.Item key={job.id} value={`notice ${job.title} ${job.organization} ${job.id}`} onSelect={() => select(() => onJob(job))}>{job.title} <span>{job.organization}</span></Command.Item>)}</Command.Group>
    </Command.List>
  </Command.Dialog>
}
