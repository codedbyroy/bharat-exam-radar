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
    'SSC CGL 2026 — Vacancy 2027 Notification',
    'SSC CGL 2026 Hall-Ticket Out',
    'SSC-CGL_Admit-Card_2026',
    'SSC CGL 2026 PET / PST Result Revised',
    'SSC CGL 2026 Answer_Key',
    'SSC CGL 2026 Syllabus',
  ];
  for (const title of titles) {
    expect(buildCanonicalExamKey({ organization, title }), title).toBe(['staff selection commission', '2026', 'ssc cgl 2026'].join('\0'));
  }
  expect(buildCanonicalExamKey({ organization, title: 'SSC CGL 2027 Result' })).toBe(['staff selection commission', '2027', 'ssc cgl 2027'].join('\0'));
});

it.each([
  'Prelims',
  'MAINS',
  'Tier-I',
  'tier II',
  'Phase_1',
  'phase (2)',
  'Stage.V',
  'Provisional',
  'FINAL',
])('groups %s with the base exam', (stage) => {
  const organization = 'SSC';
  const baseKey = buildCanonicalExamKey({ organization, title: 'CGL 2026 Recruitment', advtNo: '07/2026' });

  expect(buildCanonicalExamKey({ organization, title: `CGL 2026 ${stage} Result`, advtNo: '09/2026' })).toBe(baseKey);
});

it('keeps distinct organizations and base exams separate after stripping stages', () => {
  const cglKey = buildCanonicalExamKey({ organization: 'SSC', title: 'CGL 2026 Tier-I Result' });

  expect(buildCanonicalExamKey({ organization: 'State SSC', title: 'CGL 2026 Tier-II Result' })).not.toBe(cglKey);
  expect(buildCanonicalExamKey({ organization: 'SSC', title: 'CHSL 2026 Tier-II Result' })).not.toBe(cglKey);
  expect(buildCanonicalExamKey({ organization: 'SSC', title: 'CGL 2026 Tier III Result' })).not.toBe(cglKey);
});

it('normalizes Unicode and groups phases when only the notification has an advertisement number', () => {
  const notification = { organization: '  ＳＳＣ — 東京 ', advtNo: ' ＡＤＶ/０７–２０２６ ', title: 'ＣＧＬ ２０２６ Recruitment' };
  const result = { organization: 'SSC 東京', title: 'CGL 2026 Result' };
  expect(buildCanonicalExamKey(notification)).toBe(['ssc 東京', '2026', 'cgl 2026'].join('\0'));
  expect(buildCanonicalExamKey(result)).toBe(buildCanonicalExamKey(notification));
});

it.each([
  ['Online Form 2026', '2026', ''],
  ['Recruitment Notification', 'unknown', ''],
  ['CGL 1999 Recruitment', 'unknown', 'cgl 1999'],
  ['2026', '2026', '2026'],
  ['CGL Vacancy 2027 — 2026 Notification', '2027', 'cgl 2026'],
])('separates the first exam year from the stripped title for %s', (title, year, strippedTitle) => {
  expect(buildCanonicalExamKey({ organization: 'SSC', title })).toBe(['ssc', year, strippedTitle].join('\0'));
});

it('refreshes grouping fields without changing the job ID', () => {
  const job = { id: 'original', organization: 'SSC', title: 'SSC CGL 2026 Scorecard', advtNo: '07/2026', examPhase: 'other', canonicalExamKey: 'stale' } as JobPosting;
  refreshCanonicalExam(job);
  expect(job).toMatchObject({ id: 'original', examPhase: 'result', canonicalExamKey: ['ssc', '2026', 'ssc cgl 2026'].join('\0') });
});

it('uses normalized advertisement numbers to distinguish generic notices', () => {
  const notice = { organization: 'SSC', title: 'SSC Recruitment Notification 2026' };
  const key = buildCanonicalExamKey({ ...notice, advtNo: ' ＡＤＶ/０７–２０２６ ' });
  expect(buildCanonicalExamKey({ ...notice, advtNo: 'adv 07/2026' })).toBe(key);
  expect(buildCanonicalExamKey({ ...notice, advtNo: 'ADV/08/2026' })).not.toBe(key);
  expect(buildCanonicalExamKey(notice)).toBe(['ssc', '2026', 'ssc 2026'].join('\0'));
});

it('groups notification, admit card and result across differing and missing advertisements', () => {
  const organization = 'SSC';
  const notices = [
    { organization, title: 'SSC CGL 2026 Recruitment', advtNo: '07/2026' },
    { organization, title: 'SSC CGL 2026 Admit Card', advtNo: '09/2026' },
    { organization, title: 'SSC CGL 2026 Result' },
  ];
  expect(new Set(notices.map(buildCanonicalExamKey)).size).toBe(1);
});
