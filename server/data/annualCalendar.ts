import type { ExamCategory, JobPosting, TentativeCalendarEntry } from '../types.js';

type RecurringExam = Omit<TentativeCalendarEntry, 'expectedMonth'> & { month: number; matches: (job: JobPosting) => boolean };

function estimate(id: string, title: string, category: ExamCategory, month: number, match: RegExp, roadmapSlug = id, identity?: RegExp): RecurringExam {
  const matches = (job: JobPosting) => match.test(job.title) && (!identity || identity.test(`${job.title} ${job.organization}`));
  return { id, title, category, month, matches, status: 'tentative', expectedVacancies: null, roadmapSlug };
}

const ibpsIdentity = /\b(?:ibps|institute of banking personnel selection)\b/i;

// Planning months for notifications/applications. UPSC and SSC use published calendar
// precedents. The other months are approximate planning anchors based on past cycles.
// NDA/CDS show the first cycle. Cycles may shift or be skipped, especially RRB and state PSCs.
// https://www.upsc.gov.in/examination-calendar/
// https://ssc.gov.in/for-candidates/examination-calendar
export const annualCalendar: readonly RecurringExam[] = [
  estimate('upsc-cse', 'UPSC CSE', 'UPSC', 1, /\b(?:civil services|upsc cse)\b/i),
  estimate('ssc-cgl', 'SSC CGL', 'SSC', 3, /\b(?:cgl|combined graduate level)\b/i),
  estimate('ssc-chsl', 'SSC CHSL', 'SSC', 4, /\b(?:chsl|combined higher secondary)\b/i),
  estimate('ssc-mts', 'SSC MTS', 'SSC', 6, /\b(?:mts|multi[- ]tasking)\b/i),
  estimate('ibps-po', 'IBPS PO', 'Banking', 7, /\b(?:ibps po|crp[- ]+po|probationary officers?)\b/i, 'ibps-po', ibpsIdentity),
  estimate('ibps-clerk', 'IBPS Clerk', 'Banking', 8, /\b(?:ibps (?:clerk|csa)|crp[- ]+csa|customer service associates?)\b/i, 'ibps-clerk', ibpsIdentity),
  estimate('rrb-ntpc', 'RRB NTPC', 'Railways', 10, /\b(?:ntpc|non[- ]technical popular categories)\b/i),
  estimate('nda', 'NDA', 'Defence', 12, /\b(?:nda|national defen[cs]e academy)\b/i, 'custom:defence:nda'),
  estimate('cds', 'CDS', 'Defence', 12, /\b(?:cds|combined defen[cs]e services)\b/i, 'custom:defence:cds'),
  estimate('ctet', 'CTET', 'Teaching', 9, /\b(?:ctet|central teacher eligibility test)\b/i),
  estimate('bpsc', 'BPSC', 'State PSC', 9, /\b(?:bpsc|bihar public service commission)\b/i),
  estimate('uppsc', 'UPPSC', 'State PSC', 4, /\b(?:uppsc|uttar pradesh public service commission)\b/i, 'custom:state-psc:uppsc'),
];
