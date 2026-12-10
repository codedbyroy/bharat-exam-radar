import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { Command } from 'cmdk'
import { categories, states, type Filters, type Job } from '../types'
import { fuzzySearchMatch } from '../utils/search'
import { useI18n } from '../i18n'
import './command-palette.css'

export function rankCommandNotices(jobs: Job[], rawQuery: string, limit = 30): Job[] {
  const normalizedQuery = rawQuery.trim().toLowerCase()
  if (!normalizedQuery) return jobs.slice(0, limit)
  const tokens = normalizedQuery.split(/\s+/).filter(Boolean)

  const exactTitle: Job[] = []
  const exactOther: Job[] = []
  const exactTokens: Job[] = []
  const fuzzy: Job[] = []

  for (const job of jobs) {
    const title = (job.title || '').toLowerCase()
    const hay = [job.title, job.organization, job.id, job.category, ...(job.categories ?? []), job.state]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()

    if (title.includes(normalizedQuery)) {
      exactTitle.push(job)
    } else if (hay.includes(normalizedQuery)) {
      exactOther.push(job)
    } else if (tokens.every(token => hay.includes(token))) {
      exactTokens.push(job)
    } else if (fuzzySearchMatch(job, normalizedQuery) || tokens.every(token => String(job.id).toLowerCase().includes(token))) {
      fuzzy.push(job)
    }
  }

  return [...exactTitle, ...exactOther, ...exactTokens, ...fuzzy].slice(0, limit)
}

const commandStatusItems = [
  ['Open Now (Active & Closing Soon)', 'confirmed_open'],
  ['All Recruitment Notices (incl. Upcoming & Unverified)', 'openings'],
  ['Active (excl. Closing Soon)', 'active'],
  ['Closing Soon', 'closing_soon'],
  ['Upcoming', 'upcoming'],
  ['Unverified', 'unverified'],
  ['Admit Card', 'admit_card'],
  ['Result', 'result'],
  ['Saved', 'saved'],
] as const

export function CommandPalette({ open, setOpen, jobs, onJob, onFilter }: { open: boolean; setOpen: (open: boolean) => void; jobs: Job[]; onJob: (job: Job) => void; onFilter: (filters: Partial<Filters>, saved?: boolean) => void }) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  const normalizedQuery = query ? deferredQuery.trim().toLowerCase() : ''
  const matches = (value: string) => value.toLowerCase().includes(normalizedQuery)
  const displayedJobs = useMemo(() => rankCommandNotices(jobs, normalizedQuery, 30), [jobs, normalizedQuery])

  const handleOpenChange = useCallback((nextOpen: boolean) => {
    if (!nextOpen) setQuery('')
    setOpen(nextOpen)
  }, [setOpen])

  useEffect(() => {
    if (!open) setQuery('')
  }, [open])

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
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

  return (
    <Command.Dialog shouldFilter={false} open={open} onOpenChange={handleOpenChange} label={t("searchNotices")} className="command-dialog" overlayClassName="command-overlay">
      <div className="command-header">
        <Command.Input inputMode="search" enterKeyHint="search" aria-label={t("searchNotices")} value={query} onValueChange={setQuery} placeholder={t("searchNotices")} />
        <button type="button" className="command-close" aria-label={t("closeSearch")} onClick={() => handleOpenChange(false)}>{t("closeSearch")}</button>
      </div>
      <Command.List>
        <Command.Empty>{t("noMatches")}</Command.Empty>
        <Command.Group heading={t("status").toUpperCase()}>
          {commandStatusItems.filter(([label]) => matches(label)).map(([label, value]) => (
            <Command.Item key={value} value={label} onSelect={() => select(() => onFilter(value === 'saved' ? {} : { status: value }, value === 'saved'))}>{label}</Command.Item>
          ))}
        </Command.Group>
        <Command.Group heading={t("categories")}>
          {categories.filter(matches).map(category => (
            <Command.Item key={category} value={`category ${category}`} onSelect={() => select(() => onFilter({ category, categories: [category] }))}>{category}</Command.Item>
          ))}
        </Command.Group>
        <Command.Group heading={t("stateLabel").toUpperCase()}>
          {states.filter(matches).map(state => (
            <Command.Item key={state} value={`state ${state}`} onSelect={() => select(() => onFilter({ state }))}>{state}</Command.Item>
          ))}
        </Command.Group>
        <Command.Group heading={t("notices").toUpperCase()}>
          {displayedJobs.map(job => (
            <Command.Item key={job.id} value={`notice ${job.title} ${job.organization} ${job.id}`} onSelect={() => select(() => onJob(job))}>{job.title} <span>{job.organization}</span></Command.Item>
          ))}
        </Command.Group>
      </Command.List>
    </Command.Dialog>
  )
}

export default CommandPalette
