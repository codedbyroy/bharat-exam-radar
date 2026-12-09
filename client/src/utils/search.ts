import type { Job } from '../types'

export function jobMatchesCategory(job: Pick<Job, 'category' | 'categories'>, target: string): boolean {
  if (!target) return true
  const cats = job.categories?.length ? job.categories : (job.category ? [job.category] : [])
  return cats.some(c => c.toLowerCase() === target.toLowerCase())
}

export function fuzzySearchMatch(job: Job, search: string): boolean {
  const term = search.trim().toLowerCase()
  if (!term) return true
  const fields = [job.title, job.organization, job.category, ...(job.categories ?? []), job.state]
    .filter((value): value is string => !!value)
    .map(value => value.toLowerCase())
  if (fields.some(value => value.includes(term))) return true
  const words = fields.flatMap(value => value.split(/[^\p{L}\p{N}]+/u)).filter(Boolean)
  // Tokenize the query with the same non-alphanumeric separator pattern as
  // the indexed fields, so hyphenated/underscored queries like
  // "rrb-group-d" match "RRB Group D" just like "rrb group d".
  return term.split(/[^\p{L}\p{N}]+/u).filter(Boolean).every(query => words.some(word => {
    if (word.startsWith(query)) return true
    // Allow a bounded single-character typo for tokens of three or more letters so
    // short exam acronyms (e.g. "SSC CGG" for "SSC CGL") still match. The edit
    // distance is compared against the full word — not a prefix slice — so short
    // queries like "IAS" do not match "Associate"/"Assam"/"Inspector" by prefix.
    // Distance-based matches must also share the first character, so "IAS" does
    // not surface "RAS Examination" (first-letter mismatch) while "cgg"→"cgl"
    // (same first letter) still works.
    const limit = query.length >= 8 ? 2 : query.length >= 3 ? 1 : 0
    if (!limit) return false
    if (query[0] !== word[0]) return false
    let previous = Array.from({ length: word.length + 1 }, (_, index) => index)
    for (let i = 1; i <= query.length; i++) {
      const current = [i]
      for (let j = 1; j <= word.length; j++) {
        current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + Number(query[i - 1] !== word[j - 1]))
      }
      previous = current
    }
    if (previous[word.length] <= limit) return true
    // Longer queries additionally allow a near-prefix match so abbreviation typos
    // like "recrut" for "recruitment" still match; short queries stay full-word only.
    if (query.length >= 5 && query.length <= word.length && previous[query.length] <= limit) return true
    return false
  }))
}
