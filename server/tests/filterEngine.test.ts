import { describe, expect, it, vi } from 'vitest';
import MiniSearch from 'minisearch';
import { computeMatchScore, filterJobs, getFacets } from '../services/filterEngine.js';
import type { AspirantProfile, JobPosting } from '../types.js';

const base: JobPosting = { id: '1', title: 'SSC Graduate Exam', organization: 'SSC', shortName: 'SSC', level: 'national', state: 'All India', category: 'SSC', vacancies: 100, qualification: ['Graduate'], minAge: 18, maxAge: 30, feeGeneral: '', feeReserved: '', startDate: '', lastDate: '2025-06-01', examCenters: ['Delhi'], postingLocations: [], status: 'active', applyUrl: '', notificationUrl: '', sourcePortal: '', sourceUrl: '', summary: '', selectionProcess: [], postedAt: '2025-01-01' };
const stateJob: JobPosting = { ...base, id: '2', title: 'Bihar Police Constable', organization: 'Bihar Police', level: 'state', state: 'Bihar', category: 'Police', vacancies: 500, qualification: ['12th'], minAge: 21, maxAge: 25, examCenters: ['Patna'], lastDate: '2025-05-01', postedAt: '2025-02-01' };
const jobs = [base, stateJob];

it('expires deadlines at midnight in India', () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date('2026-12-06T18:29:00Z'));
    const job = {...base, lastDate: '2026-12-06'};
    expect(filterJobs([job], {hideExpired: true})).toHaveLength(1);
    vi.setSystemTime(new Date('2026-12-06T18:30:00Z'));
    expect(filterJobs([job], {hideExpired: true})).toHaveLength(0);
  } finally { vi.useRealTimers(); }
});

describe('filterJobs', () => {
  it.each([
    [{ level: 'STATE' }, '2'], [{ state: 'bihar' }, '2'], [{ category: 'ssc' }, '1'],
    [{ center: 'patna' }, '2'], [{ qualification: 'graduate' }, '1'], [{ age: 18 }, '1'],
    [{ q: 'constable' }, '2'], [{ bookmarkedOnly: true, bookmarks: ['2'] }, '2'],
  ])('filters by %o', (query, id) => expect(filterJobs(jobs, query).map(j => j.id)).toEqual([id]));
  it('includes national and unknown eligibility while excluding known mismatches', () => {
    const unknown = { ...stateJob, id: '3', qualification: [], minAge: 0, maxAge: 0 };
    expect(filterJobs([...jobs, unknown], { state: 'Bihar', includeNational: true, qualification: 'Graduate', age: 25 }).map(j => j.id).sort()).toEqual(['1', '3']);
    expect(filterJobs(jobs, { level: 'national' }).map(j => j.id)).toEqual(['1']);
  });
  it('treats age limits as inclusive', () => expect(filterJobs(jobs, { age: 25 })).toHaveLength(2));
  it('sorts by deadline, vacancies, and latest posting', () => {
    expect(filterJobs(jobs, { sort: 'deadline' }).map(j => j.id)).toEqual(['2', '1']);
    expect(filterJobs(jobs, { sort: 'vacancies' }).map(j => j.id)).toEqual(['2', '1']);
    expect(filterJobs(jobs, {}).map(j => j.id)).toEqual(['2', '1']);
  });
});

describe('profile and facets', () => {
  it('scores each matching profile dimension', () => {
    const profile: AspirantProfile = { name: 'A', homeState: 'Bihar', preferredCenters: ['Delhi'], age: 25, qualification: 'Graduate', targetCategories: ['SSC'] };
    expect(computeMatchScore(base, profile)).toBe(100);
    expect(computeMatchScore(stateJob, profile)).toBe(40);
  });
  it('counts facets once per job even with duplicate values', () => {
   const facets = getFacets([base, { ...stateJob, examCenters: ['Patna', 'Patna'] }]);
   expect(facets.state).toEqual({ 'All India': 1, Bihar: 1 });
   expect(facets.category).toEqual({ SSC: 1, Police: 1 });
   expect(facets.level).toEqual({ national: 1, state: 1 });
   expect(facets.qualification).toEqual({ Graduate: 1, '12th': 1 });
   expect(facets.examCenter).toEqual({ Delhi: 1, Patna: 1 });
   expect(facets.status).toEqual({ active: 2 });
  });
 });

describe('qualification equivalence hierarchy', () => {
 it('matches equivalent degrees against coarse qualification filters', () => {
  const btech: JobPosting = { ...base, id: 'btech', title: 'Graduate Engineer Trainee', qualification: ['B.Tech'] };
  expect(filterJobs([btech], { qualification: 'Graduate' }).map(j => j.id)).toEqual(['btech']);
  expect(filterJobs([btech], { qualification: '12th' }).map(j => j.id)).toEqual([]);
  expect(filterJobs([btech], { qualification: 'Diploma' }).map(j => j.id)).toEqual([]);
  const pg: JobPosting = { ...base, id: 'pg', title: 'Research Assistant', qualification: ['M.Tech' as never] };
  expect(filterJobs([pg], { qualification: 'Post-Graduate' }).map(j => j.id)).toEqual(['pg']);
  expect(filterJobs([pg], { qualification: 'Graduate' }).map(j => j.id)).toEqual([]);
  const diploma: JobPosting = { ...base, id: 'diploma', title: 'Junior Engineer', qualification: ['Diploma'] };
  expect(filterJobs([diploma], { qualification: 'Diploma' }).map(j => j.id)).toEqual(['diploma']);
  expect(filterJobs([diploma], { qualification: 'Graduate' }).map(j => j.id)).toEqual([]);
  // Exact labels keep matching directly.
  expect(filterJobs([base], { qualification: 'Graduate' }).map(j => j.id)).toEqual(['1']);
 });
 it('scores profile qualifications through the hierarchy', () => {
  const btech: JobPosting = { ...base, id: 'btech', title: 'Graduate Engineer Trainee', state: 'Bihar', qualification: ['B.Tech'] };
  const profile: AspirantProfile = { name: 'A', homeState: '', preferredCenters: [], qualification: 'Graduate', targetCategories: [] };
  expect(computeMatchScore(btech, profile)).toBe(10);
  expect(computeMatchScore(btech, { ...profile, qualification: '12th' })).toBe(0);
 });
});

it('includes national jobs and filters multiple categories', () => {
 expect(filterJobs(jobs, {state:'Bihar', includeNational:true, categories:['Police','SSC']}).map(j=>j.id)).toEqual(['2','1']);
 expect(filterJobs(jobs, {state:'Bihar', categories:['SSC']})).toHaveLength(0);
});

it('hides closed and expired statuses while retaining result and admit card', () => {
  const statuses = ['closed', 'expired', 'result', 'admit_card', 'answer_key'] as const;
  const entries = statuses.map(status => ({...base, id: status, status: status as JobPosting['status'], lastDate: '2000-01-01'}));
  expect(filterJobs(entries, {hideExpired: true}).map(job => job.id).sort()).toEqual(['admit_card', 'answer_key', 'result']);
  expect(filterJobs(entries.map(job => ({...job, lastDate: ''})), {hideExpired: true}).map(job => job.id).sort()).toEqual(['admit_card', 'answer_key', 'result']);
});

it('matches both levels for all, case-insensitively', () => {
  expect(filterJobs(jobs, {level: 'AlL'}).map(job => job.id).sort()).toEqual(['1', '2']);
});

it('finds fuzzy and prefix text matches', () => {
  const entry = {...jobs[0], title: 'Recruitment Officer'};
  expect(filterJobs([entry], {q:'recrutment'})).toHaveLength(1);
  expect(filterJobs([entry], {q:'recruit'})).toHaveLength(1);
});

it('tokenizes hyphenated and underscored queries like whitespace ones', () => {
  const rrbGroupD = { ...base, id: 'rrb', title: 'RRB Group D Recruitment', organization: 'Railway Recruitment Boards', category: 'Railways' as const };
  expect(filterJobs([rrbGroupD], {q: 'rrb group d'}).map(j => j.id)).toEqual(['rrb']);
  expect(filterJobs([rrbGroupD], {q: 'rrb-group-d'}).map(j => j.id)).toEqual(['rrb']);
  expect(filterJobs([rrbGroupD], {q: 'rrb_group_d'}).map(j => j.id)).toEqual(['rrb']);
  expect(filterJobs([rrbGroupD], {q: 'zzqq-yyxx'})).toHaveLength(0);
});

it('reuses the search index for the same jobs array and indexes new arrays', () => {
  const addAll = vi.spyOn(MiniSearch.prototype, 'addAll');
  try {
    const first = [{...base, title: 'Recruitment Officer'}];
    expect(filterJobs(first, {q: 'recrutment'})).toHaveLength(1);
    expect(filterJobs(first, {q: 'officer'})).toHaveLength(1);
    expect(addAll).toHaveBeenCalledTimes(1);
    expect(filterJobs([{...base, title: 'Police Constable'}], {q: 'constable'})).toHaveLength(1);
    expect(addAll).toHaveBeenCalledTimes(2);
  } finally { addAll.mockRestore(); }
});

it('refreshes search results after in-place mutations and reordering', () => {
 const entries = [{...base, title: 'Recruitment Officer'}, {...stateJob, title: 'Police Constable'}];
 expect(filterJobs(entries, {q: 'recrutment'}).map(j => j.id)).toEqual(['1']);
 entries.reverse();
 expect(filterJobs(entries, {q: 'recrutment'}).map(j => j.id)).toEqual(['1']);
 entries[1].title = 'Railway Engineer';
 expect(filterJobs(entries, {q: 'recrutment'})).toHaveLength(0);
 expect(filterJobs(entries, {q: 'railwy'}).map(j => j.id)).toEqual(['1']);
});

it('retains syllabus notices with past deadlines when hiding expired jobs', () => {
  const syllabus = {...base, status: 'syllabus' as const, lastDate: '2000-01-01'};
  expect(filterJobs([syllabus], {hideExpired: true})).toEqual([syllabus]);
});

it('matches and facets multi-category notices and supports confirmed_open + timed deadlines', () => {
  const multi: JobPosting = { ...base, id: 'multi', title: 'UPSC NDA Examination 2026', organization: 'UPSC', category: 'Defence', categories: ['Defence', 'UPSC'], lastDate: '2026-12-06T18:00:00+05:30' };
  const upcoming: JobPosting = { ...base, id: 'upcoming', status: 'upcoming', lastDate: '2026-12-20' };
  const unverified: JobPosting = { ...base, id: 'unverified', status: 'unverified', lastDate: '2026-12-20' };
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date('2026-12-06T17:59:00+05:30'));
    expect(filterJobs([multi], { category: 'UPSC', hideExpired: true }).map(j => j.id)).toEqual(['multi']);
    expect(filterJobs([multi], { category: 'Defence', hideExpired: true }).map(j => j.id)).toEqual(['multi']);
    expect(filterJobs([multi], { categories: ['UPSC'], hideExpired: true }).map(j => j.id)).toEqual(['multi']);
    expect(getFacets([multi]).category).toEqual({ Defence: 1, UPSC: 1 });
    expect(filterJobs([multi, upcoming, unverified], { status: 'confirmed_open' }).map(j => j.id)).toEqual(['multi']);

    vi.setSystemTime(new Date('2026-12-06T18:01:00+05:30'));
    expect(filterJobs([multi], { hideExpired: true })).toHaveLength(0);
  } finally {
    vi.useRealTimers();
  }
});
