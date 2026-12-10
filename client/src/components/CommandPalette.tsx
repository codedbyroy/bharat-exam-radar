import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { Command } from 'cmdk'
import { categories, states, type Filters, type Job } from '../types'
import './command-palette.css'

function normalizeStatus(status: string): string {
  return status.trim().toLowerCase().replace(/[\s-]+/g, '_')
}

export function CommandPalette({ open, setOpen, jobs, onJob, onFilter }: { open: boolean; setOpen: (open: boolean) => void; jobs: Job[]; onJob: (job: Job) => void; onFilter: (filters: Partial<Filters>, saved?: boolean) => void }) {
  const [query, setQuery] = useState('')
  const [portalContainer, setPortalContainer] = useState<HTMLDivElement | null>(null)
  const deferredQuery = useDeferredValue(query)
  const normalizedQuery = query ? deferredQuery.trim().toLowerCase() : ''
  const matches = (value: string) => value.toLowerCase().includes(normalizedQuery)
  const displayedJobs = useMemo(() => jobs.filter(job =>
    [job.title, job.organization, job.id, job.category, job.state]
      .join(' ').toLowerCase().includes(normalizedQuery)
  ).slice(0, 30), [jobs, normalizedQuery])

  const handleOpenChange = useCallback((nextOpen: boolean) => {
    if (!nextOpen) setQuery('')
    setOpen(nextOpen)
  }, [setOpen])

  useEffect(() => {
    if (!open) setQuery('')
  }, [open])

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        handleOpenChange(!open)
      }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [open, handleOpenChange])
  const select = (action: () => void) => {
    handleOpenChange(false)
    action()
  }
  return <>
  <div lang="en" ref={setPortalContainer}/>
  {portalContainer && <Command.Dialog container={portalContainer} shouldFilter={false} open={open} onOpenChange={handleOpenChange} label="Search notices and filters" className="command-dialog" overlayClassName="command-overlay">
    <div className="command-header">
      <Command.Input inputMode="search" enterKeyHint="search" aria-label="Search notices, categories, and states" value={query} onValueChange={setQuery} placeholder="Search notices, categories, states…" />
      <button type="button" className="command-close" aria-label="Close search" onClick={() => handleOpenChange(false)}>Close</button>
    </div>
    <Command.List>
      <Command.Empty>No matches found.</Command.Empty>
      <Command.Group heading="Status">
        {['Active', 'Closing Soon', 'Admit Card', 'Result', 'Saved']
          .filter(label => normalizeStatus(label).includes(normalizeStatus(normalizedQuery)))
          .map(label => {
            const status = normalizeStatus(label)
            const saved = status === 'saved'
            return <Command.Item key={status} value={label} onSelect={() => select(() => onFilter(saved ? {} : { status }, saved))}>{label}</Command.Item>
          })}
      </Command.Group>
      <Command.Group heading="Exam categories">{categories.filter(matches).map(category => <Command.Item key={category} value={`category ${category}`} onSelect={() => select(() => onFilter({ category: '', categories: [category] }))}>{category}</Command.Item>)}</Command.Group>
      <Command.Group heading="States">{states.filter(matches).map(state => <Command.Item key={state} value={`state ${state}`} onSelect={() => select(() => onFilter({ state }))}>{state}</Command.Item>)}</Command.Group>
      <Command.Group heading="Notices">{displayedJobs.map(job => <Command.Item key={job.id} value={`notice ${job.title} ${job.organization} ${job.id}`} onSelect={() => select(() => onJob(job))}>{job.title} <span>{job.organization}</span></Command.Item>)}</Command.Group>
    </Command.List>
  </Command.Dialog>}
  </>
}
