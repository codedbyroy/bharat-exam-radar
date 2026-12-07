import { expect, it } from 'vitest';
import { buildCanonicalExamKey, detectExamPhase, refreshCanonicalExam } from '../services/canonicalExam.js';
import type { JobPosting } from '../types.js';

it.each([
  ['SSC Syllabus Answer Key Result Admit Card 2026', 'syllabus'],
  ['SSC Answer_Keys Result Admit Card 2026', 'answer_key'],
  ['BSF HC RO / RM PET / PST Result 2026', 'result'],
  ['SSC Admit Card and Cut-off 2026', 'result'],
  ['SSC Merit List 2026', 'result'],
  ['SSC Eligible List 2026', 'result'],
  ['SSC Score_Cards 2026', 'result'],
  ['SSC Final Result 2026', 'result'],
  ['SSC Hall-Tickets 2026', 'admit_card'],
  ['SSC Call Letter 2026', 'admit_card'],
  ['SSC Interview Letter 2026', 'admit_card'],
  ['BSF HC PST 2026', 'admit_card'],
  ['BSF HC PET 2026', 'admit_card'],
  ['SSC CGL Recruitment 2026', 'notification'],
  ['SSC Clerk Vacancies', 'notification'],
  ['SSC Clerk Online Form 2026', 'notification'],
  ['SSC Notifications', 'notification'],
  ['SSC Examinations', 'notification'],
  ['SSC Jobs', 'notification'],
  ['SSC Competition Update', 'other'],
])('detects the phase of %s', (title, phase) => {
  expect(detectExamPhase(title)).toBe(phase);
});

it('groups phases and strips recruitment noise while retaining bare years', () => {
  const organization = 'Staff Selection Commission';
  const titles = [
    'SSC CGL 2026 Recruitment — 1,200 Vacancies',
    'SSC CGL 2026 Online Form 2027 Extended',
    'SSC CGL Vacancy 2027 — 2026 Notification',
    'SSC CGL 2026 Hall-Ticket Out',
    'SSC-CGL_Admit-Card_2026',
    'SSC CGL 2026 PET / PST Result Revised',
    'SSC CGL 2026 Answer_Key',
    'SSC CGL 2026 Syllabus',
  ];
  for (const title of titles) {
    expect(buildCanonicalExamKey({ organization, title }), title).toBe(['staff selection commission', 'ssc cgl 2026'].join('\0'));
  }
  expect(buildCanonicalExamKey({ organization, title: 'SSC CGL 2027 Result' })).toBe(['staff selection commission', 'ssc cgl 2027'].join('\0'));
});

it('normalizes Unicode punctuation and includes the advertisement number between organization and title', () => {
  const job = { organization: '  ＳＳＣ — 東京 ', advtNo: ' ＡＤＶ/０７–２０２６ ', title: 'ＣＧＬ ２０２６ Answer Key' };
  expect(buildCanonicalExamKey(job)).toBe(['ssc 東京', 'adv 07 2026', 'cgl 2026'].join('\0'));
  expect(buildCanonicalExamKey({ ...job, advtNo: '  ' })).toBe(['ssc 東京', 'cgl 2026'].join('\0'));
});

it.each([
  ['Online Form 2026', 'year:2026'],
  ['Recruitment Notification', 'year:unknown'],
  ['2026', '2026'],
])('uses %s to identify the year when there is no exam name', (title, key) => {
  expect(buildCanonicalExamKey({ organization: 'SSC', title })).toBe(['ssc', key].join('\0'));
});

it('refreshes grouping fields without changing the job ID', () => {
  const job = { id: 'original', organization: 'SSC', title: 'SSC CGL 2026 Scorecard', advtNo: '07/2026', examPhase: 'other', canonicalExamKey: 'stale' } as JobPosting;
  refreshCanonicalExam(job);
  expect(job).toMatchObject({ id: 'original', examPhase: 'result', canonicalExamKey: ['ssc', '07 2026', 'ssc cgl 2026'].join('\0') });
});
