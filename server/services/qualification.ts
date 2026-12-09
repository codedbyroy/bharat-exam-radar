/**
 * Qualification equivalence hierarchy.
 *
 * Quick-filter pills and profile values are coarse labels ("Graduate"), while
 * notices often list the specific degree ("B.Tech"). A notice listing a
 * degree that belongs to the same equivalence group satisfies the coarse
 * filter, and the reverse direction (a specific profile qualification like
 * "B.Tech" matching a generic "Graduate" notice) works the same way.
 * Mirrors client/src/utils/qualification.ts — keep both in sync.
 */

export const QUALIFICATION_GROUPS: Record<string, string[]> = {
  '10th': [
    '10th', '10th pass', '10 pass', '10th standard', '10th std',
    'metric', 'matric', 'matriculation', 'secondary school certificate', 'ssc pass',
  ],
  '12th': [
    '12th', '12th pass', '12 pass', '12th standard', '12th std',
    'intermediate', 'inter', 'plus two', 'hsc', 'higher secondary', 'higher secondary certificate',
  ],
  diploma: ['diploma', 'diploma holder', 'polytechnic', 'polytechnic diploma'],
  graduate: [
    'graduate', 'graduation', 'bachelor', 'bachelors', 'bachelor degree', 'bachelors degree', 'degree',
    'b.tech', 'btech', 'b.e', 'be', 'b.sc', 'bsc', 'b.com', 'bcom', 'bba', 'b.b.a', 'ba',
    'b.arch', 'b.pharma', 'bpharm', 'b.ed', 'bed', 'b.lib', 'b.sc nursing', 'integrated degree',
  ],
  'post graduate': [
    'post graduate', 'postgrad', 'pg', 'master', 'masters', 'masters degree',
    'm.tech', 'mtech', 'm.sc', 'msc', 'm.com', 'mcom', 'mba', 'm.b.a', 'ma',
    'llm', 'm.pharm', 'mpharm', 'm.ed', 'med', 'm.lib',
  ],
}

export function normalizeQualification(label: string): string {
  return label.toLowerCase().replace(/[-\s]+/g, ' ').trim()
}

/** Canonical group key for a qualification label; unknown labels map to themselves. */
export function qualificationGroup(label: string): string {
  const normalized = normalizeQualification(label)
  if (!normalized) return ''
  for (const [canonical, equivalents] of Object.entries(QUALIFICATION_GROUPS)) {
    if (equivalents.includes(normalized)) return canonical
  }
  return normalized
}

/**
 * True when any of the job's listed qualifications satisfies the target
 * qualification (exact label match, or shared equivalence group). An empty
 * target matches everything; a job with no qualifications listed also matches
 * (no eligibility information to exclude it).
 */
export function qualificationMatches(
  jobQualifications: readonly string[] | undefined | null,
  target: string,
): boolean {
  const normTarget = normalizeQualification(target)
  if (!normTarget) return true
  if (!jobQualifications?.length) return true
  const targetGroup = qualificationGroup(normTarget)
  return jobQualifications.some(qual => {
    const normalized = normalizeQualification(qual)
    if (!normalized) return false
    return normalized === normTarget || qualificationGroup(normalized) === targetGroup
  })
}
