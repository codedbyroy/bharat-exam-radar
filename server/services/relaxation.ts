/**
 * Reservation-based age relaxation.
 *
 * Government exams relax upper age limits for reserved categories. A job's
 * `ageRelaxation` records the extra years per group (SC/ST combined, OBC,
 * Ex-servicemen). Matching an applicant's age must use the effective max:
 * maxAge + relaxation for the applicant's reservation category.
 * Mirrors client/src/utils/relaxation.ts — keep both in sync.
 */

export type AgeRelaxation = { scSt?: number; obc?: number; exServicemen?: number }

export const RESERVATIONS = ['General', 'SC', 'ST', 'OBC', 'EWS', 'Ex-Servicemen'] as const
export type Reservation = (typeof RESERVATIONS)[number]

export function ageRelaxationYears(reservation: string | undefined, relaxation?: AgeRelaxation): number {
  if (!relaxation) return 0
  switch ((reservation || 'General').trim().toLowerCase()) {
    case 'sc':
    case 'st':
      return relaxation.scSt ?? 0
    case 'obc':
      return relaxation.obc ?? 0
    case 'ex-servicemen':
    case 'exservicemen':
      return relaxation.exServicemen ?? 0
    default:
      return 0
  }
}

/** Effective upper age for a job given the applicant's reservation category. */
export function effectiveMaxAge(job: { maxAge?: number; ageRelaxation?: AgeRelaxation }, reservation: string | undefined): number {
  return (job.maxAge ?? 0) + ageRelaxationYears(reservation, job.ageRelaxation)
}
