import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { updateStatus, cleanTitle, deduplicateJobs, enrichJobDetail, enrichPendingJobs, getInitialPortalStatuses, getTrendingItems, mergeSyncedJobs, parseHtmlToJobs, parseLatestTableRows, syncAllPortals } from '../services/aggregator.js';
import * as store from '../services/store.js';

let readStoreSpy: ReturnType<typeof vi.spyOn<typeof store, 'readStore'>>;
let updateStoreSpy: ReturnType<typeof vi.spyOn<typeof store, 'updateStore'>>;
beforeEach(() => {
  for (const key of ['GROQ_API_KEY', 'GEMINI_API_KEY', 'CEREBRAS_API_KEY', 'OPENROUTER_API_KEY']) vi.stubEnv(key, '');
  const saved: store.Store = { jobs: [], bookmarks: [], profile: { name: '', homeState: '', preferredCenters: [], targetCategories: [] }, portalStatuses: [] };
  readStoreSpy = vi.spyOn(store, 'readStore').mockImplementation(async () => saved);
  updateStoreSpy = vi.spyOn(store, 'updateStore').mockImplementation(async fn => { fn(saved); return saved; });
});
afterEach(() => {
  readStoreSpy.mockRestore();
  updateStoreSpy.mockRestore();
  vi.unstubAllEnvs();
});

const html = `<ul><li><a href="/jobs/bpsc">BPSC Bihar Teacher Recruitment 2025 - 1,250 Posts</a></li>
<li><a href="https://example.org/ssc">SSC CGL Recruitment 2025 500 Vacancies</a></li>
<li><a href="/about">About our website</a></li><li><a href="javascript:void(0)">SSC Recruitment</a></li></ul>`;

describe('portal aggregation', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('marks future applications upcoming even when the deadline is within seven days', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-15T12:00:00Z'));
    try {
      const [job] = parseHtmlToJobs('<a href="/job">SSC Recruitment 2026</a>', 'Sarkari Result', 'https://example.com');
      job.startDate = '2026-06-17';
      job.lastDate = '2026-06-20';
      updateStatus(job);
      expect(job.status).toBe('upcoming');
    } finally { vi.useRealTimers(); }
  });
  it('activates an undated upcoming job after its start date', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-15T12:00:00Z'));
    try {
      const [job] = parseHtmlToJobs('<a href="/job">SSC Recruitment 2026</a>', 'Sarkari Result', 'https://example.com');
      Object.assign(job, { startDate: '2026-06-14', lastDate: '', status: 'upcoming' });
      updateStatus(job);
      expect(job.status).toBe('active');
    } finally { vi.useRealTimers(); }
  });
  it.each([
    ['7 December 2099 5 PM IST', '2099-12-07T17:00:00+05:30'],
    ['7 December 2099 17:00 IST', '2099-12-07T17:00:00+05:30'],
    ['7 December 2099 11:59 PM', '2099-12-07T23:59:00+05:30'],
    ['7 December 2099 at 5 PM IST', '2099-12-07T17:00:00+05:30'],
  ])('ingests ordinary whitespace-separated deadline times (%s)', (deadlineText, expected) => {
    const [job] = parseHtmlToJobs(`<a href="/job">SSC CGL Recruitment Last date: ${deadlineText}</a>`, 'Sarkari Result', 'https://example.com');
    expect(job.lastDate).toBe(expected);
  });
  it('does not tag a national UPSC civil services notice with a State PSC category', () => {
    const [job] = parseHtmlToJobs('<a href="/job">UPSC Civil Services Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com/');
    expect(job.category).toBe('UPSC');
    expect(job.categories ?? []).not.toContain('State PSC');
    const [portalJob] = parseHtmlToJobs('<a href="/exam">Civil Services Examination 2025</a>', 'UPSC Latest', 'https://upsc.gov.in/');
    expect(portalJob.category).toBe('UPSC');
    expect(portalJob.categories ?? []).not.toContain('State PSC');
    const [stateJob] = parseHtmlToJobs('<a href="/job">BPSC Civil Services Examination 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com/');
    expect(stateJob.category).toBe('State PSC');
  });
  it('keeps the portal commission as a secondary category for portal-sourced notices', () => {
    const [job] = parseHtmlToJobs('<a href="/exam">National Defence Academy and Naval Academy Examination 2026</a>', 'UPSC Latest', 'https://upsc.gov.in/');
    expect(job.category).toBe('Defence');
    expect(job.categories).toEqual(['Defence', 'UPSC']);
  });
  it('enriches all eligible jobs, prioritizing missing details', async () => {
    const [base] = parseHtmlToJobs('<a href="/articles/base">SSC Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com/');
    const complete = { ...base, id: 'background-complete', sourceUrl: 'https://www.freejobalert.com/articles/complete', lastDate: '2020-01-01', qualification: ['Graduate'], applyUrl: 'https://official.gov.in/apply' };
    const missingLinks = { ...complete, id: 'background-links', sourceUrl: 'https://www.freejobalert.com/articles/links', applyUrl: '' };
    const missingDate = { ...complete, id: 'background-date', sourceUrl: 'https://www.freejobalert.com/articles/date', lastDate: '' };
    const alreadyEnriched = { ...complete, id: 'background-done', enrichedAt: '2026-01-01' };
    const unsupported = { ...complete, id: 'background-unsupported', sourceUrl: 'https://example.org/job' };
    (await store.readStore()).jobs = [complete, missingLinks, missingDate, alreadyEnriched, unsupported];
    const fetchMock = vi.fn().mockResolvedValue(new Response('<html><body>Job details</body></html>', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await enrichPendingJobs();

    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([missingLinks.sourceUrl, missingDate.sourceUrl, complete.sourceUrl]);
  });
  it('rotates failed enrichment behind unattempted jobs after cooldown', async () => {
    const [base] = parseHtmlToJobs('<a href="/articles/base">SSC Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com/');
    const jobs = [1, 2].map(id => ({ ...base, id: `rotation-${id}`, sourceUrl: `https://www.freejobalert.com/articles/rotation-${id}` }));
    (await store.readStore()).jobs = jobs;
    const fetchMock = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', fetchMock);
    await enrichPendingJobs({ maxJobs: 1 });
    expect((await store.readStore()).jobs[0].enrichAttemptedAt).toBeTruthy();
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 3 * 60 * 60 * 1000);
    try {
      await enrichPendingJobs({ maxJobs: 1 });
      expect(String(fetchMock.mock.calls[1][0])).toBe(jobs[1].sourceUrl);
    } finally { now.mockRestore(); }
  });
  it('limits the number of jobs and stops at the time budget', async () => {
    const [base] = parseHtmlToJobs('<a href="/articles/base">SSC Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com/');
    (await store.readStore()).jobs = [1, 2, 3].map(id => ({ ...base, id: `budget-${id}`, sourceUrl: `https://www.freejobalert.com/articles/budget-${id}` }));
    const fetchMock = vi.fn().mockResolvedValue(new Response('<html><body>Job details</body></html>'));
    vi.stubGlobal('fetch', fetchMock);

    await enrichPendingJobs({ maxJobs: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await enrichPendingJobs({ maxDurationMs: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('applies a joining caller’s remaining job budget to an active run', async () => {
    const [base] = parseHtmlToJobs('<a href="/articles/base">SSC Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com/');
    (await store.readStore()).jobs = [1, 2, 3, 4, 5].map(id => ({ ...base, id: `joined-budget-${id}`, sourceUrl: `https://www.freejobalert.com/articles/joined-budget-${id}` }));
    let release!: (response: Response) => void;
    let started!: () => void;
    const firstStarted = new Promise<void>(resolve => { started = resolve; });
    const fetchMock = vi.fn().mockImplementationOnce(() => new Promise<Response>(resolve => { release = resolve; started(); })).mockResolvedValue(new Response('<html></html>'));
    vi.stubGlobal('fetch', fetchMock);
    const running = enrichPendingJobs();
    await firstStarted;
    const joined = enrichPendingJobs({ maxJobs: 1 });
    release(new Response('<html></html>'));
    await Promise.all([running, joined]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it('aborts and awaits an already-running enrichment at the time budget', async () => {
    const [base] = parseHtmlToJobs('<a href="/articles/base">SSC Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com/');
    (await store.readStore()).jobs = [{ ...base, id: 'budget-stalled', sourceUrl: 'https://www.freejobalert.com/articles/budget-stalled' }];
    let respond!: (response: Response) => void;
    let signal!: AbortSignal;
    let started!: () => void;
    const fetchStarted = new Promise<void>(resolve => { started = resolve; });
    vi.stubGlobal('fetch', vi.fn((_url, options) => new Promise<Response>(resolve => { signal = options.signal; respond = resolve; started(); })));

    const running = enrichPendingJobs();
    await fetchStarted;
    let finished = false;
    const timed = enrichPendingJobs({ maxDurationMs: 20 }).then(() => { finished = true; });
    await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
    expect(signal.aborted).toBe(true);
    expect(finished).toBe(false);
    respond(new Response('<html></html>'));
    await Promise.all([running, timed]);
    expect(finished).toBe(true);
    expect((await store.readStore()).jobs[0].enrichedAt).toBeUndefined();
  });
  it('rejects generic rows and keeps rows with real signals', () => {
    const row = (title: string, vacancies = '', date = '') => `<tr><td>Teaching</td><td><a href="/articles/job">${title}</a></td><td>${vacancies}</td><td></td><td>${date}</td></tr>`;
    const headers = '<tr><th>Recruitment Board</th><th>Post Name</th><th>Vacancies</th><th>Qualification</th><th>Last Date</th></tr>';
    for (const title of ['Upcoming Notifications', 'Any Post Graduate', 'Click Here', 'Read More', 'View All']) {
      expect(parseLatestTableRows(`<table>${headers}${row(title, '100')}</table>`)).toEqual([]);
      expect(parseHtmlToJobs(`<a href="/articles/job">${title}</a>`, 'FreeJobAlert', 'https://example.com/')).toEqual([]);
    }
    expect(parseLatestTableRows(`<table>${headers}${row('AIIMS Staff Nurse', '20')}</table>`)).toMatchObject([{ organization: 'Teaching', vacancies: 20 }]);
    expect(parseLatestTableRows(`<table>${headers}${row('AIIMS Recruitment')}</table>`)).toHaveLength(1);
  });
  it('preserves a row when its deadline extends an expired title date', () => {
    const row = `<table><tr><th>Recruitment Board</th><th>Post Name</th><th>Vacancies</th><th>Qualification</th><th>Last Date</th></tr><tr><td>SSC</td><td><a href="/articles/ssc">SSC Recruitment Last Date: 01/01/2020</a></td><td>100</td><td>Graduate</td><td>31/12/2099</td></tr></table>`;
    expect(parseLatestTableRows(row)).toMatchObject([{ lastDate: '2099-12-31', status: 'active' }]);
  });
  it('parses seven-cell dates, advertisement and qualifications', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-07T12:00:00Z'));
    const row = `<table><tr><td>01/12/2026</td><td>IPPB</td><td><a href="/articles/ippb">IPPB Recruitment 2026</a></td><td>Any Graduate, Post Graduate, M.Sc, B.Sc, B.E, ITI, CA, MBA, LLB, MBBS</td><td>ADV 42</td><td>31/12/2026</td><td>Get Details</td></tr></table>`;
    try {
      expect(parseLatestTableRows(row)[0]).toMatchObject({ postedAt: '2026-12-01T00:00:00.000Z', advtNo: 'ADV 42', qualification: ['Graduate', 'Post-Graduate', 'B.Tech', 'Diploma'], examPhase: 'notification', canonicalExamKey: ['ippb', 'adv 42', 'ippb 2026'].join('\0') });
    } finally { vi.useRealTimers(); }
  });
  it.each([['b.e', ['B.Tech']], ['BE', ['B.Tech']], ['must be eligible', []]])('recognizes engineering qualification in %s', (qualification, expected) => {
    const row = `<table><tr><th>Recruitment Board</th><th>Post Name</th><th>Vacancies</th><th>Qualification</th><th>Last Date</th></tr><tr><td>SSC</td><td><a href="/articles/ssc">SSC Recruitment</a></td><td>100</td><td>${qualification}</td><td>31/12/2099</td></tr></table>`;
    expect(parseLatestTableRows(row)[0].qualification).toEqual(expected);
  });
  it.each(['IPPB', 'AIIMS', 'IIT', 'BARC', 'HAL'])('classifies %s as national even in a state hub', org => {
    const [job] = parseHtmlToJobs(`<a href="/articles/job">${org} Bihar Recruitment 2026</a>`, 'FreeJobAlert Bihar', 'https://www.freejobalert.com/bihar-government-jobs/');
    expect(job).toMatchObject({ level: 'national', state: 'All India' });
  });
  it.each(['IIT', 'NIT', 'IIIT'])('classifies %s posts by role while retaining national level', org => {
    for (const role of ['Administrative Officer', 'Technical Assistant', 'Engineer', 'Non-Teaching']) {
      const [job] = parseHtmlToJobs(`<a href="/articles/job">${org} Delhi ${role} Recruitment 2026</a>`, 'FreeJobAlert Bihar', 'https://www.freejobalert.com/bihar-government-jobs/');
      expect(job).toMatchObject({ category: 'State Govt', level: 'national', state: 'All India' });
      expect(job.shortName).toBe(org);
    }
    for (const role of ['Assistant Professor', 'Faculty', 'Lecturer']) {
      const [job] = parseHtmlToJobs(`<a href="/articles/job">${org} Delhi ${role} Recruitment 2026</a>`, 'FreeJobAlert', 'https://www.freejobalert.com/');
      expect(job).toMatchObject({ category: 'Teaching', level: 'national' });
    }
  });
  it.each(['NTA', 'UGC', 'DSSSB', 'CTET', 'PGT'])('classifies %s teaching notices', keyword => {
    const [job] = parseHtmlToJobs(`<a href="/notice">${keyword} Recruitment 2026</a>`, 'Generic', 'https://example.com/');
    expect(job.category).toBe('Teaching');
  });
  it.each(['Central Jail', 'Central Zone'])('keeps Bihar %s notices in the state', title => {
    const [job] = parseHtmlToJobs(`<a href="/articles/job">Bihar ${title} Recruitment 2026</a>`, 'FreeJobAlert Bihar', 'https://www.freejobalert.com/bihar-government-jobs/');
    expect(job).toMatchObject({ level: 'state', state: 'Bihar' });
  });
  it('parses job links and infers details', () => {
    const jobs = parseHtmlToJobs(html, 'Sarkari Result', 'https://example.com/latest');
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({ state: 'Bihar', level: 'state', category: 'Teaching', vacancies: 1250, applyUrl: '' });
    expect(jobs[1]).toMatchObject({ state: 'All India', level: 'national', category: 'SSC', vacancies: 500 });
  });
  it('filters navigation and boilerplate while retaining postings', () => {
    const links = ['FreeJobAlert.Com', 'Register for Job Alerts', 'All India Govt Jobs', '8th pass govt jobs', 'Admit Cards | Results', 'Home', 'Contact', 'SSC CGL Recruitment 2025', 'BPSC Teacher Admit Card 2025'];
    const markup = links.map((title, i) => `<a href="/link${i}">${title}</a>`).join('') + '<nav><a href="/menu">SSC Exam Notifications</a></nav>';
    expect(parseHtmlToJobs(markup, 'Sarkari Result', 'https://example.com').map(job => job.title)).toEqual([links[7], links[8]]);
  });
  it('recognizes official portal exam notices', () => {
    expect(parseHtmlToJobs('<a href="/exam">Civil Services Examination 2025</a>', 'UPSC Latest', 'https://upsc.gov.in/')[0].category).toBe('UPSC');
  });
  it('uses placeholders when a notice title lacks eligibility details', () => {
    const [job] = parseHtmlToJobs('<a href="/exam">Civil Services Examination 2025</a>', 'UPSC Latest', 'https://upsc.gov.in/');
    expect(job).toMatchObject({ vacancies: 0, qualification: [], minAge: 0, maxAge: 0, startDate: '', lastDate: '', feeGeneral: '', feeReserved: '' });
  });
  it('deduplicates normalized title and organization, retaining different organizations', () => {
    const job = parseHtmlToJobs(html, 'Sarkari Result', 'https://example.com/')[0];
    expect(deduplicateJobs([job, { ...job, title: job.title.toUpperCase().replace(' - ', ' ') }, { ...job, id: 'other', sourceUrl: 'https://example.com/other', organization: 'Other' }])).toHaveLength(2);
  });
  it('retains enriched details when merging duplicate jobs', () => {
    const job = parseHtmlToJobs(html, 'Sarkari Result', 'https://example.com/')[0];
    const details = {
      enrichedAt: '2026-12-06T12:00:00Z', summary: 'Enriched summary', lastDate: '2027-01-31',
      startDate: '2027-01-01', examDate: '2027-02-01', minAge: 18, maxAge: 30,
      feeGeneral: '500', feeReserved: '0', importantDates: [{ label: 'Exam', date: '2027-02-01' }],
      vacancyBreakdown: [{ label: 'General', value: '20' }], fees: [{ label: 'General', value: '500' }],
      selectionProcess: ['Exam'], applyUrl: 'https://example.com/apply',
      notificationUrl: 'https://example.com/notice', officialSiteUrl: 'https://example.com/official',
      salary: '10000', advtNo: 'ADV 1', applyMode: 'Online', dateModified: '2026-12-05', status: 'active' as const,
    };
    const enriched = { ...job, ...details };
    const { status: _status, ...retainedDetails } = details;
    expect(deduplicateJobs([job, enriched])[0]).toMatchObject(retainedDetails);
    expect(deduplicateJobs([enriched, job])[0]).toMatchObject(retainedDetails);
  });
  it.each(['dateModified', 'stageOneHash'] as const)('uses revised source fields when %s changes', revision => {
    const job = parseHtmlToJobs(html, 'Sarkari Result', 'https://example.com/')[0];
    const older = { ...job, lastDate: '2099-01-01', vacancies: 100, qualification: ['Graduate'], advtNo: 'OLD', dateModified: '2026-12-05', stageOneHash: 'old' };
    const newer = { ...older, lastDate: '2099-12-31', vacancies: 50, qualification: ['Diploma'], advtNo: 'NEW', ...(revision === 'dateModified' ? { dateModified: '2026-12-06' } : { stageOneHash: 'new' }) };
    expect(deduplicateJobs([older, newer])[0]).toMatchObject({ lastDate: newer.lastDate, vacancies: 50, qualification: ['Diploma'], advtNo: 'NEW', dateModified: newer.dateModified, stageOneHash: newer.stageOneHash });
    if (revision === 'dateModified') expect(deduplicateJobs([newer, older])[0].lastDate).toBe(newer.lastDate);
  });
  it.each(['result', 'admit_card', 'answer_key', 'syllabus'] as const)('reconciles %s across unenriched duplicates', status => {
    const job = parseHtmlToJobs(html, 'Sarkari Result', 'https://example.com/')[0];
    const notice = { ...job, status, examPhase: status, title: `${job.title} ${status}` };
    // Phase-distinct identities: an application notice and a phase notice stay separate.
    expect(deduplicateJobs([job, notice])).toHaveLength(2);
    expect(mergeSyncedJobs([], [job, notice])).toHaveLength(2);
    // Same-phase unenriched duplicates still reconcile and preserve the special status.
    const duplicate = { ...notice, id: 'other-id', title: notice.title.toUpperCase() };
    expect(deduplicateJobs([notice, duplicate])[0].status).toBe(status);
    expect(deduplicateJobs([duplicate, notice])[0].status).toBe(status);
    expect(mergeSyncedJobs([], [notice, duplicate])[0].status).toBe(status);
    expect(mergeSyncedJobs([], [duplicate, notice])[0].status).toBe(status);
  });
  it('isolates portal failures and falls back to cached jobs', async () => {
    try {
      expect(getInitialPortalStatuses()).toHaveLength(13);
      vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('<rss><channel><item><title>SSC Recruitment 2027</title><link>https://example.com/job</link></item></channel></rss>')).mockRejectedValue(new Error('offline')));
      const first = await syncAllPortals();
      expect(first.portals[0].status).toBe('ok');
      expect(first.portals.slice(1).every(portal => portal.status !== 'ok')).toBe(true);
      const second = await syncAllPortals();
      expect(second.portals[0].status).toBe('cached');
      expect(second.jobs).toEqual(expect.arrayContaining(first.jobs.filter(job => job.sourcePortal === first.portals[0].name)));
    } finally { vi.unstubAllGlobals(); }
  });
});

it('parses Bihar notices and rejects tenders and navigation', () => {
 const jobs = parseHtmlToJobs('<nav><a href="/n">Constable recruitment notice</a></nav><a href="/t">Constable recruitment tender</a><a href="/a">Constable recruitment advertisement 2026</a>', 'CSBC', 'https://csbc.bihar.gov.in/');
 expect(jobs).toHaveLength(1); expect(jobs[0]).toMatchObject({state:'Bihar', level:'state', category:'Police', examCenters:['Patna','Gaya','Muzaffarpur']});
});

it('classifies results and admit cards without claiming active vacancies', () => {
 const jobs = parseHtmlToJobs('<a href="/r">Constable recruitment result 2026</a><a href="/a">Constable admit card 2026</a><a href="/n">Constable recruitment notice 2026</a>', 'CSBC', 'https://example.org/');
 expect(jobs.map(j => j.status)).toEqual(['result', 'admit_card', 'unverified']);
 expect(jobs.every(j => j.examCenters.includes('Patna'))).toBe(true);
});

it.each(['Answer Key', 'answer-key', 'ANSWER_KEY', 'AnswerKey', 'Answer Keys'])('classifies %s notices as answer keys', title => {
 const [job] = parseHtmlToJobs(`<a href="/answer">SSC ${title} 2099</a>`, 'Generic', 'https://example.org/');
 expect(job.status).toBe('answer_key');
});

it('retains and classifies notices except on new-jobs-only feeds', () => {
  const titles = ['SSC Result 2099', 'SSC Admit Card 2099', 'SSC Answer_Key 2099', 'SSC Hall_Ticket 2099'];
  const markup = titles.map((title, i) => `<a href="/articles/notice-${i}">${title}</a>`).join('');
  for (const portal of ['Sarkari Result', 'Rojgar Result', 'UPSC Latest', 'Generic', 'FreeJobAlert Bihar']) {
    expect(parseHtmlToJobs(markup, portal, 'https://example.com/').map(job => job.status)).toEqual(['result', 'admit_card', 'answer_key', 'admit_card']);
  }
  for (const [portal, url] of [['FreeJobAlert RSS', 'https://example.com/feed/'], ['FreeJobAlert', 'https://example.com/feed/'], ['FreeJobAlert', 'https://example.com/latest-notifications/']]) {
    expect(parseHtmlToJobs(markup, portal, url)).toHaveLength(0);
  }
  expect(parseHtmlToJobs(markup, 'FreeJobAlert', 'https://example.com/')).toHaveLength(4);
});


it('infers categories from recruiting bodies and roles', () => {
  const titles = ['High Court Recruitment 2026', 'BPSC STET Notice 2026', 'BSSC Recruitment 2026', 'BPSSC SI Recruitment 2026', 'AEDO Recruitment 2026'];
  const markup = titles.map((title, i) => `<a href="/notice-${i}">${title}</a>`).join('');
  expect(parseHtmlToJobs(markup, 'Sarkari Result', 'https://example.com').map(job => job.category))
    .toEqual(['Judiciary', 'Teaching', 'SSC', 'Police', 'State PSC']);
});

it('rejects category URLs even when their titles resemble notices', () => {
  const paths = ['/', '/sarkariresult/', '/exam-pattern/', '/interview-results/', '/latest-notifications/', '/government-jobs-without-exams/', '/admit-card/', '/syllabus/', '/answer-key/', '/cut-off/'];
  const markup = paths.map(path => `<a href="${path}">SSC Recruitment Notice 2026</a>`).join('');
  expect(parseHtmlToJobs(markup, 'Sarkari Result', 'https://example.com')).toHaveLength(0);
});

it('caps each portal at 60 higher-signal notices', () => {
  const markup = Array.from({ length: 65 }, (_, i) => `<a href="/notice-${i}">SSC Examination ${i}</a>`).join('') + '<a href="/recruitment">SSC Recruitment 2026 100 Posts</a>';
  const jobs = parseHtmlToJobs(markup, 'Sarkari Result', 'https://example.com');
  expect(jobs).toHaveLength(60);
  expect(jobs.some(job => job.title === 'SSC Recruitment 2026 100 Posts')).toBe(true);
});

it('keeps national notices national on Bihar hub and classifies medical posts', () => {
 const jobs = parseHtmlToJobs('<a href="/s">SSC Recruitment 2027 20 Posts</a><a href="/m">SHSB Nurse Recruitment 2027</a>', 'FreeJobAlert Bihar', 'https://www.freejobalert.com/');
 expect(jobs[0]).toMatchObject({state:'All India',level:'national',category:'SSC'});
 expect(jobs[1]).toMatchObject({state:'Bihar',category:'Medical'});
});


it('cleans concatenated repeated titles and validates dates and status', () => {
  expect(cleanTitle('DM Khagaria Vacancy 2026 - 48 PostsDM Khagaria Vacancy 2026 - 48 Posts')).toBe('DM Khagaria Vacancy 2026 - 48 Posts');
  expect(cleanTitle('Vacancy 2026Collectorate 48 Posts')).toBe('Vacancy 2026 Collectorate 48 Posts');
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-06-15T12:00:00Z'));
  try {
    const markup = ['22/06/2026', '23-06-2026', '15/05/2026', '31/02/2026'].map((date, i) => `<a href="/${i}">SSC Recruitment ${i} Last Date : ${date}</a>`).join('') + '<a href="/result">SSC CGL Result Last Date : 01/01/2025</a>';
    const jobs = parseHtmlToJobs(markup, 'Sarkari Result', 'https://example.com');
    expect(jobs.map(j => [j.lastDate, j.status])).toEqual([['2026-06-22', 'closing_soon'], ['2026-06-23', 'active'], ['', 'unverified'], ['2025-01-01', 'result']]);
    expect(Date.parse(jobs[0].postedAt)).toBeGreaterThan(Date.parse(jobs[1].postedAt));
  } finally { vi.useRealTimers(); }
});

it('cancels a pending enrichment fetch when the deadline signal aborts', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/cancel">SSC Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  const controller = new AbortController();
  let cancelled = false;
  vi.stubGlobal('fetch', vi.fn((_url, options: RequestInit) => new Promise((_resolve, reject) => {
    options.signal!.addEventListener('abort', () => { cancelled = true; reject(new Error('aborted')); });
  })));
  try {
    const pending = enrichJobDetail(job, controller.signal);
    controller.abort();
    expect(await pending).toEqual(job);
    expect(cancelled).toBe(true);
  } finally { vi.unstubAllGlobals(); }
});

it('validates every enrichment redirect before fetching it', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/test">SSC Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  try {
    for (const location of ['http://127.0.0.1/', 'https://example.com/', 'https://freejobalert.com.example.com/', 'ftp://freejobalert.com/', 'http://[::1]/', 'http://']) {
      fetchMock.mockReset().mockResolvedValueOnce(new Response(null, { status: 302, headers: { location } }));
      expect(await enrichJobDetail(job)).toEqual(job);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0][1]).toMatchObject({ redirect: 'manual' });
    }
    fetchMock.mockReset()
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: '/articles/next' } }))
      .mockResolvedValueOnce(new Response('<script type="application/ld+json">{"@type":"JobPosting","title":"SSC Recruitment 2026","description":"Redirected summary"}</script>'));
    expect((await enrichJobDetail(job)).summary).toBe('Redirected summary');
    expect(String(fetchMock.mock.calls[1][0])).toBe('https://www.freejobalert.com/articles/next');
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ redirect: 'manual' });
    fetchMock.mockReset().mockImplementation(async () => new Response(null, { status: 302, headers: { location: '/articles/next' } }));
    expect(await enrichJobDetail(job)).toEqual(job);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  } finally { vi.unstubAllGlobals(); }
});

it('recomputes status when enrichment replaces an existing deadline', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/test">SSC Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  const page = '<table><tr><th>Important Dates</th></tr><tr><td>Last Date</td><td>31/12/2099</td></tr></table>';
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(page)));
  const result = await enrichJobDetail({ ...job, lastDate: '2020-01-01', status: 'unverified' });
  expect(result).toMatchObject({ lastDate: '2099-12-31', status: 'active' });
});

it('recomputes status when enrichment adds a future start date', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/test">SSC Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  const page = '<table><tr><th>Important Dates</th></tr><tr><td>Start Date</td><td>01/06/2099</td></tr></table>';
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(page)));
  try {
    const result = await enrichJobDetail({ ...job, lastDate: '2099-12-31', status: 'active' });
    expect(result).toMatchObject({ startDate: '2099-06-01', lastDate: '2099-12-31', status: 'upcoming' });
  } finally { vi.unstubAllGlobals(); }
});

it('enriches article structured data, tables and official links', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/test">SSC Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  const page = `<script type="application/ld+json">{"@type":"JobPosting","title":"SSC Recruitment 2026","description":"<p>Apply today</p>","datePublished":"2026-01-01","hiringOrganization":{"name":"Commission","sameAs":"http://gov.in/commission"}}</script>
  <table><tr><th colspan="2">Important Dates</th></tr><tr><td>Advertisement No</td><td>ADV 07/2026</td></tr><tr><td>Start Date</td><td>01/06/2026</td></tr><tr><td>Last Date</td><td>30-06-2026</td></tr></table>
  <table><tr><th>Vacancy Details</th></tr><tr><td>Total</td><td>48</td></tr></table>
  <table><tr><th>Application Fee</th></tr><tr><td>General</td><td>500</td></tr><tr><td>SC/ST</td><td>250</td></tr></table>
  <table><tr><th>Selection Process</th></tr><tr><td><ul><li>Written exam</li><li>Interview</li></ul></td></tr></table>
  <p>Age Limit: 18 - 37 Years. Qualification: 12th, Diploma</p>
  <table><tr><th>Important Links</th></tr><tr><td>Apply Online</td><td><a href="http://official.gov.in/apply">Click Here</a></td></tr><tr><td>Notification</td><td><a href="http://nic.in/notice.pdf">Download</a></td></tr></table>`;
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(page)));
  try {
    const result = await enrichJobDetail(job);
    expect(result).toMatchObject({organization:'Commission', summary:'Apply today', postedAt:'2026-01-01T00:00:00.000Z', startDate:'2026-06-01', lastDate:'2026-06-30', vacancies:48, feeGeneral:'500', feeReserved:'250', minAge:18, maxAge:37, qualification:['12th','Diploma'], selectionProcess:['Written exam','Interview'], applyUrl:'https://official.gov.in/apply', notificationUrl:'https://nic.in/notice.pdf', officialSiteUrl:'https://gov.in/commission', advtNo:'ADV 07/2026', examPhase:'notification', canonicalExamKey:['commission', 'adv 07 2026', 'ssc 2026'].join('\0')});
    expect(result.importantDates).toHaveLength(2);
    expect(result.enrichedAt).toBeTruthy();
  } finally { vi.unstubAllGlobals(); }
});

it('keeps deterministic article details when no LLM provider is configured', async () => {
  const bridge = await import('../services/llmBridge.js');
  const spy = vi.spyOn(bridge, 'extractWithFreeLlmBridge').mockResolvedValueOnce(null).mockResolvedValueOnce({isNewJob: true, title: '', organization: '', level: 'national', state: '', category: 'SSC', summary: 'LLM summary', lastDate: '', qualification: [], minAge: 0, maxAge: 0, vacancies: 0, importantDates: [], vacancyBreakdown: [], fees: [], selectionProcess: []});
  const [job] = parseHtmlToJobs('<a href="/articles/test">SSC Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  const page = '<article><table><tr><th>Important Dates</th></tr><tr><td>Last Date</td><td>31/12/2099</td></tr></table><p>Qualification: Graduate</p></article>';
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(page)));
  try {
    const result = await enrichJobDetail(job);
    expect(result).toMatchObject({ lastDate: '2099-12-31', qualification: ['Graduate'] });
    expect(result.enrichedAt).toBeUndefined();
    const retried = await enrichJobDetail(result);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(retried).toMatchObject({ lastDate: '2099-12-31', qualification: ['Graduate'], summary: 'LLM summary' });
    expect(retried.enrichedAt).toBeTruthy();
  } finally { spy.mockRestore(); vi.unstubAllGlobals(); }
});

it('keeps empty articles eligible for enrichment retry when no LLM is available', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/test">SSC Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<article></article>')));
  try {
    expect((await enrichJobDetail(job)).enrichedAt).toBeUndefined();
  } finally { vi.unstubAllGlobals(); }
});

it('extracts title vacancy counts only with explicit labels', async () => {
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response('<article></article>')));
  try {
    for (const [title, vacancies] of [['12th pass Recruitment 2026', 0], ['10th pass Recruitment 2026', 0], ['Clerk 100 posts', 100], ['Clerk 935 vacancies', 935], ['Clerk Total: 150', 150], ['BPSC 935 AEDO Recruitment 2026', 0]] as const) {
      const [job] = parseHtmlToJobs(`<a href="/articles/test">${title}</a>`, 'FreeJobAlert', 'https://www.freejobalert.com');
      expect((await enrichJobDetail({ ...job, title })).vacancies).toBe(vacancies);
    }
  } finally { vi.unstubAllGlobals(); }
});

it('reads short trending keys', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    if (String(input).includes('trending.json')) return new Response(JSON.stringify([{ t: 'Unique Trending Recruitment 2027', u: 'https://official.gov.in/trending', v: 42 }]));
    throw new Error('offline');
  }));
  try {
    const result = await syncAllPortals();
    expect(result.trending).toEqual([{title:'Unique Trending Recruitment 2027',url:'https://official.gov.in/trending',views:42}]);
    expect(getTrendingItems()).toEqual(result.trending);
    const {readStore} = await import('../services/store.js');
    expect((await readStore()).jobs).toEqual(expect.arrayContaining([expect.objectContaining({sourceUrl:'https://official.gov.in/trending', isTrending:true, trendingScore:42})]));
    expect(result.portals.find(portal => portal.id === 'free-job-alert-trending')).toMatchObject({ status: 'ok', fetchedCount: 1 });
    expect(result.jobs).toEqual(expect.arrayContaining([expect.objectContaining({ title: 'Unique Trending Recruitment 2027', sourceUrl: 'https://official.gov.in/trending', isTrending: true, trendingScore: 42 })]));
  } finally { vi.unstubAllGlobals(); }
});

it('enriches heading and list sections and links outside tables', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/aedo">BPSC 935 AEDO Recruitment 2027</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  const page = `<article><h2>Important Dates</h2><ul><li>Last Date to Apply Online: 30-12-2026</li></ul>
    <h3>Application Fee</h3><ul><li>General / OBC: Rs. 100/-</li></ul>
    <h4>Vacancy Details</h4><ul><li>Assistant: 935</li></ul>
    <strong>Selection Process</strong><ol><li>Written exam</li><li>Interview</li></ol>
    <a href="https://facebook.com/apply">Apply Online</a><a href="https://official.gov.in/apply">Apply Online</a>
    <a href="https://official.gov.in/notice">Notification</a></article>`;
  const fetchMock = vi.fn().mockResolvedValue(new Response(page));
  vi.stubGlobal('fetch', fetchMock);
  try {
    const result = await enrichJobDetail(job);
    expect(result).toMatchObject({ vacancies: 935, lastDate: '2026-12-30', importantDates: [{ label: 'Last Date to Apply Online', date: '2026-12-30' }], fees: [{ label: 'General / OBC', value: 'Rs. 100/-' }], vacancyBreakdown: [{ label: 'Assistant', value: '935' }], selectionProcess: ['Written exam', 'Interview'], applyUrl: 'https://official.gov.in/apply', notificationUrl: 'https://official.gov.in/notice' });
    expect(fetchMock.mock.calls[0][1].headers).toMatchObject({ 'User-Agent': expect.stringContaining('Mozilla/5.0'), Accept: 'text/html' });
  } finally { vi.unstubAllGlobals(); }
});

it('uses state hubs and a state government fallback category', () => {
  const hubs = { maharashtra: 'Maharashtra', mh: 'Maharashtra', up: 'Uttar Pradesh', mp: 'Madhya Pradesh', rajasthan: 'Rajasthan', delhi: 'Delhi', wb: 'West Bengal', tn: 'Tamil Nadu' };
  for (const [slug, state] of Object.entries(hubs)) {
    const [job] = parseHtmlToJobs('<a href="/job">Local Recruitment 2027</a>', 'FreeJobAlert', `https://www.freejobalert.com/${slug}-government-jobs/`);
    expect(job).toMatchObject({ state, category: 'State Govt' });
  }
});

 it('parses six-cell rows and filters result articles', () => {
  const html = `<table><tr><td>01/01/2027</td><td>SSC</td><td><a href="/articles/ssc-job-123">SSC Recruitment 2027 100 Posts</a></td><td>12th</td><td>ABC</td><td>30/12/2099</td></tr></table><a href="/articles/result-1">SSC Result 2027</a><a href="/articles/admit-2">SSC Admit Card 2027</a>`;
  expect(parseLatestTableRows(html)[0]).toMatchObject({organization:'SSC',vacancies:100,qualification:['12th'],advtNo:'ABC',lastDate:'2099-12-30',applyUrl:''});
  expect(parseHtmlToJobs(html,'FreeJobAlert','https://www.freejobalert.com/latest-notifications/')).toHaveLength(1);
 });


it('parses natural and ISO dates in important dates, summaries and structured data', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/date">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  for (const value of ['7 December 2099', '07 Dec 2099', 'December 7, 2099', '2099-12-07']) {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(`<table><tr><th>Important Dates</th></tr><tr><td>Last Date</td><td>${value}</td></tr></table>`)));
    expect((await enrichJobDetail(job)).lastDate).toBe('2099-12-07');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(`<script type="application/ld+json">${JSON.stringify({'@type':'JobPosting', title: job.title, validThrough:value})}</script>`)));
    expect((await enrichJobDetail(job)).lastDate).toBe('2099-12-07');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(`<article>Last Date: ${value}</article>`)));
    expect((await enrichJobDetail(job)).lastDate).toBe('2099-12-07');
  }
  vi.unstubAllGlobals();
});

it.each(['Last Date', 'Due Date'])('uses the extended deadline from important dates for %s', async label => {
  const [job] = parseHtmlToJobs('<a href="/articles/date">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(`<table><tr><th>Important Dates</th></tr><tr><td>${label}</td><td>30-11-2099 (extended to 31-12-2099)</td></tr></table>`)));
  expect((await enrichJobDetail(job)).lastDate).toBe('2099-12-31');
});

it('ignores non-application deadlines when selecting the application deadline', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/date">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  const page = '<table><tr><th>Important Dates</th></tr><tr><td>Exam Deadline</td><td>01-01-2020</td></tr><tr><td>Fee Deadline</td><td>02-01-2020</td></tr><tr><td>Application Deadline</td><td>31-12-2099</td></tr></table>';
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(page)));
  try {
    expect((await enrichJobDetail(job)).lastDate).toBe('2099-12-31');
  } finally { vi.unstubAllGlobals(); }
});

it('parses five, six and seven cell tables with generic links', () => {
  const rows = [
    ['SSC','Clerk Recruitment 2099','100','7 December 2099','Get Details'],
    ['SSC','Clerk Recruitment 2099','12th','100','07 Dec 2099','Click Here'],
    ['01/01/2099','SSC','Clerk Recruitment 2099','12th','100','December 7, 2099','View'],
  ];
  for (const cells of rows) {
    const headers = cells.length === 5 ? ["Recruitment Board", "Post Name", "Vacancies", "Last Date", "Links"] : cells.length === 6 ? ["Recruitment Board", "Post Name", "Qualification", "Vacancies", "Last Date", "Links"] : ["Post Date", "Recruitment Board", "Post Name", "Qualification", "Vacancies", "Last Date", "Links"];
    const html = `<table><thead><tr>${headers.map(header => `<th>${header}</th>`).join('')}</tr></thead><tr>${cells.map((cell, i) => `<td>${i === cells.length - 1 ? `<a href="/articles/clerk">${cell}</a>` : cell}</td>`).join('')}</tr></table>`;
    expect(parseLatestTableRows(html)[0]).toMatchObject({organization:'SSC', title:'Clerk Recruitment 2099', vacancies:100, lastDate:'2099-12-07', summary:expect.stringContaining('100 vacancies')});
  }
});

it('accepts a year-like count in an explicit Vacancies column', () => {
  const html = `<table><tr><th>Recruitment Board</th><th>Post Name</th><th>Vacancies</th><th>Last Date</th><th>Links</th></tr><tr><td>SSC</td><td><a href="/articles/job">Clerk Recruitment</a></td><td>2026</td><td>31-12-2099</td><td>Links</td></tr></table>`;
  expect(parseLatestTableRows(html)[0]).toMatchObject({ vacancies: 2026 });
});

it.each(['Application Window', 'Application Cut Off Window'])('uses the end of %s as the deadline', header => {
  const html = `<table><tr><th>Recruitment Board</th><th>Post Name</th><th>${header}</th><th>Vacancies</th><th>Links</th></tr><tr><td>SSC</td><td><a href="/articles/job">Clerk Recruitment</a></td><td>01-01-2020 to 31-12-2099</td><td>100</td><td>Links</td></tr></table>`;
  expect(parseLatestTableRows(html)[0]).toMatchObject({ lastDate: '2099-12-31', status: 'active' });
});

it.each(['Last Date', 'Application Deadline'])('extracts current and range deadlines from %s', header => {
  for (const value of ['31-12-2099 (extended from 30-11-2099)', '31-12-2099 (earlier 30-11-2099)', '01-01-2020 to 31-12-2099']) {
    const html = `<table><tr><th>Recruitment Board</th><th>Post Name</th><th>Number of Posts</th><th>${header}</th><th>Links</th></tr><tr><td>SSC</td><td><a href="/articles/job">Clerk Recruitment</a></td><td>123</td><td>${value}</td><td>Links</td></tr></table>`;
    expect(parseLatestTableRows(html)[0]).toMatchObject({ vacancies: 123, lastDate: '2099-12-31' });
  }
});

it.each(['30-11-2099 (extended to 31-12-2099)', '30-11-2099 (extended up to 31-12-2099)'])('uses the revised deadline from %s', value => {
  const html = `<table><tr><th>Recruitment Board</th><th>Post Name</th><th>Number of Posts</th><th>Last Date</th><th>Links</th></tr><tr><td>SSC</td><td><a href="/articles/job">Clerk Recruitment</a></td><td>123</td><td>${value}</td><td>Links</td></tr></table>`;
  expect(parseLatestTableRows(html)[0]).toMatchObject({ lastDate: '2099-12-31' });
});

it('uses a natural-language extended deadline after a numeric date', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-06-15T12:00:00Z'));
  try {
    const html = `<table><tr><th>Recruitment Board</th><th>Post Name</th><th>Number of Posts</th><th>Last Date</th><th>Links</th></tr><tr><td>SSC</td><td><a href="/articles/job">Clerk Recruitment</a></td><td>123</td><td>01/01/2026 extended to 20th September 2026</td><td>Links</td></tr></table>`;
    expect(parseLatestTableRows(html)[0]).toMatchObject({ lastDate: '2026-09-20' });
  } finally { vi.useRealTimers(); }
});

it.each([
  [['Recruitment Board', 'Post Name', 'Post Code', 'Postal Address', 'Vacancies', 'Last Date'], ['SSC', 'Clerk Recruitment', '123', '456 Main Street', '100', '31-12-2099']],
  [['Recruitment Board', 'Post Name', 'Post Code', 'Total Posts', 'Last Date'], ['SSC', 'Clerk Recruitment', '123', '200', '31-12-2099']],
])('selects vacancy counts from %j', (headers, cells) => {
  const html = `<table><tr>${headers.map(header => `<th>${header}</th>`).join('')}</tr><tr>${cells.map((cell, i) => `<td>${i === 1 ? `<a href="/articles/job">${cell}</a>` : cell}</td>`).join('')}</tr></table>`;
  expect(parseLatestTableRows(html)[0]).toMatchObject({ vacancies: headers.includes('Vacancies') ? 100 : 200, lastDate: '2099-12-31' });
});

it.each([
  [['Board', 'Assistant Recruitment', '100', '31-12-2099', 'Get Details'], 100, undefined],
  [['Board', 'Assistant Recruitment', '2025', '31-12-2099', 'Get Details'], 0, '2025'],
  [['Board', 'Assistant Recruitment', '2025 Posts', '31-12-2099', 'Get Details'], 2025, undefined],
  [['Board', 'Assistant Recruitment', 'Graduate', '100', '31-12-2099', 'Apply Online'], 100, undefined],
  [['Board', 'General Counsellor - 2 Posts', 'Graduate', '8535', '31-12-2099'], 2, '8535'],
  [['RCF', 'Technician Trainee - 56 Posts', 'Graduate', '15072026', '31-12-2099'], 56, '15072026'],
  [['Board', 'Assistant Recruitment', 'Graduate', '01/2026', '31-12-2099'], 0, '01/2026'],
  [['Board', 'Assistant Recruitment', 'Graduate', '2026', '31-12-2099'], 0, '2026'],
  [['Board', 'Assistant Recruitment', 'Graduate', '2034', '31-12-2099'], 0, '2034'],
  [['Board', 'Assistant Recruitment', 'Graduate', '2040', '31-12-2099'], 0, '2040'],
  [['Board', 'Assistant Recruitment', 'Graduate', '2019', '31-12-2099'], 0, '2019'],
  [['Board', 'Assistant Recruitment', 'Graduate', '2025', '31-12-2099', 'Get Details'], 0, '2025'],
  [['Board', 'Assistant Recruitment', 'Graduate', '2025 Posts', '31-12-2099'], 2025, undefined],
])('infers headerless columns in %j', (cells, vacancies, advtNo) => {
  const html = `<table><tr>${cells.map((cell, i) => `<td>${i === 1 ? `<a href="/articles/job">${cell}</a>` : cell}</td>`).join('')}</tr></table>`;
  const job = parseLatestTableRows(html)[0];
  expect(job).toMatchObject({ vacancies, lastDate: '2099-12-31' });
  expect(job.advtNo).toBe(advtNo);
});

it.each([['BPSC', 'State PSC'], ['CSBC', 'Police'], ['UPSC Latest', 'UPSC']])('preserves %s portal category', (portal, category) => {
  const html = '<table><tr><td>Board</td><td><a href="/articles/job">Assistant Recruitment</a></td><td>100</td><td>31-12-2099</td><td>Links</td></tr></table>';
  expect(parseLatestTableRows(html, portal, 'https://example.com/')[0]).toMatchObject({ category });
});

it.each(['Start Date', 'Exam Date', 'Exam Deadline', 'Other', 'Cut Off Date', 'Cut Off Window'])('ignores dates under %s headers', header => {
  const html = `<table><tr><th>Recruitment Board</th><th>Post Name</th><th>${header}</th><th>Other</th><th>Links</th></tr><tr><td>Board</td><td><a href="/articles/job">Assistant Recruitment</a></td><td>01-01-2020</td><td>31-12-2099</td><td>Links</td></tr></table>`;
  const job = parseLatestTableRows(html)[0];
  expect(job).toMatchObject({ vacancies: 0, lastDate: '', qualification: [] });
  expect(job.advtNo).toBeUndefined();
});

it.each([['450', 0, '2025'], ['450 Posts', 0, '2025']])('requires explicit sibling count evidence: %s', (sibling, vacancies, advtNo) => {
  const rows = [['First Recruitment', sibling], ['Second Recruitment', '2025']];
  const html = `<table>${rows.map(([title, count], i) => `<tr><td>Board</td><td><a href="/articles/job${i}">${title}</a></td><td>Graduate</td><td>${count}</td><td>31-12-2099</td></tr>`).join('')}</table>`;
  const job = parseLatestTableRows(html)[1];
  expect(job.vacancies).toBe(vacancies);
  expect(job.advtNo).toBe(advtNo);
});

it.each(['<td>Last Date: 31-12-2099</td>', '<td>Last Date</td><td>31-12-2099</td>'])('extracts deadline beside fee list: %s', async cells => {
  const [job] = parseHtmlToJobs('<a href="/articles/fees">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(`<table><tr><td><ul><li>General: Rs. 100</li></ul></td>${cells}</tr></table>`)));
  const result = await enrichJobDetail(job);
  expect(result.lastDate).toBe('2099-12-31');
  expect(result.fees).toEqual([{ label: 'General', value: 'Rs. 100' }]);
  vi.unstubAllGlobals();
});

it.each(['Overview', 'Application Fee'])('treats pay list values as salary, not fees under %s', async heading => {
  const [job] = parseHtmlToJobs('<a href="/articles/pay">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(`<table><tr><th>${heading}</th></tr><tr><td><ul><li>Pay: Rs. 50000</li></ul></td></tr></table>`)));
  const result = await enrichJobDetail(job);
  expect(result.salary).toBe('Rs. 50000');
  expect(result.fees ?? []).not.toEqual(expect.arrayContaining([expect.objectContaining({ label: 'Pay' })]));
  vi.unstubAllGlobals();
});

it('associates numeric pay labels with list values', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/pay">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<table><tr><td>Pay Level 7</td><td><ul><li>Rs. 44900</li></ul></td></tr></table>')));
  const result = await enrichJobDetail(job);
  expect(result.salary).toBe('Rs. 44900');
  expect(result.fees ?? []).toEqual([]);
  vi.unstubAllGlobals();
});

it('retains the row pair when a list cannot be associated', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/pay">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<table><tr><td>Pay Level: monthly</td><td><ul><li>Rs. 44900</li></ul></td></tr></table>')));
  const result = await enrichJobDetail(job);
  expect(result.salary).toBe('Rs. 44900');
  vi.unstubAllGlobals();
});

it.each([
  '<h2>Vacancy Details</h2><table><tr><td>Category</td><td><ul><li>General: 100</li><li>OBC: 50</li></ul></td></tr></table>',
  '<table><tr><td><strong>Vacancy Details</strong><ul><li>General: 100</li><li>OBC: 50</li></ul></td><td>Other</td></tr></table>',
])('does not classify vacancy categories as fees', async page => {
  const [job] = parseHtmlToJobs('<a href="/articles/vacancy">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(page)));
  try {
    const result = await enrichJobDetail(job);
    expect(result.vacancyBreakdown).toEqual([{ label: 'General', value: '100' }, { label: 'OBC', value: '50' }]);
    expect(result.fees ?? []).toEqual([]);
  } finally { vi.unstubAllGlobals(); }
});

it.each(['', '<h2>Vacancy Details</h2>'])('prioritizes vacancy column headers after %j', async heading => {
  const [job] = parseHtmlToJobs('<a href="/articles/vacancy">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  const page = `${heading}<table><tr><th>Post</th><th>Qualification</th><th>Vacancies</th></tr><tr><td>Assistant</td><td>Graduate</td><td>42</td></tr></table>`;
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(page)));
  try {
    const result = await enrichJobDetail(job);
    expect(result.vacancyBreakdown).toEqual([{ label: 'Assistant', value: '42' }]);
  } finally { vi.unstubAllGlobals(); }
});

it.each(['Payment Mode', 'Fee Payment Mode'])('keeps %s in fees and excludes salary labels', async label => {
  const [job] = parseHtmlToJobs('<a href="/articles/fees">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  const page = `<table><tr><th>Application Fee</th></tr><tr><td>${label}</td><td>Online / Rs. 100</td></tr><tr><td><ul><li>Pay Scale: Rs. 50000</li></ul></td></tr></table>`;
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(page)));
  try {
    const result = await enrichJobDetail(job);
    expect(result.salary).toBe('Rs. 50000');
    expect(result.fees).toEqual([{ label, value: 'Online / Rs. 100' }]);
  } finally { vi.unstubAllGlobals(); }
});

it('does not infer salary from payment mode', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/fees">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<table><tr><th>Application Fee</th></tr><tr><td>Payment Mode</td><td>Online / Rs. 100</td></tr></table>')));
  try {
    const result = await enrichJobDetail(job);
    expect(result.salary).toBeUndefined();
    expect(result.fees).toEqual([{ label: 'Payment Mode', value: 'Online / Rs. 100' }]);
  } finally { vi.unstubAllGlobals(); }
});

it('extracts multiple date lists under an overview heading', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/dates">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  const page = '<table><tr><th>Overview</th></tr><tr><td>Start Date</td><td><ul><li>01-12-2099</li></ul></td><td>Exam Date</td><td><ul><li>15-01-2100</li></ul></td></tr></table>';
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(page)));
  const result = await enrichJobDetail(job);
  expect(result.startDate).toBe('2099-12-01');
  expect(result.importantDates).toEqual([{ label: 'Start Date', date: '2099-12-01' }, { label: 'Exam Date', date: '2100-01-15' }]);
  vi.unstubAllGlobals();
});

it('extracts fee lists under an overview heading', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/fees">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<table><tr><th>Overview</th></tr><tr><td>Application Fee</td><td><ul><li>General: Rs. 500</li><li>SC/ST: Nil</li></ul></td></tr></table>')));
  expect((await enrichJobDetail(job)).fees).toEqual([{ label: 'General', value: 'Rs. 500' }, { label: 'SC/ST', value: 'Nil' }]);
  vi.unstubAllGlobals();
});

it.each(['<h2>Vacancy Details</h2><table>', '<table><tr><th>Vacancy Details</th></tr>'])('prioritizes explicit fee rows under vacancy headings: %s', async heading => {
  const [job] = parseHtmlToJobs('<a href="/articles/fees">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  const page = `${heading}<tr><td>Application Fee</td><td><ul><li>General: Rs. 500</li><li>SC/ST: 100</li></ul></td></tr><tr><td>Application Fee</td><td><ul><li>Rs. 500</li></ul></td></tr></table>`;
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(page)));
  const result = await enrichJobDetail(job);
  expect(result.fees).toEqual([{ label: 'General', value: 'Rs. 500' }, { label: 'SC/ST', value: '100' }, { label: 'Application Fee', value: 'Rs. 500' }]);
  expect(result.vacancyBreakdown || []).toEqual([]);
  vi.unstubAllGlobals();
});

it.each([
  ['<td><ul><li>Application Fee: 100</li></ul></td><td>Other</td>', 'Application Fee'],
  ['<td>Application Fee</td><td><ul><li>SC/ST: 100</li></ul></td>', 'SC/ST'],
])('isolates fee context under vacancy headings: %s', async (cells, label) => {
  const [job] = parseHtmlToJobs('<a href="/articles/fees">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(`<h2>Vacancy Details</h2><table><tr>${cells}</tr></table>`)));
  try {
    const result = await enrichJobDetail(job);
    expect(result.fees).toEqual([{ label, value: '100' }]);
    expect(result.vacancies).toBe(0);
    expect(result.vacancyBreakdown || []).toEqual([]);
  } finally { vi.unstubAllGlobals(); }
});

it.each([['Pay Level', '7'], ['Grade Pay', '4600']])('excludes %s from vacancy rows', async (label, value) => {
  const [job] = parseHtmlToJobs('<a href="/articles/pay">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(`<h2>Vacancy Details</h2><table><tr><td>${label}</td><td>${value}</td></tr></table>`)));
  try {
    const result = await enrichJobDetail(job);
    expect(result.vacancyBreakdown || []).toEqual([]);
    expect(result.vacancies).toBe(0);
  } finally { vi.unstubAllGlobals(); }
});

it.each(['<h2>Selection Process</h2><table>', '<table><tr><th colspan="2">Selection Process</th></tr>'])('extracts selection lists under section heading: %s', async heading => {
  const [job] = parseHtmlToJobs('<a href="/articles/selection">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  const page = `${heading}<tr><td><ul><li>Written Exam</li></ul></td><td><ul><li>Interview</li></ul></td></tr></table>`;
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(page)));
  try {
    expect((await enrichJobDetail(job)).selectionProcess).toEqual(['Written Exam', 'Interview']);
  } finally { vi.unstubAllGlobals(); }
});

it('accumulates selection stages across table rows', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/selection">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  const page = '<h2>Vacancy Details</h2><table><tr><td>Selection Process</td><td><ul><li>Written Exam</li></ul></td></tr><tr><td>Selection Process</td><td><ul><li>Interview</li></ul></td></tr></table>';
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(page)));
  try {
    expect((await enrichJobDetail(job)).selectionProcess).toEqual(['Written Exam', 'Interview']);
  } finally { vi.unstubAllGlobals(); }
});

it.each(['Application Deadline', 'Application Cut Off Window'])('extracts deadlines under %s headers', header => {
  const html = `<table><tr><th>Posted Date</th><th>Recruitment Board</th><th>Post Name</th><th>Qualification</th><th>${header}</th><th>Links</th></tr><tr><td>01-01-2099</td><td>SSC</td><td><a href="/articles/job">Assistant Recruitment</a></td><td>Graduate</td><td>31-12-2099</td><td>Links</td></tr></table>`;
  expect(parseLatestTableRows(html)[0].lastDate).toBe('2099-12-31');
});

it('extracts mixed label and list rows alongside colon-separated lists', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/mixed">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  const page = `<table><tr><td>Application Fee</td><td><ul><li>Rs. 100</li></ul></td></tr>
    <tr><td>Last Date</td><td><ul><li>31-12-2099</li></ul></td></tr>
    <tr><td>Selection Process</td><td><ul><li>CBT</li><li>View Appendix</li><li>Interview</li></ul></td></tr>
    <tr><td>Application Fee</td><td><ul><li>General: Rs. 200</li></ul></td></tr></table>`;
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(page)));
  const result = await enrichJobDetail(job);
  expect(result.lastDate).toBe('2099-12-31');
  expect(result.fees).toEqual([{ label: 'Application Fee', value: 'Rs. 100' }, { label: 'General', value: 'Rs. 200' }]);
  expect(result.selectionProcess).toEqual(['CBT', 'Interview']);
  vi.unstubAllGlobals();
});

it.each([
  ['<li>Written Exam</li><li>Interview</li>', '<td>Last Date: 31-12-2099</td>', ['Written Exam', 'Interview']],
  ['<li>CBT</li>', '<td>Last Date</td><td>31-12-2099</td>', ['CBT']],
])('extracts selection and deadline from a mixed row', async (items, deadlineCells, selectionProcess) => {
  const [job] = parseHtmlToJobs('<a href="/articles/mixed">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(`<table><tr><td>Selection Process</td><td><ul>${items}</ul></td>${deadlineCells}</tr></table>`)));
  try {
    expect(await enrichJobDetail(job)).toMatchObject({ selectionProcess, lastDate: '2099-12-31' });
  } finally { vi.unstubAllGlobals(); }
});

it('extracts colon-separated selection stages from a mixed table row', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/mixed">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  const page = '<table><tr><td>Selection Process</td><td><ul><li>Stage 1: CBT</li><li>Stage 2: Interview</li></ul></td></tr></table>';
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(page)));
  expect((await enrichJobDetail(job)).selectionProcess).toEqual(['Stage 1: CBT', 'Stage 2: Interview']);
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<table><tr><td>Selection Process</td><td><ul><li>Stage 1: CBT</li><li>Interview</li></ul></td></tr></table>')));
  expect((await enrichJobDetail(job)).selectionProcess).toEqual(['Stage 1: CBT', 'Interview']);
  vi.unstubAllGlobals();
});

it('uses RSS descriptions for stage one summaries and deadlines', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    if (String(input).endsWith('/feed/')) return new Response('<rss><channel><item><title><![CDATA[SSC Clerk Recruitment 2099]]></title><link><![CDATA[https://example.com/rss-clerk]]></link><pubDate>Mon, 07 Dec 2026 09:00:00 GMT</pubDate><updated>2026-12-07T10:00:00Z</updated><description><![CDATA[<p>Applications close. Last Date: 7 December 2099</p>]]></description></item></channel></rss>');
    throw new Error('offline');
  }));
  try {
    const result = await syncAllPortals();
    expect(result.jobs.find(job => job.sourceUrl === 'https://example.com/rss-clerk')).toMatchObject({summary:'Applications close. Last Date: 7 December 2099',lastDate:'2099-12-07', postedAt:'2026-12-07T09:00:00.000Z', dateModified:'2026-12-07T10:00:00Z'});
  } finally { vi.unstubAllGlobals(); }
});

it('uses RSS description deadlines before filtering expired titles', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    if (String(input).endsWith('/feed/')) return new Response('<rss><channel><item><title>SSC Clerk Recruitment Last Date: 01/01/2020</title><link>https://example.com/rss-extended</link><description>Last Date: 31 December 2099</description></item><item><title>SSC Officer Recruitment Last Date: 01/01/2020</title><link>https://example.com/rss-expired</link><description>Last Date: 1 January 2021</description></item></channel></rss>');
    throw new Error('offline');
  }));
  try {
    const result = await syncAllPortals();
    expect(result.jobs.find(job => job.sourceUrl === 'https://example.com/rss-extended')).toMatchObject({ lastDate: '2099-12-31', status: 'active' });
    expect(result.jobs.find(job => job.sourceUrl === 'https://example.com/rss-expired')).toBeUndefined();
  } finally { vi.unstubAllGlobals(); }
});

it('passes only JobPosting JSON-LD to the bounded core snippet', async () => {
  const bridge = await import('../services/llmBridge.js');
  const spy = vi.spyOn(bridge, 'extractWithFreeLlmBridge').mockResolvedValue(null);
  const [job] = parseHtmlToJobs('<a href="/articles/core">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  const graph = ['BreadcrumbList', 'NewsMediaOrganization', 'WebSite', 'FAQPage'].map(type => ({'@type': type, name: `NOISE_${type}`}));
  graph.push({'@type': 'JobPosting', name: 'KEEP_JOB_POSTING', title: job.title} as typeof graph[number]);
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(`<script type="application/ld+json">${JSON.stringify({'@graph': graph})}</script><table><tr><th>Eligibility</th><td>${'x'.repeat(2000)}</td></tr></table>`)));
  try {
    await enrichJobDetail(job);
    const core = spy.mock.calls[0][0];
    expect(core).toContain('KEEP_JOB_POSTING');
    expect(core.length).toBeLessThanOrEqual(3200);
    for (const type of ['BreadcrumbList', 'NewsMediaOrganization', 'WebSite', 'FAQPage']) expect(core).not.toContain(`NOISE_${type}`);
  } finally { spy.mockRestore(); vi.unstubAllGlobals(); }
});

it('merges fresh stage-one fields with nonempty old enriched fields', async () => {
  const store = await import('../services/store.js');
  const url = 'https://example.com/merge-priority';
  const [base] = parseHtmlToJobs(`<a href="${url}">SSC Merge Recruitment 2099</a>`, 'FreeJobAlert RSS', 'https://www.freejobalert.com');
  const old = {...base, id: 'retained-id', dateModified: 'same', enrichedAt: 'previous', summary: 'Enriched summary', lastDate: '', applyUrl: '', notificationUrl: 'https://official.gov.in/old.pdf'};
  const saved = {jobs: [old], bookmarks: [], profile: {name: '', homeState: '', preferredCenters: [], targetCategories: []}, portalStatuses: []};
  const read = vi.spyOn(store, 'readStore').mockResolvedValue(saved);
  const update = vi.spyOn(store, 'updateStore').mockImplementation(async fn => { fn(saved); return saved; });
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    if (String(input).endsWith('/feed/')) return new Response(`<rss><channel><item><title>SSC Merge Recruitment 2099</title><link>${url}</link><updated>same</updated><description>Last Date: 7 December 2099</description></item></channel></rss>`);
    throw new Error('offline');
  }));
  try {
    const result = await syncAllPortals();
    expect(result.jobs.find(job => job.sourceUrl === url)).toMatchObject({id: 'retained-id', summary: 'Enriched summary', lastDate: '2099-12-07', enrichedAt: 'previous', notificationUrl: 'https://official.gov.in/old.pdf'});
  } finally { read.mockRestore(); update.mockRestore(); vi.unstubAllGlobals(); }
});

it('retains missing stored jobs and prunes only expired jobs', async () => {
  const store = await import('../services/store.js');
  const [base] = parseHtmlToJobs('<a href="https://example.com/stored">Stored Recruitment 2099</a>', 'UPSC Latest', 'https://example.com');
  const saved = {jobs: [
    {...base, id: 'kept', lastDate: '2099-12-31'},
    {...base, id: 'expired', title: 'Expired Recruitment', sourceUrl: 'https://example.com/expired', lastDate: '2000-01-01'},
    {...base, id: 'bookmarked', title: 'Bookmarked Recruitment', sourceUrl: 'https://example.com/bookmarked', lastDate: '2000-01-01'},
    {...base, id: 'local', title: 'Local Recruitment', sourceUrl: 'https://example.com/local', lastDate: '2000-01-01'},
    {...base, id: 'answer', title: 'Answer Recruitment', sourceUrl: 'https://example.com/answer', lastDate: '2000-01-01', status: 'answer_key' as const},
    {...base, id: 'result', title: 'Result Recruitment', sourceUrl: 'https://example.com/result', lastDate: '2000-01-01', status: 'result' as const},
  ], bookmarks: ['kept', 'bookmarked'], profile: {name: '', homeState: '', preferredCenters: [], targetCategories: []}, portalStatuses: []};
  const read = vi.spyOn(store, 'readStore').mockResolvedValue(saved);
  const update = vi.spyOn(store, 'updateStore').mockImplementation(async fn => { fn(saved); return saved; });
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
  try {
    const result = await syncAllPortals(['local']);
    expect(result.jobs.map(job => job.id)).toEqual(expect.arrayContaining(['kept', 'result', 'bookmarked', 'local', 'answer']));
    expect(result.jobs.map(job => job.id)).not.toContain('expired');
    expect(saved.jobs.map(job => job.id)).toEqual(expect.arrayContaining(['kept', 'result']));
    expect(saved.jobs.map(job => job.id)).not.toContain('expired');
  } finally { read.mockRestore(); update.mockRestore(); vi.unstubAllGlobals(); }
});

it('retains a dated syllabus notice omitted from a successful feed after 14 days', () => {
  const [base] = parseHtmlToJobs('<a href="/base">Example Recruitment 2099</a>', 'UPSC Latest', 'https://example.com');
  const notice = {...base, title: 'Exam Syllabus', status: 'syllabus' as const, lastDate: '2000-01-01', postedAt: new Date(Date.now() - 20 * 86_400_000).toISOString()};
  expect(mergeSyncedJobs([notice], [], 0, [], new Set([notice.sourcePortal]))).toMatchObject([{id: notice.id}]);
});

it('preserves dated and undated syllabus notices during sync', async () => {
  const store = await import('../services/store.js');
  const [base] = parseHtmlToJobs('<a href="https://example.com/stored">Stored Recruitment 2099</a>', 'FreeJobAlert RSS', 'https://example.com');
  const saved = {jobs: [
    {...base, id: 'dated-syllabus', title: 'Dated Exam Syllabus', sourceUrl: 'https://example.com/dated-syllabus', status: 'syllabus' as const, lastDate: '2000-01-01'},
    {...base, id: 'undated-syllabus', title: 'Undated Exam Syllabus', sourceUrl: 'https://example.com/undated-syllabus', status: 'syllabus' as const, lastDate: '', postedAt: '2000-01-01T00:00:00Z'},
  ], bookmarks: [], profile: {name: '', homeState: '', preferredCenters: [], targetCategories: []}, portalStatuses: []};
  const read = vi.spyOn(store, 'readStore').mockResolvedValue(saved);
  const update = vi.spyOn(store, 'updateStore').mockImplementation(async fn => { fn(saved); return saved; });
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    if (String(input).endsWith('/feed/')) return new Response('<rss><channel><item><title>Fresh Recruitment 2099</title><link>https://example.com/fresh</link></item></channel></rss>');
    throw new Error('offline');
  }));
  try {
    const result = await syncAllPortals();
    expect(result.jobs.map(job => job.id)).toEqual(expect.arrayContaining(['dated-syllabus', 'undated-syllabus']));
    expect(saved.jobs.map(job => job.id)).toEqual(expect.arrayContaining(['dated-syllabus', 'undated-syllabus']));
  } finally { read.mockRestore(); update.mockRestore(); vi.unstubAllGlobals(); }
});

it('retains missing jobs with unknown deadlines from successful and failed portals', async () => {
  const store = await import('../services/store.js');
  const [base] = parseHtmlToJobs('<a href="https://example.com/stale">Stale Recruitment 2099</a>', 'FreeJobAlert RSS', 'https://example.com');
  const saved = {jobs: [
    {...base, id: 'stale', postedAt: '2000-01-01T00:00:00Z'},
    ...(['result', 'admit_card', 'answer_key'] as const).map(status => ({...base, id: status, title: status, sourceUrl: `https://example.com/${status}`, status, lastDate: '', postedAt: '2000-01-01T00:00:00Z'})),
    {...base, id: 'bookmarked', title: 'Bookmarked Recruitment 2099', sourceUrl: 'https://example.com/bookmarked'},
    {...base, id: 'failed', title: 'Failed Portal Recruitment 2099', sourceUrl: 'https://example.com/failed', sourcePortal: 'UPSC Latest'},
  ], bookmarks: ['bookmarked'], profile: {name: '', homeState: '', preferredCenters: [], targetCategories: []}, portalStatuses: []};
  const read = vi.spyOn(store, 'readStore').mockResolvedValue(saved);
  const update = vi.spyOn(store, 'updateStore').mockImplementation(async fn => { fn(saved); return saved; });
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    if (String(input).endsWith('/feed/')) return new Response('<rss><channel><item><title>Fresh Recruitment 2099</title><link>https://example.com/fresh</link></item></channel></rss>');
    throw new Error('offline');
  }));
  try {
    const result = await syncAllPortals();
    expect(result.portals.find(portal => portal.name === 'FreeJobAlert RSS')?.status).toBe('ok');
    expect(result.portals.find(portal => portal.name === 'UPSC Latest')?.status).not.toBe('ok');
    expect(result.jobs.map(job => job.id)).toEqual(expect.arrayContaining(['failed', 'bookmarked', 'result', 'admit_card', 'answer_key']));
    expect(result.jobs.map(job => job.id)).not.toContain('stale');
  } finally { read.mockRestore(); update.mockRestore(); vi.unstubAllGlobals(); }
});

it('preserves a missing job enriched during a successful sync', async () => {
  const store = await import('../services/store.js');
  const [base] = parseHtmlToJobs('<a href="https://example.com/missing">Missing Recruitment 2099</a>', 'FreeJobAlert RSS', 'https://example.com');
  const saved = {jobs: [{...base, postedAt: new Date().toISOString()}], bookmarks: [], profile: {name: '', homeState: '', preferredCenters: [], targetCategories: []}, portalStatuses: []};
  const latest = {...saved, jobs: saved.jobs.map(job => ({...job}))};
  const read = vi.spyOn(store, 'readStore').mockResolvedValue(saved);
  let calls = 0;
  const update = vi.spyOn(store, 'updateStore').mockImplementation(async fn => {
    if (++calls === 2) Object.assign(latest.jobs[0], {enrichedAt: '2001-01-01T00:00:00Z', summary: 'Concurrent detail'});
    fn(latest); return latest;
  });
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    if (String(input).endsWith('/feed/')) return new Response('<rss><channel><item><title>Fresh Recruitment 2099</title><link>https://example.com/fresh-missing</link></item></channel></rss>');
    throw new Error('offline');
  }));
  try {
    const result = await syncAllPortals();
    expect(result.portals.find(portal => portal.name === 'FreeJobAlert RSS')?.status).toBe('ok');
    expect(result.jobs.find(job => job.id === base.id)).toMatchObject({enrichedAt: '2001-01-01T00:00:00Z', summary: 'Concurrent detail'});
  } finally { read.mockRestore(); update.mockRestore(); vi.unstubAllGlobals(); }
});

it('deduplicates retained jobs and preserves newer concurrent enrichment', () => {
  const [base] = parseHtmlToJobs('<a href="https://example.com/a">Example Recruitment 2099</a>', 'UPSC Latest', 'https://example.com');
  const old = {...base, id: 'stable', dateModified: 'same', enrichedAt: '2026-12-06T12:00:00Z', vacancies: 42};
  const fresh = {...base, dateModified: 'same', enrichedAt: '2026-12-06T11:00:00Z', vacancies: 10};
  const duplicate = {...base, id: 'duplicate', sourceUrl: 'https://example.com/b'};
  expect(mergeSyncedJobs([old, duplicate], [fresh])).toMatchObject([{id: 'stable', vacancies: 42, enrichedAt: old.enrichedAt}]);
  expect(mergeSyncedJobs([old], [{...fresh, dateModified: 'changed'}], Date.parse('2026-12-06T11:30:00Z'))[0]).toMatchObject({vacancies: 10, enrichedAt: fresh.enrichedAt});
  expect(mergeSyncedJobs([{...old, dateModified: undefined}], [{...fresh, dateModified: 'changed'}])[0]).toMatchObject({vacancies: 10, enrichedAt: fresh.enrichedAt});
});

it('keeps fresh stage-one fields when the hash changes during enrichment', () => {
  const [base] = parseHtmlToJobs('<a href="https://example.com/a">Example Recruitment 2099</a>', 'UPSC Latest', 'https://example.com');
  const old = {...base, stageOneHash: 'old', enrichedAt: '2026-12-06T12:00:00Z', lastDate: '2099-01-01', vacancies: 42};
  const fresh = {...base, lastDate: '2099-12-31', vacancies: 10};
  expect(mergeSyncedJobs([old], [fresh], Date.parse('2026-12-06T11:30:00Z'))[0]).toMatchObject({lastDate: fresh.lastDate, vacancies: 10});
});

it('deduplicates a concurrently updated job against a matching fresh job', () => {
  const [base] = parseHtmlToJobs('<a href="https://example.com/a">Example Recruitment 2099</a>', 'UPSC Latest', 'https://example.com');
  const changed = {...base, id: 'changed', summary: 'Concurrent update'};
  const fresh = {...base, id: 'fresh', sourceUrl: 'https://example.com/b'};
  expect(mergeSyncedJobs([changed], [fresh], 0, [], undefined, undefined, new Set(['changed'])))
    .toMatchObject([{id: 'changed', summary: 'Concurrent update'}]);
});

it('reconciles expired concurrent jobs before filtering unmatched expired jobs', () => {
  const [base] = parseHtmlToJobs('<a href="/base">Example Recruitment 2099</a>', 'UPSC Latest', 'https://example.com');
  const expired = {...base, id: 'expired', lastDate: '2000-01-01'};
  const unmatched = {...expired, id: 'unmatched', title: 'Unmatched Recruitment 2099', sourceUrl: 'https://example.com/unmatched'};
  const fresh = {...base, id: 'fresh', sourceUrl: 'https://example.com/fresh', lastDate: '2099-01-01'};
  expect(mergeSyncedJobs([expired, unmatched], [fresh], 0, [], undefined, undefined, new Set(['expired', 'unmatched'])))
    .toMatchObject([{id: 'expired', sourceUrl: expired.sourceUrl, lastDate: fresh.lastDate}]);
});

it('revives an expired unbookmarked stored job from a matching cross-URL deadline', () => {
  const [base] = parseHtmlToJobs('<a href="/base">Example Recruitment 2099</a>', 'UPSC Latest', 'https://example.com');
  const old = {...base, id: 'old', lastDate: '2000-01-01', postedAt: '2000-01-01T00:00:00Z'};
  const fresh = {...base, id: 'fresh', sourceUrl: 'https://example.com/fresh', lastDate: '2099-01-01'};
  expect(mergeSyncedJobs([old], [fresh], 0, [], new Set([old.sourcePortal])))
    .toMatchObject([{id: 'old', sourceUrl: old.sourceUrl, lastDate: fresh.lastDate}]);
});

it('retains the original portal with its URL across subsequent syncs', () => {
  const [base] = parseHtmlToJobs('<a href="/base">Example Recruitment 2099</a>', 'UPSC Latest', 'https://example.com');
  const old = {...base, id: 'old', postedAt: '2000-01-01T00:00:00Z'};
  const fresh = {...old, id: 'fresh', sourceUrl: 'https://example.com/fresh', sourcePortal: 'FreeJobAlert RSS'};
  const merged = mergeSyncedJobs([old], [fresh], 0, [], new Set([fresh.sourcePortal]));
  expect(merged).toMatchObject([{id: old.id, sourceUrl: old.sourceUrl, sourcePortal: old.sourcePortal}]);
  expect(mergeSyncedJobs(merged, [], 0, [], new Set([fresh.sourcePortal])))
    .toMatchObject([{id: old.id, sourceUrl: old.sourceUrl, sourcePortal: old.sourcePortal}]);
});

it('updates every bookmarked job sharing a fresh source URL', () => {
  const [base] = parseHtmlToJobs('<a href="/base">Example Recruitment 2099</a>', 'UPSC Latest', 'https://example.com');
  const first = {...base, id: 'first', vacancies: 1};
  const second = {...base, id: 'second', vacancies: 2};
  const fresh = {...base, id: 'fresh', vacancies: 30, lastDate: '2099-02-01'};
  const result = mergeSyncedJobs([first, second], [fresh], 0, ['first', 'second']);
  expect(result).toHaveLength(2);
  expect(result.map(job => [job.id, job.vacancies, job.lastDate]).sort()).toEqual([
    ['first', 30, '2099-02-01'], ['second', 30, '2099-02-01'],
  ]);
});

it('retains bookmarked IDs when matching jobs are deduplicated', () => {
  const [base] = parseHtmlToJobs('<a href="/base">Example Recruitment 2099</a>', 'UPSC Latest', 'https://example.com');
  const changed = {...base, id: 'changed'};
  const bookmarked = {...base, id: 'bookmarked', sourceUrl: 'https://example.com/bookmarked'};
  const alsoBookmarked = {...base, id: 'also-bookmarked', sourceUrl: 'https://example.com/also-bookmarked'};
  const fresh = {...base, id: 'fresh', sourceUrl: 'https://example.com/fresh'};
  const result = mergeSyncedJobs([changed, bookmarked, alsoBookmarked], [fresh], 0, ['bookmarked', 'also-bookmarked'], undefined, undefined, new Set(['changed']));
  expect(result.map(job => job.id)).toEqual(['bookmarked', 'also-bookmarked']);
});

it('updates a bookmarked job from a matching job at another URL', () => {
  const [base] = parseHtmlToJobs('<a href="/base">Example Recruitment 2099</a>', 'UPSC Latest', 'https://example.com');
  const bookmarked = {...base, id: 'bookmarked', lastDate: '2099-01-01', vacancies: 5, salary: 'Level 7'};
  const fresh = {...base, id: 'fresh', title: base.title.toUpperCase(), sourceUrl: 'https://example.com/fresh', lastDate: '2099-02-01', vacancies: 10, dateModified: 'updated'};
  expect(mergeSyncedJobs([bookmarked], [fresh], 0, ['bookmarked'])).toMatchObject([
    {id: 'bookmarked', lastDate: '2099-02-01', vacancies: 10, dateModified: 'updated', salary: 'Level 7'},
  ]);
});

it('retains bookmarked duplicate URLs across consecutive syncs and shared stored URLs', () => {
  const [base] = parseHtmlToJobs('<a href="/base">Example Recruitment 2099</a>', 'Generic', 'https://example.com');
  const first = {...base, id: 'one', sourceUrl: 'https://example.com/one'};
  const second = {...base, id: 'two', sourceUrl: 'https://example.com/two'};
  const fresh = {...base, id: 'fresh', sourceUrl: 'https://example.com/fresh'};
  const bookmarks = ['one', 'two'];
  const once = mergeSyncedJobs([first, second], [fresh], 0, bookmarks);
  const twice = mergeSyncedJobs(once, [fresh], 0, bookmarks);
  expect(twice.map(job => [job.id, job.sourceUrl]).sort()).toEqual([['one', first.sourceUrl], ['two', second.sourceUrl]]);
  const shared = mergeSyncedJobs([first, {...second, sourceUrl: first.sourceUrl}], [first], 0, bookmarks);
  expect(shared.map(job => job.id).sort()).toEqual(bookmarks);
});

it('invalidates enrichment when stage-one facts change with the same dateModified', () => {
  const [base] = parseHtmlToJobs('<a href="/base">Example Recruitment 2099</a>', 'Generic', 'https://example.com');
  const source = {...base, dateModified: '2026-12-01', vacancies: 5};
  const old = {...mergeSyncedJobs([], [source])[0], enrichedAt: new Date().toISOString(), summary: 'Detailed'};
  const merged = mergeSyncedJobs([old], [{...source, vacancies: 10}])[0];
  expect(merged.vacancies).toBe(10);
  expect(merged.enrichedAt).toBeUndefined();
});

it('applies stage-one freshness rules to cross-URL bookmarks', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-06T12:00:00Z'));
  try {
    const [base] = parseHtmlToJobs('<a href="/base">Example Recruitment 2099</a>', 'Generic', 'https://example.com');
    const old = {...mergeSyncedJobs([], [{...base, lastDate: '2099-01-01', vacancies: 42}])[0], id: 'saved', enrichedAt: '2026-12-06T11:00:00Z', summary: 'Detailed'};
    const fresh = {...base, id: 'fresh', sourceUrl: 'https://example.com/fresh', summary: 'Stage one', lastDate: '2099-02-01', vacancies: 3};
    for (const [saved, update] of [[old, {...fresh, dateModified: 'new'}], [{...old, enrichedAt: '2026-12-05T11:00:00Z'}, {...fresh, lastDate: old.lastDate, vacancies: old.vacancies}], [old, fresh]] as const) {
      const merged = mergeSyncedJobs([saved], [update], 0, ['saved'])[0];
      expect(merged).toMatchObject({id: 'saved', sourceUrl: old.sourceUrl, lastDate: update.lastDate, vacancies: update.vacancies});
      expect(merged.enrichedAt).toBeUndefined();
    }
    const same = {...fresh, lastDate: old.lastDate, vacancies: old.vacancies};
    expect(mergeSyncedJobs([old], [same], 0, ['saved'])[0]).toMatchObject({summary: 'Detailed', enrichedAt: old.enrichedAt});
  } finally { vi.useRealTimers(); }
});

it('merges cross-URL stage-one facts into concurrently changed jobs', () => {
  const [base] = parseHtmlToJobs('<a href="/a">Example Recruitment 2099</a>', 'Generic', 'https://example.com');
  const old = {...base, id: 'saved', summary: 'Concurrent detail', lastDate: '2099-01-01', vacancies: 5};
  const fresh = {...base, id: 'fresh', sourceUrl: 'https://example.com/b', lastDate: '2099-02-01', vacancies: 10};
  expect(mergeSyncedJobs([old], [fresh], 0, [], undefined, undefined, new Set(['saved']))[0])
    .toMatchObject({id: 'saved', sourceUrl: old.sourceUrl, summary: old.summary, lastDate: fresh.lastDate, vacancies: 10});
});

it('prefers a bookmarked job’s same-URL update over cross-URL duplicates', () => {
  const [base] = parseHtmlToJobs('<a href="/a">Example Recruitment 2099</a>', 'Generic', 'https://example.com');
  const old = {...base, id: 'saved'};
  const own = {...base, lastDate: '2099-03-01', vacancies: 30, dateModified: '2026-12-06'};
  const duplicate = {...base, id: 'duplicate', sourceUrl: 'https://example.com/b', lastDate: '2099-02-01', vacancies: 10, dateModified: '2026-12-01'};
  expect(mergeSyncedJobs([old], [own, duplicate], 0, ['saved'])[0])
    .toMatchObject({id: 'saved', sourceUrl: old.sourceUrl, lastDate: own.lastDate, vacancies: 30});
});

it('selects the highest-priority cross-URL update independent of input order', () => {
  const [base] = parseHtmlToJobs('<a href="/a">Example Recruitment 2099</a>', 'Generic', 'https://example.com');
  const old = {...base, id: 'saved'};
  const older = {...base, id: 'older', sourceUrl: 'https://example.com/b', dateModified: '2026-12-01', vacancies: 10};
  const newer = {...base, id: 'newer', sourceUrl: 'https://example.com/c', dateModified: '2026-12-06', vacancies: 30};
  for (const updates of [[older, newer], [newer, older]]) {
    expect(mergeSyncedJobs([old], updates, 0, ['saved'])[0]).toMatchObject({id: 'saved', vacancies: 30});
  }
});

it('prefers newer cross-URL source updates over older enriched candidates in either order', () => {
  const [base] = parseHtmlToJobs('<a href="/a">Example Recruitment 2099</a>', 'Generic', 'https://example.com');
  const saved = {...base, id: 'saved'};
  const older = {...base, id: 'older', sourceUrl: 'https://example.com/b', dateModified: '2026-12-01', enrichedAt: '2026-12-06T12:00:00Z', lastDate: '2099-01-01', vacancies: 10};
  const newer = {...base, id: 'newer', sourceUrl: 'https://example.com/c', dateModified: '2026-12-06', lastDate: '2099-02-01', vacancies: 30};
  for (const updates of [[older, newer], [newer, older]]) {
    expect(mergeSyncedJobs([saved], updates, 0, ['saved'])[0])
      .toMatchObject({id: 'saved', sourceUrl: saved.sourceUrl, dateModified: newer.dateModified, lastDate: newer.lastDate, vacancies: newer.vacancies});
  }
});

it('preserves only concurrently changed fields during portal sync', async () => {
  const store = await import('../services/store.js');
  const [base] = parseHtmlToJobs('<a href="https://example.com/concurrent-fields">Concurrent Fields Recruitment 2099</a>', 'UPSC Latest', 'https://example.com');
  const saved = {jobs: [{...base, enrichedAt: '2026-12-01T00:00:00Z', lastDate: '2099-01-01', vacancies: 5, applyUrl: 'https://official.gov.in/apply', importantDates: [{label: 'Last Date', date: '2099-01-01'}]}], bookmarks: [], profile: {name: '', homeState: '', preferredCenters: [], targetCategories: []}, portalStatuses: []};
  const latest = {...saved, jobs: saved.jobs.map(job => ({...job}))};
  const fresh = {...base, lastDate: '2099-02-01', vacancies: 20};
  const read = vi.spyOn(store, 'readStore').mockResolvedValue({...saved, portalCache: {upsc: [fresh]}});
  let calls = 0;
  const update = vi.spyOn(store, 'updateStore').mockImplementation(async fn => {
    if (++calls === 2) Object.assign(latest.jobs[0], {title: 'Concurrent title', summary: 'Concurrent detail'});
    fn(latest); return latest;
  });
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
  try {
    const result = await syncAllPortals();
    expect(result.jobs.find(job => job.id === base.id)).toMatchObject({title: 'Concurrent title', summary: 'Concurrent detail', lastDate: fresh.lastDate, vacancies: 20, applyUrl: 'https://official.gov.in/apply', importantDates: [{label: 'Last Date', date: '2099-01-01'}]});
  } finally { read.mockRestore(); update.mockRestore(); vi.unstubAllGlobals(); }
});

it('preserves saved enrichment when only the title changes concurrently', () => {
  const [base] = parseHtmlToJobs('<a href="/saved">Saved Recruitment 2099</a>', 'Generic', 'https://example.com');
  const old = {...base, title: 'Edited title', lastDate: '2099-12-31', vacancies: 42, dateModified: 'same', enrichedAt: '2026-12-01T00:00:00Z', summary: 'Saved summary', applyUrl: 'https://official.gov.in/apply', importantDates: [{label: 'Last Date', date: '2099-01-01'}]};
  const fresh = {...base, dateModified: 'same', lastDate: '2099-11-30', vacancies: 10, summary: 'Stage one'};
  expect(mergeSyncedJobs([old], [fresh], 0, [], undefined, undefined, new Set([old.id]), new Map([[old.id, new Set(['title'])]]))[0])
    .toMatchObject({title: old.title, lastDate: old.lastDate, vacancies: old.vacancies, summary: old.summary, applyUrl: old.applyUrl, importantDates: old.importantDates, enrichedAt: old.enrichedAt});
});

it('updates stage-one facts when the source revision changes', () => {
  const [base] = parseHtmlToJobs('<a href="/revision">Revision Recruitment 2099</a>', 'Generic', 'https://example.com');
  const old = {...base, dateModified: 'old', enrichedAt: '2026-12-01T00:00:00Z', lastDate: '2099-01-01', vacancies: 5};
  const fresh = {...base, dateModified: 'changed', lastDate: '2099-02-01', vacancies: 20};
  expect(mergeSyncedJobs([old], [fresh])[0]).toMatchObject({dateModified: 'changed', lastDate: fresh.lastDate, vacancies: 20});
});

it.each([
  [{title: 'Edited title'}, '2099-03-01', 48],
  [{lastDate: '2099-04-01'}, '2099-04-01', 48],
  [{vacancies: 75}, '2099-03-01', 75],
])('keeps Stage-2 facts unless concurrently edited: %o', async (edit, expectedDate, expectedVacancies) => {
  const store = await import('../services/store.js');
  const [base] = parseHtmlToJobs('<a href="/articles/concurrent-stage-two">Stage Two Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  const stageOne = {...base, lastDate: '2099-02-01', vacancies: 20};
  const saved = {jobs: [stageOne], bookmarks: [], profile: {name: '', homeState: '', preferredCenters: [], targetCategories: []}, portalStatuses: []};
  const latest = {...saved, jobs: saved.jobs.map(job => ({...job}))};
  const read = vi.spyOn(store, 'readStore').mockResolvedValue({...saved, portalCache: {upsc: [stageOne]}});
  let calls = 0;
  const update = vi.spyOn(store, 'updateStore').mockImplementation(async fn => {
    if (++calls === 2) Object.assign(latest.jobs[0], edit);
    fn(latest); return latest;
  });
  const page = `<script type="application/ld+json">{"@type":"JobPosting","title":"Stage Two Recruitment 2099","description":"Apply today"}</script><p>Qualification: 12th, Diploma</p><a href="https://official.gov.in/apply">Apply Online</a><table><tr><th>Important Dates</th></tr><tr><td>Last Date</td><td>01-03-2099</td></tr></table><table><tr><th>Vacancy Details</th></tr><tr><td>Total</td><td>48</td></tr></table>`;
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    if (String(input) === base.sourceUrl) return new Response(page);
    throw new Error('offline');
  }));
  try {
    const result = await syncAllPortals();
    expect(result.jobs.find(job => job.id === base.id)).toMatchObject({...edit, lastDate: expectedDate, vacancies: expectedVacancies, enrichedAt: expect.any(String)});
  } finally { read.mockRestore(); update.mockRestore(); vi.unstubAllGlobals(); }
});

it('retains partial-feed jobs with unknown or open deadlines and prunes expired jobs', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-06T12:00:00Z'));
  try {
    const [base] = parseHtmlToJobs('<a href="/base">Base Recruitment 2099</a>', 'FreeJobAlert RSS', 'https://example.com');
    const make = (id: string, postedAt: string, lastDate = '', sourcePortal = base.sourcePortal) => ({...base, id, title: `${id} Recruitment`, sourceUrl: `https://example.com/${id}`, postedAt, lastDate, sourcePortal});
    const old = '2026-11-22T11:59:59Z';
    const jobs = [make('recent', '2026-12-01T00:00:00Z'), make('boundary', '2026-11-22T12:00:00Z'), make('old', old), make('today', old, '2026-12-06'), make('future', old, '2026-12-07'), make('past', old, '2026-12-05'), make('failed', old, '2020-01-01', 'UPSC Latest'), make('bookmarked', old)];
    expect(mergeSyncedJobs(jobs, [], 0, ['bookmarked'], new Set(['FreeJobAlert RSS'])).map(job => job.id)).toEqual(['bookmarked', 'recent', 'boundary', 'old', 'today', 'future']);
  } finally { vi.useRealTimers(); }
});

it('drops expired cached and concurrently changed jobs while preserving bookmarks', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-06T12:00:00Z'));
  try {
    const [base] = parseHtmlToJobs('<a href="/base">Base Recruitment 2099</a>', 'FreeJobAlert RSS', 'https://example.com');
    const make = (id: string, lastDate: string) => ({...base, id, title: `${id} Recruitment`, sourceUrl: `https://example.com/${id}`, lastDate});
    const expired = make('expired', '2026-10-01');
    const bookmarked = make('bookmarked', '2026-10-01');
    const changed = make('changed', '2026-10-01');
    const recent = make('recent', '2026-11-20');
    const result = mergeSyncedJobs([bookmarked, changed, recent], [expired], 0, ['bookmarked'], new Set(), undefined, new Set(['changed', 'recent']));
    expect(result.map(job => job.id)).toEqual(['bookmarked', 'recent']);
  } finally { vi.useRealTimers(); }
});

it('retains missing notices with unknown deadlines beyond 45 days', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-06T12:00:00Z'));
  try {
    const [base] = parseHtmlToJobs('<a href="/base">Base Recruitment 2099</a>', 'FreeJobAlert RSS', 'https://example.com');
    const jobs = (['result', 'admit_card', 'unverified'] as const).map(status => ({...base, id: status, title: `${status} notice`, sourceUrl: `https://example.com/${status}`, status, postedAt: '2026-11-16T12:00:00Z', lastDate: ''}));
    expect(jobs.map(job => job.status)).toEqual(['result', 'admit_card', 'unverified']);
    expect(mergeSyncedJobs(jobs, [], 0, [], new Set(['FreeJobAlert RSS'])).map(job => job.status)).toEqual(['result', 'admit_card', 'unverified']);
    const old = jobs.map(job => ({...job, postedAt: '2026-10-22T11:59:59Z'}));
    expect(mergeSyncedJobs(old, [], 0, [], new Set(['FreeJobAlert RSS'])).map(job => job.id)).toEqual(['result', 'admit_card', 'unverified']);
  } finally { vi.useRealTimers(); }
});

it('coalesces concurrent syncs and preserves jobs added during the sync', async () => {
  const store = await import('../services/store.js');
  const [base] = parseHtmlToJobs('<a href="https://example.com/added">Added Recruitment 2099</a>', 'FreeJobAlert RSS', 'https://example.com');
  const saved = {jobs: [] as typeof base[], bookmarks: [], profile: {name: '', homeState: '', preferredCenters: [], targetCategories: []}, portalStatuses: []};
  const latest = {...saved, jobs: [] as typeof base[]};
  const read = vi.spyOn(store, 'readStore').mockResolvedValue(saved);
  const update = vi.spyOn(store, 'updateStore').mockImplementation(async fn => { fn(latest); return latest; });
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    if (String(input).endsWith('/feed/')) {
      await blocked;
      return new Response('<rss><channel><item><title>Fresh Recruitment 2099</title><link>https://example.com/fresh-coalesce</link></item></channel></rss>');
    }
    throw new Error('offline');
  });
  vi.stubGlobal('fetch', fetchMock);
  try {
    const first = syncAllPortals();
    const second = syncAllPortals();
    expect(second).toBe(first);
    latest.jobs.push({...base, postedAt: new Date().toISOString()});
    release();
    const [a, b] = await Promise.all([first, second]);
    expect(a).toBe(b);
    expect(a.jobs.map(job => job.id)).toContain(base.id);
    expect(read).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(11);
    const initial = getInitialPortalStatuses();
    expect(initial.map(portal => portal.id)).toEqual(expect.arrayContaining(['sarkari-result', 'rojgar-result']));
    expect(a.portals.map(portal => portal.id)).toEqual(initial.filter(portal => !['sarkari-result', 'rojgar-result'].includes(portal.id)).map(portal => portal.id));
    expect(fetchMock.mock.calls.map(([input]) => String(input))).not.toEqual(expect.arrayContaining([
      expect.stringMatching(/(?:sarkariresult|rojgarresult)\.com/i),
    ]));
  } finally { release(); read.mockRestore(); update.mockRestore(); vi.unstubAllGlobals(); }
});

it('preserves fresh populated fields when newer enrichment is empty', () => {
  const [base] = parseHtmlToJobs('<a href="https://example.com/merge">Example Recruitment 2099</a>', 'UPSC Latest', 'https://example.com');
  const old = {...base, dateModified: 'same', enrichedAt: '2026-12-06T12:00:00Z', lastDate: '', vacancies: 0, qualification: [], summary: 'Enriched'};
  const fresh = {...base, dateModified: 'same', enrichedAt: '2026-12-06T11:00:00Z', lastDate: '2099-12-31', vacancies: 12, qualification: ['Graduate' as const]};
  expect(mergeSyncedJobs([old], [fresh])[0]).toMatchObject({lastDate: fresh.lastDate, vacancies: 12, qualification: ['Graduate'], summary: 'Enriched'});
});

it('prefers fresh enrichment when its timestamp is newer', () => {
  const [base] = parseHtmlToJobs('<a href="/newer">Example Recruitment 2099</a>', 'Generic', 'https://example.com');
  const old = {...base, id: 'stable', dateModified: 'same', enrichedAt: '2026-12-06T11:00:00Z', organization: 'Old', vacancies: 10, summary: 'Old'};
  const fresh = {...base, dateModified: 'same', enrichedAt: '2026-12-06T12:00:00Z', organization: 'Fresh', vacancies: 42, summary: 'Fresh'};
  expect(mergeSyncedJobs([old], [fresh], Date.parse('2026-12-06T10:00:00Z'))[0]).toMatchObject({id: 'stable', organization: 'Fresh', vacancies: 42, summary: 'Fresh', enrichedAt: fresh.enrichedAt});
});

it('preserves enrichment when only scrape-time postedAt changes', () => {
  const [base] = parseHtmlToJobs('<a href="/posted">Example Recruitment 2099</a>', 'Generic', 'https://example.com');
  const old = {...base, enrichedAt: new Date().toISOString(), postedAt: '2026-12-01T00:00:00Z', summary: 'Enriched'};
  const fresh = {...base, postedAt: '2026-12-02T00:00:00Z'};
  expect(mergeSyncedJobs([old], [fresh])[0]).toMatchObject({postedAt: old.postedAt, summary: 'Enriched', enrichedAt: old.enrichedAt});
});

it('preserves enriched fields across stage-one sync until modification changes', () => {
  const [base] = parseHtmlToJobs('<a href="https://example.com/preserve">Example Recruitment 2099</a>', 'UPSC Latest', 'https://example.com');
  const old = {...base, dateModified: 'same', enrichedAt: '2026-12-01', lastDate: '2099-12-31', vacancies: 42, qualification: ['Graduate' as const], summary: 'Enriched', postedAt: '2026-01-01T00:00:00Z'};
  const fresh = {...base, lastDate: '2099-11-30', vacancies: 10, qualification: ['10th' as const], summary: 'Stage one', postedAt: '2026-02-01T00:00:00Z'};
  for (const dateModified of ['same']) {
    expect(mergeSyncedJobs([old], [{...fresh, dateModified}])[0]).toMatchObject({lastDate: old.lastDate, vacancies: 42, qualification: old.qualification, summary: old.summary, postedAt: old.postedAt, enrichedAt: old.enrichedAt});
  }
  expect(mergeSyncedJobs([old], [{...fresh, dateModified: 'changed'}])[0]).toMatchObject({lastDate: fresh.lastDate, vacancies: 10, qualification: fresh.qualification, summary: fresh.summary, postedAt: fresh.postedAt});
  expect(mergeSyncedJobs([old], [{...fresh, dateModified: 'changed'}])[0].enrichedAt).toBeUndefined();
});

it('preserves enrichment for unchanged feed facts and refreshes changed facts', async () => {
  const [feed] = parseHtmlToJobs('<a href="/articles/signature">Example Recruitment 2099 10 Posts</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  Object.assign(feed, {lastDate: '2099-12-31', qualification: ['Graduate'], applyUrl: 'https://official.gov.in/apply'});
  const [stageOne] = mergeSyncedJobs([], [feed]);
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<script type="application/ld+json">{"@type":"JobPosting","title":"Example Recruitment 2099 10 Posts","description":"Recruitment details"}</script><table><tr><th>Vacancy Details</th></tr><tr><td>Total</td><td>42</td></tr></table>')));
  try {
    const enriched = await enrichJobDetail(stageOne);
    expect(enriched).toMatchObject({vacancies: 42, stageOneHash: stageOne.stageOneHash});
    expect(enriched.enrichedAt).toBeTruthy();
    const [unchanged] = mergeSyncedJobs([enriched], [feed]);
    expect(unchanged).toMatchObject({vacancies: 42, enrichedAt: enriched.enrichedAt});
    expect(mergeSyncedJobs([unchanged], [{...feed, vacancies: 11}])[0]).toMatchObject({vacancies: 11, enrichedAt: undefined});
    expect(mergeSyncedJobs([{...enriched, stageOneHash: undefined}], [feed])[0]).toMatchObject({vacancies: 42, enrichedAt: enriched.enrichedAt});
  } finally { vi.unstubAllGlobals(); }
});

it('corrects stale national classifications from explicit state feed facts', () => {
  const [base] = parseHtmlToJobs('<a href="/state">Bihar Teacher Recruitment 2099</a>', 'Generic', 'https://example.com');
  const old = {...base, level: 'national' as const, state: 'All India'};
  expect(mergeSyncedJobs([old], [base])[0]).toMatchObject({level: 'state', state: 'Bihar', examCenters: base.examCenters});
  expect(mergeSyncedJobs([old], [{...base, organization: 'SSC'}])[0]).toMatchObject({level: 'national', state: 'All India'});
  expect(mergeSyncedJobs([old], [{...base, state: 'All India'}])[0]).toMatchObject({level: 'national', state: 'All India'});
});

it('refreshes changed feed deadlines and vacancies without dateModified', () => {
  const [base] = parseHtmlToJobs('<a href="/merge">Example Recruitment 2099</a>', 'Generic', 'https://example.com');
  const old = {...mergeSyncedJobs([], [{...base, lastDate: '2099-12-31', vacancies: 42}])[0], enrichedAt: new Date().toISOString(), summary: 'Enriched'};
  for (const changes of [{lastDate: '2099-11-30'}, {vacancies: 10}, {lastDate: '2099-11-30', vacancies: 10}]) {
    const fresh = {...base, lastDate: old.lastDate, vacancies: old.vacancies, ...changes};
    expect(mergeSyncedJobs([old], [fresh])[0]).toMatchObject({...changes, summary: 'Enriched', enrichedAt: undefined});
  }
  for (const changes of [{lastDate: old.lastDate, vacancies: old.vacancies}]) {
    expect(mergeSyncedJobs([old], [{...base, ...changes}])[0]).toMatchObject({lastDate: old.lastDate, vacancies: old.vacancies, summary: 'Enriched', enrichedAt: old.enrichedAt});
  }
  expect(mergeSyncedJobs([{...old, stageOneHash: undefined, lastDate: '', vacancies: 0}], [{...base, lastDate: '2099-11-30', vacancies: 10}])[0]).toMatchObject({lastDate: '2099-11-30', vacancies: 10, enrichedAt: undefined});
});

it('refreshes changed or stale stage-one fields without dateModified', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-06T12:00:00Z'));
  try {
    const [base] = parseHtmlToJobs('<a href="/refresh">Example Recruitment 2099</a>', 'Generic', 'https://example.com');
    const old = {...mergeSyncedJobs([], [{...base, qualification: ['Graduate' as const], advtNo: 'OLD'}])[0], enrichedAt: '2026-12-06T11:00:00Z'};
    for (const changes of [{qualification: ['10th' as const]}, {advtNo: 'NEW'}]) {
      expect(mergeSyncedJobs([old], [{...old, enrichedAt: undefined, ...changes}])[0]).toMatchObject({...changes, enrichedAt: undefined});
    }
    const fresh = {...old, enrichedAt: undefined};
    expect(mergeSyncedJobs([{...old, enrichedAt: '2026-12-05T11:59:59Z'}], [fresh])[0].enrichedAt).toBeUndefined();
    expect(mergeSyncedJobs([{...old, enrichedAt: '2026-12-05T12:00:00Z'}], [fresh])[0].enrichedAt).toBe('2026-12-05T12:00:00Z');
    expect(mergeSyncedJobs([old], [{...fresh, advtNo: 'NEW'}], Date.parse('2026-12-06T10:00:00Z'))[0]).toMatchObject({advtNo: 'NEW', enrichedAt: undefined});
  } finally { vi.useRealTimers(); }
});

it('recomputes status after restoring an enriched deadline', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-06T12:00:00Z'));
  try {
    const [base] = parseHtmlToJobs('<a href="https://example.com/status">Example Recruitment 2099</a>', 'UPSC Latest', 'https://example.com');
    const fresh = {...base, lastDate: '', status: 'unverified' as const};
    for (const [lastDate, status] of [['2026-12-10', 'closing_soon'], ['2026-12-25', 'active']] as const) {
      expect(mergeSyncedJobs([{...base, enrichedAt: '2026-12-01', lastDate}], [fresh])[0]).toMatchObject({lastDate, status});
    }
  } finally { vi.useRealTimers(); }
});

it('replaces stage-one placeholder summaries with bridge summaries', async () => {
  const bridge = await import('../services/llmBridge.js');
  const spy = vi.spyOn(bridge, 'extractWithFreeLlmBridge').mockResolvedValue({isNewJob: true, title: '', organization: '', level: 'national', state: '', category: 'SSC', summary: 'Detailed recruitment summary', lastDate: '', qualification: [], minAge: 0, maxAge: 0, vacancies: 0, importantDates: [], vacancyBreakdown: [], fees: [], selectionProcess: []});
  const [job] = parseHtmlToJobs('<a href="/articles/summary">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<article>Recruitment details</article>')));
  try {
    expect(job.summary).toBeTruthy();
    expect((await enrichJobDetail(job)).summary).toBe('Detailed recruitment summary');
  } finally { spy.mockRestore(); vi.unstubAllGlobals(); }
});

it('keeps structured summaries when bridge fills missing fields', async () => {
  const bridge = await import('../services/llmBridge.js');
  const spy = vi.spyOn(bridge, 'extractWithFreeLlmBridge').mockResolvedValue({isNewJob: true, title: '', organization: '', level: 'national', state: '', category: 'SSC', summary: 'LLM summary', lastDate: '2099-12-31', qualification: [], minAge: 0, maxAge: 0, vacancies: 0, importantDates: [], vacancyBreakdown: [], fees: [], selectionProcess: []});
  const [job] = parseHtmlToJobs('<a href="/articles/summary">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<script type="application/ld+json">{"@type":"JobPosting","title":"SSC Recruitment 2099","description":"Source summary"}</script>')));
  try {
    expect(await enrichJobDetail(job)).toMatchObject({summary: 'Source summary', lastDate: '2099-12-31'});
    expect(spy).toHaveBeenCalled();
  } finally { spy.mockRestore(); vi.unstubAllGlobals(); }
});

it('uses the Indian calendar date when computing deadline status', () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date('2026-12-06T19:00:00Z'));
    const [job] = parseHtmlToJobs('<a href="/job">Recruitment 2099 Last Date: 06/12/2026</a>', 'UPSC Latest', 'https://example.com');
    expect(job.status).toBe('unverified');
  } finally { vi.useRealTimers(); }
});

it.each(['Post-Graduate', 'Post Graduate', 'Postgraduate'])('recognizes %s without Graduate in both stages', async qualification => {
  const row = `<table><tr><td>Org</td><td><a href="/articles/test">Test Recruitment 2099</a></td><td>${qualification}</td><td>2099-12-31</td><td>Get Details</td></tr></table>`;
  expect(parseLatestTableRows(row)[0].qualification).toEqual(['Post-Graduate']);
  const [job] = parseHtmlToJobs('<a href="/articles/test">Test Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(`<p>${qualification}</p>`)));
  try { expect((await enrichJobDetail(job)).qualification).toEqual(['Post-Graduate']); }
  finally { vi.unstubAllGlobals(); }
});

it('retains sparse stage-one details unless the modification date changes', async () => {
  const store = await import('../services/store.js');
  const url = 'https://example.com/sparse-merge';
  const [base] = parseHtmlToJobs(`<a href="${url}">Sparse Recruitment 2099</a>`, 'UPSC Latest', 'https://example.com');
  const fresh = {...base, summary: '', dateModified: 'same'};
  const old = {...base, id: 'old-id', dateModified: 'same', enrichedAt: 'previous', qualification: ['Graduate' as const], vacancies: 42, summary: 'Enriched summary', lastDate: '2099-12-31'};
  const saved = {jobs: [old], bookmarks: [], profile: {name: '', homeState: '', preferredCenters: [], targetCategories: []}, portalStatuses: [], portalCache: {upsc: [fresh]}};
  const read = vi.spyOn(store, 'readStore').mockResolvedValue(saved);
  const update = vi.spyOn(store, 'updateStore').mockImplementation(async fn => { fn(saved); return saved; });
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
  try {
    const first = await syncAllPortals();
    expect(first.jobs.find(job => job.sourceUrl === url)).toMatchObject({id: 'old-id', qualification: ['Graduate'], vacancies: 42, summary: 'Enriched summary', lastDate: '2099-12-31', enrichedAt: 'previous'});
    saved.portalCache.upsc = [{...fresh, dateModified: 'changed'}];
    const second = await syncAllPortals();
    expect(second.jobs.find(job => job.sourceUrl === url)).toMatchObject({id: 'old-id', dateModified: 'changed', qualification: [], vacancies: 0, summary: '', lastDate: ''});
    expect(second.jobs.find(job => job.sourceUrl === url)?.enrichedAt).toBeUndefined();
  } finally { read.mockRestore(); update.mockRestore(); vi.unstubAllGlobals(); }
});

 it('preserves enrichment written during sync', async () => {
  const store = await import('../services/store.js');
  const [base] = parseHtmlToJobs('<a href="https://example.com/concurrent">Concurrent Recruitment 2099</a>', 'UPSC Latest', 'https://example.com');
  const saved = {jobs: [{...base, dateModified: 'old'}], bookmarks: [], profile: {name: '', homeState: '', preferredCenters: [], targetCategories: []}, portalStatuses: []};
  const latest = {...saved, jobs: [...saved.jobs]};
  const read = vi.spyOn(store, 'readStore').mockResolvedValue(saved);
  let calls = 0;
  const update = vi.spyOn(store, 'updateStore').mockImplementation(async fn => {
    if (++calls === 2) latest.jobs = [{...base, dateModified: 'old', enrichedAt: new Date().toISOString(), summary: 'Concurrent detail'}];
    fn(latest); return latest;
  });
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    if (String(input).endsWith('/feed/')) return new Response(`<rss><channel><item><title>Concurrent Recruitment 2099</title><link>${base.sourceUrl}</link><updated>changed</updated></item></channel></rss>`);
    throw new Error('offline');
  }));
  try {
    await syncAllPortals();
    expect(latest.jobs.find(job => job.sourceUrl === base.sourceUrl)).toMatchObject({dateModified: 'changed', enrichedAt: expect.any(String), summary: 'Concurrent detail'});
  } finally { read.mockRestore(); update.mockRestore(); vi.unstubAllGlobals(); }
});


it('leaves enrichment retryable when the bridge cannot extract incomplete details', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/retry">SSC Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<p>Incomplete article</p>')));
  try { expect((await enrichJobDetail(job)).enrichedAt).toBeUndefined(); }
  finally { vi.unstubAllGlobals(); }
});

it('preserves concurrent enrichment for the same modified version', () => {
  const [base] = parseHtmlToJobs('<a href="https://example.com/version">Example Recruitment 2099</a>', 'UPSC Latest', 'https://example.com');
  const old = {...base, dateModified:'2026-12-06', enrichedAt:'2026-12-06T12:00:00Z', vacancies:42};
  const fresh = {...base, dateModified:'2026-12-06', vacancies:10};
  expect(mergeSyncedJobs([old], [fresh], Date.parse('2026-12-06T11:00:00Z'))[0]).toMatchObject({vacancies:42, enrichedAt:old.enrichedAt});
});

it('advances past unsupported and temporarily incomplete enrichment candidates', async () => {
  const store = await import('../services/store.js');
  const makeJob = (id: number, url: string) => ({...parseHtmlToJobs(`<a href="${url}">Unique ${id} Recruitment 2099</a>`, 'UPSC Latest', 'https://example.com')[0], postedAt: new Date(2000000000000 - id * 1000).toISOString()});
  const unsupported = Array.from({length: 16}, (_, i) => makeJob(i, `https://example.com/job-${i}`));
  const supported = Array.from({length: 16}, (_, i) => makeJob(i + 16, `https://www.freejobalert.com/articles/cooldown-${i}`));
  const saved = {jobs: [...unsupported, ...supported], bookmarks: [], profile: {name: '', homeState: '', preferredCenters: [], targetCategories: []}, portalStatuses: []};
  const read = vi.spyOn(store, 'readStore').mockResolvedValue(saved);
  const update = vi.spyOn(store, 'updateStore').mockImplementation(async fn => { fn(saved); return saved; });
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    if (String(input).includes('/articles/cooldown-')) return new Response('<article><p>Incomplete article</p></article>');
    throw new Error('offline');
  });
  vi.stubGlobal('fetch', fetchMock);
  try {
    await syncAllPortals();
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/articles/cooldown-'))).toHaveLength(15);
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 6 * 60 * 1000);
    await syncAllPortals();
    const articleCalls = fetchMock.mock.calls.filter(([url]) => String(url).includes('/articles/cooldown-'));
    expect(articleCalls).toHaveLength(30);
    expect(String(articleCalls[15][0])).toContain('cooldown-15');
  } finally { vi.useRealTimers(); read.mockRestore(); update.mockRestore(); vi.unstubAllGlobals(); }
});

it('includes relevant article prose in the bounded LLM input', async () => {
  const bridge = await import('../services/llmBridge.js');
  const spy = vi.spyOn(bridge, 'extractWithFreeLlmBridge').mockResolvedValue(null);
  const [job] = parseHtmlToJobs('<a href="/articles/prose">Prose Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<article><h2>Eligibility</h2><p>Applicants must hold a recognized degree.</p><p>The last date to apply is 7 December 2099.</p></article>')));
  try {
    await enrichJobDetail(job);
    expect(spy.mock.calls[0][0]).toContain('Applicants must hold a recognized degree.');
    expect(spy.mock.calls[0][0]).toContain('The last date to apply is 7 December 2099.');
    expect(spy.mock.calls[0][0].length).toBeLessThanOrEqual(3200);
  } finally { spy.mockRestore(); vi.unstubAllGlobals(); }
});

it('retains enriched organization and publication date for unchanged listings', () => {
  const [base] = parseHtmlToJobs('<a href="https://example.com/preserved">Example Recruitment 2099</a>', 'UPSC Latest', 'https://example.com');
  const old = {...base, dateModified: 'same', enrichedAt: 'previous', organization: 'Official organization', postedAt: '2020-01-01'};
  expect(mergeSyncedJobs([old], [{...base, dateModified: 'same', organization: 'Fallback', postedAt: '2099-01-01'}])[0]).toMatchObject({organization: old.organization, postedAt: old.postedAt});
});

it.each(['B.Tech', 'b.tech', 'B.E.', 'B.E', 'BE/B.Tech', 'Bachelor of Engineering', 'Bachelor of Technology'])('recognizes engineering qualification %s', qualification => {
  const row = `<table><tr><td>Org</td><td><a href="/articles/degree">Degree Recruitment 2099</a></td><td>${qualification}</td><td>2099-12-31</td><td>Get Details</td></tr></table>`;
  expect(parseLatestTableRows(row)[0].qualification).toContain('B.Tech');
});

it('does not treat ordinary be as an engineering degree in either stage', async () => {
  const row = '<table><tr><td>Org</td><td><a href="/articles/be-test">Exam Recruitment 2099</a></td><td>Exam will be held soon</td><td>2099-12-31</td><td>Get Details</td></tr></table>';
  const [job] = parseLatestTableRows(row);
  expect(job.qualification).not.toContain('B.Tech');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<p>The exam will be held soon.</p>')));
  try { expect((await enrichJobDetail(job)).qualification).not.toContain('B.Tech'); }
  finally { vi.unstubAllGlobals(); }
});

it('preserves other enriched facts when feed facts change without a modification date', () => {
  const [base] = parseHtmlToJobs('<a href="https://example.com/fresh-facts">Fresh Recruitment 2099</a>', 'UPSC Latest', 'https://example.com');
  const old = {...base, enrichedAt: '2026-01-01T00:00:00Z', lastDate: '2099-01-01', vacancies: 10, qualification: ['10th' as const], advtNo: 'old', postedAt: '2026-01-01', summary: 'Rich summary', importantDates: [{label: 'Exam', date: '2099-03-01'}], applyUrl: 'https://example.com/apply'};
  const fresh = {...base, lastDate: '2099-02-01', vacancies: 25, qualification: ['Graduate' as const], advtNo: 'new', postedAt: '2026-02-01'};
  expect(mergeSyncedJobs([old], [fresh], Date.parse('2026-02-02'))[0]).toMatchObject({lastDate: fresh.lastDate, vacancies: 25, qualification: fresh.qualification, advtNo: fresh.advtNo, postedAt: fresh.postedAt, summary: old.summary, importantDates: old.importantDates, applyUrl: old.applyUrl, enrichedAt: undefined});
});

it('stops waiting for slow enrichment at the overall deadline', async () => {
  vi.useFakeTimers();
  const store = await import('../services/store.js');
  const jobs = Array.from({length: 4}, (_, i) => parseHtmlToJobs(`<a href="https://www.freejobalert.com/articles/budget-${i}">Budget ${i} Recruitment 2099</a>`, 'FreeJobAlert', 'https://www.freejobalert.com')[0]);
  const saved = {jobs, bookmarks: [], profile: {name: '', homeState: '', preferredCenters: [], targetCategories: []}, portalStatuses: []};
  const read = vi.spyOn(store, 'readStore').mockResolvedValue(saved);
  const update = vi.spyOn(store, 'updateStore').mockImplementation(async fn => { fn(saved); return saved; });
  const fetchMock = vi.fn((input: string | URL | Request) => String(input).includes('/articles/budget-') ? new Promise<Response>(() => {}) : Promise.reject(new Error('offline')));
  vi.stubGlobal('fetch', fetchMock);
  try {
    const sync = syncAllPortals();
    await vi.advanceTimersByTimeAsync(12000);
    await expect(sync).resolves.toBeDefined();
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/articles/budget-'))).toHaveLength(2);
    const second = syncAllPortals();
    await vi.advanceTimersByTimeAsync(12000);
    await expect(second).resolves.toBeDefined();
    const calls = fetchMock.mock.calls.filter(([url]) => String(url).includes('/articles/budget-'));
    expect(calls).toHaveLength(4);
    expect(calls.slice(2).map(([url]) => String(url))).not.toEqual(expect.arrayContaining(calls.slice(0, 2).map(([url]) => String(url))));
  } finally { read.mockRestore(); update.mockRestore(); vi.unstubAllGlobals(); vi.useRealTimers(); }
});

it('updates RSS deadline status and excludes old expired listings', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-06T12:00:00Z'));
  const store = await import('../services/store.js');
  const saved = {jobs: [], bookmarks: [], profile: {name: '', homeState: '', preferredCenters: [], targetCategories: []}, portalStatuses: []};
  const read = vi.spyOn(store, 'readStore').mockResolvedValue(saved);
  const update = vi.spyOn(store, 'updateStore').mockImplementation(async fn => { fn(saved); return saved; });
  const items = [['Active', '25/12/2026'], ['Closing', '10/12/2026'], ['Expired', '01/10/2026']].map(([name, date]) => `<item><title>${name} Recruitment 2099</title><link>https://example.com/rss-${name}</link><description>Last date: ${date}</description></item>`).join('');
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    if (String(input).endsWith('/feed/')) return new Response(`<rss><channel>${items}</channel></rss>`);
    throw new Error('offline');
  }));
  try {
    const result = await syncAllPortals();
    expect(result.jobs.find(job => job.sourceUrl.endsWith('rss-Active'))?.status).toBe('active');
    expect(result.jobs.find(job => job.sourceUrl.endsWith('rss-Closing'))?.status).toBe('closing_soon');
    expect(result.jobs.find(job => job.sourceUrl.endsWith('rss-Expired'))).toBeUndefined();
  } finally { read.mockRestore(); update.mockRestore(); vi.unstubAllGlobals(); vi.useRealTimers(); }
});

it('refreshes status of reconciled jobs when dates are unchanged', () => {
 vi.useFakeTimers()
 vi.setSystemTime(new Date('2026-12-06T12:00:00Z'))
 try {
  const [base] = parseHtmlToJobs('<a href="/articles/status">SSC Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com')
  const job = {...base, startDate: '2026-12-01', lastDate: '2026-12-10', status: 'upcoming' as const}
  expect(mergeSyncedJobs([job], [job])[0].status).toBe('closing_soon')
 } finally { vi.useRealTimers() }
})

it('refreshes status of retained jobs missing from feeds', () => {
 vi.useFakeTimers()
 vi.setSystemTime(new Date('2026-12-06T12:00:00Z'))
 try {
  const [base] = parseHtmlToJobs('<a href="/articles/test">SSC Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com')
  const jobs = mergeSyncedJobs([{...base, lastDate: '2026-12-10', status: 'active'}], [])
  expect(jobs[0].status).toBe('closing_soon')
 } finally { vi.useRealTimers() }
})

it('keeps advertisement numbers out of vacancy counts in real listing rows', () => {
  for (const [board, title, advt, count] of [['RCF', 'Technician Trainee - 56 Posts', '15072026', 56], ['DLSA Panipat', 'General Counsellor - 2 Posts', '8535', 2]] as const) {
    const row = `<table><thead><tr><th>Recruitment Board</th><th>Post Name</th><th>Qualification</th><th>Advt No</th><th>Last Date</th></tr></thead><tbody><tr><td>${board}</td><td><a href="/articles/test">${title}</a></td><td>Graduate</td><td>${advt}</td><td>31-12-2099</td></tr></tbody></table>`;
    expect(parseLatestTableRows(row)[0]).toMatchObject({vacancies: count, advtNo: advt});
    expect(parseLatestTableRows(row.replace(/<thead>.*?<\/thead>/, ''))[0]).toMatchObject({vacancies: count, advtNo: advt});
  }
});

it.each([
  ['RBI', 'Grade A Officer', 'Banking', 'national', 'All India'],
  ['IBPS', 'Clerk', 'Banking', 'national', 'All India'],
  ['IOCL', 'Apprentice', 'PSU', 'national', 'All India'],
  ['CSIR CEERI', 'Technician', 'PSU', 'national', 'All India'],
  ['IIIT Lucknow', 'Assistant', 'State Govt', 'national', 'All India'],
  ['CURAJ', 'Assistant', 'Teaching', 'national', 'All India'],
  ['UPTET', 'Teacher', 'Teaching', 'state', 'Uttar Pradesh'],
  ['DM Khagaria', 'Assistant', 'State Govt', 'state', 'Bihar'],
])('classifies board %s with its post', (board, title, category, level, state) => {
  const row = `<table><tr><td>${board}</td><td><a href="/articles/job">${title} Recruitment 2099</a></td><td>Graduate</td><td>ADV 1</td><td>31-12-2099</td></tr></table>`;
  expect(parseLatestTableRows(row)[0]).toMatchObject({organization: board, category, level, state});
});

it('extracts figure sections without TOC or metadata noise', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/fig">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  const page = `<article><script type="application/ld+json">{"@type":"JobPosting","title":"SSC Recruitment 2099","description":"Applications are open. Apply online. Check the vacancy details and read more."}</script>
  <h2>Overview</h2><figure><table><tr><td>Advertisement Number</td><td>8535</td></tr><tr><td>Panel Year</td><td>2099</td></tr><tr><td>Application Fee</td><td>12-13</td></tr><tr><td>Category-wise Vacancy Details</td><td>1</td></tr></table></figure>
  <h2>Application Fee</h2><figure><table><tr><td>General</td><td>Rs. 500</td></tr><tr><td>Salary</td><td>1000</td></tr></table></figure>
  <h2>Vacancy Details</h2><figure><table><tr><td>Assistant</td><td>56</td></tr></table></figure>
  <h2>Mode of Selection</h2><figure><table><tr><td><ul><li>Written exam</li><li>View Appendix 2</li></ul></td></tr></table></figure></article>`;
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(page)));
  try {
    const result = await enrichJobDetail(job);
    expect(result.summary).toBe('Applications are open. Apply online.');
    expect(result.fees).toEqual([{label:'General', value:'Rs. 500'}]);
    expect(result.vacancyBreakdown).toEqual([{label:'Assistant', value:'56'}]);
    expect(result.selectionProcess).toEqual(['Written exam']);
  } finally { vi.unstubAllGlobals(); }
});

it.each([
  ['Posts', 'Other', 'Assistant Recruitment', 0],
  ['Post Name', 'Vacancies', 'Assistant Recruitment', 123],
  ['Title', 'Posts', 'Assistant Recruitment', 123],
])('keeps title and vacancy columns separate: %s / %s', (titleHeader, countHeader, title, vacancies) => {
  const html = `<table><tr><th>Recruitment Board</th><th>${titleHeader}</th><th>${countHeader}</th><th>Other</th><th>Links</th></tr><tr><td>Board</td><td><a href="/articles/job">${title}</a></td><td>123</td><td>-</td><td>Links</td></tr></table>`;
  expect(parseLatestTableRows(html)[0]).toMatchObject({ title, vacancies });
});

it.each(['No. of Vacancies', 'Vacancy Details', 'Total Vacancies', 'Vacancies', 'No. of Posts', 'Total Posts', 'Posts'])('extracts vacancy header %s after excluding board and title columns', header => {
  const html = `<table><tr><th>Recruitment Board Posts</th><th>Post Name</th><th>${header}</th><th>Other</th><th>Links</th></tr><tr><td>123 Board</td><td><a href="/articles/job">Assistant Recruitment</a></td><td>456</td><td>-</td><td>Links</td></tr></table>`;
  expect(parseLatestTableRows(html)[0]).toMatchObject({organization: '123 Board', title: 'Assistant Recruitment', vacancies: 456});
});

it.each(['<h2>Application Fee</h2>', ''])('preserves application fee section for bold list labels %s', async heading => {
  const [job] = parseHtmlToJobs('<a href="/articles/test">Assistant Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  const page = `${heading}<table>${heading ? '' : '<tr><th colspan="2">Application Fee</th></tr>'}<tr><td><ul><li><strong>General:</strong> Rs. 100</li></ul></td><td><ul><li><b>SC/ST:</b> Rs. 50</li></ul></td></tr></table>`;
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(page)));
  try {
    expect((await enrichJobDetail(job)).fees).toEqual([{label: 'General', value: 'Rs. 100'}, {label: 'SC/ST', value: 'Rs. 50'}]);
  } finally { vi.unstubAllGlobals(); }
});

it.each([
  ['BPSC', 'FreeJobAlert', 'Bihar', ['Patna', 'Gaya', 'Muzaffarpur']],
  ['UPSC', 'FreeJobAlert Bihar', 'All India', ['Delhi NCR', 'Patna', 'Lucknow', 'Jaipur', 'Mumbai', 'Bengaluru', 'Chennai', 'Kolkata', 'Hyderabad', 'Bhopal', 'Chandigarh', 'Guwahati']],
])('updates centers after classifying %s', (board, portal, state, examCenters) => {
  const html = `<table><tr><td>${board}</td><td><a href="/articles/job">Assistant Recruitment</a></td><td>-</td><td>-</td><td>Links</td></tr></table>`;
  expect(parseLatestTableRows(html, portal)[0]).toMatchObject({ state, examCenters });
});

it('extracts table header and side-by-side list sections without overview leakage', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/test">Assistant Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  const page = `<table><tr><th>Overview</th></tr><tr><td>Application Fee</td><td>Rs. 850</td></tr><tr><th>Event</th><th>Date</th></tr><tr><td>Last Date</td><td>31-12-2099</td></tr><tr><th>Post</th><th>Vacancies</th></tr><tr><td>Assistant</td><td>42</td></tr></table><table><tr><td><strong>Important Dates</strong><ul><li>Start Date: 01-12-2099</li></ul></td><td><strong>Application Fee</strong><ul><li>General: Rs. 100</li></ul></td></tr></table>`;
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(page)));
  try {
    const result = await enrichJobDetail(job);
    expect(result.importantDates).toEqual([{label:'Last Date', date:'2099-12-31'}, {label:'Start Date', date:'2099-12-01'}]);
    expect(result.fees).toEqual([{label:'General', value:'Rs. 100'}]);
    expect(result.vacancyBreakdown).toEqual([{label:'Assistant', value:'42'}]);
  } finally { vi.unstubAllGlobals(); }
});


it('associates trailing-colon labels with list cells', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/colon">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  try {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<table><tr><td>General:</td><td><ul><li>Rs. 100</li></ul></td></tr></table>')));
    expect((await enrichJobDetail(job)).fees).toEqual([{ label: 'General', value: 'Rs. 100' }]);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<table><tr><td>Selection Process:</td><td><ul><li>Written Exam</li></ul></td><td>Last Date: 31-12-2099</td></tr></table>')));
    expect(await enrichJobDetail(job)).toMatchObject({ selectionProcess: ['Written Exam'], lastDate: '2099-12-31' });
  } finally { vi.unstubAllGlobals(); }
});

it('retains the enclosing fee section for unrecognized cell headings', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/fees">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<h2>Application Fee</h2><table><tr><td><strong>Fee Details</strong><ul><li>Other Charges: 100</li></ul></td><td>Links</td></tr></table>')));
  expect((await enrichJobDetail(job)).fees).toEqual([{ label: 'Other Charges', value: '100' }]);
  vi.unstubAllGlobals();
});


it('does not treat exam end dates as application deadlines', () => {
  const html = `<table><tr><th>Recruitment Board</th><th>Post Name</th><th>Exam End Date</th><th>Qualification</th><th>Links</th></tr><tr><td>SSC</td><td><a href="/articles/job">Clerk Recruitment</a></td><td>01-01-2020</td><td>Graduate</td><td>Details</td></tr></table>`;
  const jobs = parseLatestTableRows(html);
  expect(jobs).toHaveLength(1);
  expect(jobs[0].lastDate).toBe('');
});

it('uses an application deadline from important dates', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/date">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<table><tr><th>Important Dates</th></tr><tr><td>Application Deadline</td><td>31-12-2099</td></tr></table>')));
  expect((await enrichJobDetail(job)).lastDate).toBe('2099-12-31');
  vi.unstubAllGlobals();
});

it('keeps fee lists out of an enclosing selection section', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/fees">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<h2>Selection Process</h2><table><tr><td>Application Fee</td><td><ul><li>General: Rs. 500</li></ul></td></tr></table>')));
  const result = await enrichJobDetail(job);
  expect(result.fees).toEqual([{ label: 'General', value: 'Rs. 500' }]);
  expect(result.selectionProcess).toEqual([]);
  vi.unstubAllGlobals();
});


describe('aggregator regressions', () => {
  afterEach(() => vi.unstubAllGlobals());
  it.each([
    ['Clerk 2,050 Posts', 2050],
    ['Clerk 2050 Vacancies', 2050],
    ['UPSC Vacancy 2026 - 451 Combined Defence Services Examination (I), 2027 Posts', 451],
    ['UPSC: 451 Combined Defence Services Examination (I), 2027 Vacancies', 451],
    ['Combined Defence Services Examination (I), 2027 Posts', 0],
    ['Clerk 2,027 Posts', 2027],
  ])('extracts contextual vacancy counts from %s', (title, vacancies) => {
    const [job] = parseHtmlToJobs(`<a href="/articles/job">${title}</a>`, 'FreeJobAlert', 'https://www.freejobalert.com/');
    expect(job.vacancies).toBe(vacancies);
  });
  it('merges canonical URLs and IDs across feeds, preserving rich national data', () => {
    const [base] = parseHtmlToJobs('<a href="https://example.com/job/">SSC Recruitment 2099</a>', 'FreeJobAlert Bihar', 'https://example.com/');
    const state = { ...base, level: 'state' as const, state: 'Bihar', title: 'SSC Recruitment', vacancies: 0, qualification: [] };
    const rich = { ...base, id: 'other', sourceUrl: 'http://EXAMPLE.com/job#top', title: 'SSC Recruitment 2099 56 Posts', organization: 'Staff Selection Commission', vacancies: 56, qualification: ['Graduate'], enrichedAt: '2099-01-01T00:00:00Z' };
    for (const result of [deduplicateJobs([state, rich]), mergeSyncedJobs([state], [rich])]) {
      expect(result).toHaveLength(1);
      expect(result[0]).toMatchObject({ id: state.id, level: 'national', state: 'All India', vacancies: 56, qualification: ['Graduate'], title: rich.title });
    }
    expect(deduplicateJobs([state, { ...rich, id: state.id, sourceUrl: 'https://example.com/different' }])).toHaveLength(1);
  });
  it.each(['193347', '15072026', '2027'])('rejects unlabelled number %s', number => {
    const row = `<table><tr><td>SSC</td><td><a href="/articles/ssc">SSC Recruitment 2099</a></td><td>Graduate</td><td>${number}</td><td>Get Details</td></tr></table>`;
    expect(parseLatestTableRows(row)[0].vacancies).toBe(0);
  });
  it('prefers explicit title counts over numeric cells', () => {
    const row = '<table><tr><td>SSC</td><td><a href="/articles/ssc">SSC Recruitment 2099 56 Posts</a></td><td>Graduate</td><td>123</td><td>Get Details</td></tr></table>';
    expect(parseLatestTableRows(row)[0].vacancies).toBe(56);
  });
  it.each([['IPPB', 'Banking'], ['NaBFID', 'Banking'], ['IOCL', 'PSU']])('classifies %s in a state hub', (org, category) => {
    const [job] = parseHtmlToJobs(`<a href="/articles/job">${org} Bihar Recruitment 2099</a>`, 'FreeJobAlert Bihar', 'https://www.freejobalert.com/bihar-government-jobs/');
    expect(job).toMatchObject({ category, level: 'national' });
  });
  it('extracts leading count instead of year before Posts and ignores index tables', async () => {
    const [job] = parseHtmlToJobs('<a href="/articles/cds">451 Combined Defence Services Examination (I), 2027 Posts</a>', 'FreeJobAlert', 'https://www.freejobalert.com/');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<h2>Vacancy Details</h2><table><tr><th>Index</th><th>Page No.</th></tr><tr><td>General</td><td>4</td></tr><tr><td>Selection Process</td><td>13-17</td></tr></table>')));
    const result = await enrichJobDetail({ ...job, vacancies: 0 });
    expect(result.vacancies).toBe(451);
    expect(result.vacancyBreakdown || []).toEqual([]);
    expect(result.fees || []).toEqual([]);
    expect(result.selectionProcess).toEqual([]);
  });
  it('uses the FreeJobAlert UPSC portal', () => {
    expect(getInitialPortalStatuses().find(portal => portal.name === 'UPSC Latest')?.url).toBe('https://www.freejobalert.com/exams/upsc-jobs/');
  });
});


it.each(['admit_card', 'answer_key'] as const)('retains LLM fields for %s notices from FreeJobAlert', async status => {
  const bridge = await import('../services/llmBridge.js');
  const spy = vi.spyOn(bridge, 'extractWithFreeLlmBridge').mockResolvedValue({isNewJob: false, title: '', organization: '', level: 'national', state: '', category: 'SSC', summary: 'Notice details', lastDate: '2099-12-31', qualification: ['Graduate'], minAge: 18, maxAge: 30, vacancies: 10, importantDates: [], vacancyBreakdown: [], fees: [], selectionProcess: []});
  const [base] = parseHtmlToJobs('<a href="/articles/notice">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<article>Notice</article>')));
  try {
    const result = await enrichJobDetail({ ...base, status });
    expect(result).toMatchObject({ status, summary: 'Notice details', lastDate: '2099-12-31', qualification: ['Graduate'], minAge: 18, vacancies: 10 });
    expect(result.enrichedAt).toBeTruthy();
  } finally { spy.mockRestore(); vi.unstubAllGlobals(); }
});

it('prunes expired and stale undated notices during sync while retaining bookmarks', async () => {
  const [base] = parseHtmlToJobs('<a href="/notice">SSC Recruitment 2099</a>', 'Portal', 'https://example.com');
  await store.updateStore(saved => {
    saved.jobs = [
      {...base, id: 'expired', lastDate: '2020-01-01'},
      {...base, id: 'fresh-old', sourcePortal: 'FreeJobAlert RSS', title: 'Fresh Old Recruitment 2099', sourceUrl: 'https://example.com/fresh-old', lastDate: '', postedAt: '2020-01-01', enrichedAt: '2020-01-01'},
      {...base, id: 'stale', sourcePortal: 'FreeJobAlert RSS', lastDate: '', postedAt: '2020-01-01'},
      {...base, id: 'saved', sourcePortal: 'FreeJobAlert RSS', title: 'Saved notice', sourceUrl: 'https://example.com/saved', lastDate: '', postedAt: '2020-01-01'},
      {...base, id: 'failed', sourcePortal: 'Rojgar Result', title: 'Failed notice', sourceUrl: 'https://example.com/failed', lastDate: '', postedAt: '2020-01-01'},
    ];
    saved.bookmarks = ['saved'];
  });
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => {
    if (url === 'https://www.freejobalert.com/feed/') return new Response('<rss><channel><item><title>Fresh Old Recruitment 2099</title><link>https://example.com/fresh-old</link><pubDate>Wed, 01 Jan 2020 00:00:00 GMT</pubDate></item><item><title>New Recruitment 2099</title><link>https://example.com/new</link></item></channel></rss>');
    throw new Error('offline');
  }));
  try {
    const result = await syncAllPortals();
    expect(result.jobs.map(job => job.id)).toContain('fresh-old');
    expect(result.jobs.map(job => job.id)).toContain('saved');
    expect(result.jobs.map(job => job.id)).toContain('failed');
    expect(result.jobs.map(job => job.id)).not.toContain('stale');
    expect(result.jobs.map(job => job.id)).not.toContain('expired');
  } finally { vi.unstubAllGlobals(); }
});

it('preserves stale undated jobs added or modified during sync', async () => {
  const [base] = parseHtmlToJobs('<a href="/notice">SSC Recruitment 2099</a>', 'FreeJobAlert RSS', 'https://example.com');
  const old = {...base, id: 'modified', sourceUrl: 'https://example.com/modified', title: 'Modified Recruitment 2099', lastDate: '', postedAt: '2020-01-01'};
  const added = {...old, id: 'added', sourceUrl: 'https://example.com/added', title: 'Added Recruitment 2099'};
  const unchanged = {...old, id: 'unchanged', sourceUrl: 'https://example.com/unchanged', title: 'Unchanged Recruitment 2099'};
  const saved = {jobs: [old, unchanged], bookmarks: [] as string[], profile: {name: '', homeState: '', preferredCenters: [], targetCategories: []}, portalStatuses: []};
  const latest = {...saved, jobs: [...saved.jobs]};
  readStoreSpy.mockResolvedValue(saved);
  updateStoreSpy.mockImplementation(async fn => { fn(latest); return latest; });
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === 'https://www.freejobalert.com/feed/') {
      await blocked;
      return new Response('<rss><channel><item><title>Fresh Recruitment 2099</title><link>https://example.com/fresh-concurrent</link></item></channel></rss>');
    }
    throw new Error('offline');
  }));
  try {
    const syncing = syncAllPortals();
    latest.jobs[0] = {...old, summary: 'Concurrent update'};
    latest.jobs.push(added);
    release();
    const result = await syncing;
    expect(result.jobs.map(job => job.id)).toEqual(expect.arrayContaining(['added', 'modified']));
    expect(result.jobs.find(job => job.id === 'modified')?.summary).toBe('Concurrent update');
    expect(result.jobs.map(job => job.id)).not.toContain('unchanged');
  } finally { release(); vi.unstubAllGlobals(); }
});

it('recomputes status after Stage-2 supplies a past deadline', async () => {
  const bridge = await import('../services/llmBridge.js');
  const spy = vi.spyOn(bridge, 'extractWithFreeLlmBridge').mockResolvedValueOnce({isNewJob: true, title: '', organization: '', level: 'national', state: '', category: 'SSC', summary: '', lastDate: '2020-12-02', qualification: [], minAge: 0, maxAge: 0, vacancies: 0, importantDates: [], vacancyBreakdown: [], fees: [], selectionProcess: []});
  const [job] = parseHtmlToJobs('<a href="/articles/test">SSC Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  job.status = 'active';
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html><body><main>Recruitment notice</main><aside>Unrelated vacancy</aside></body></html>')));
  try {
    const result = await enrichJobDetail(job);
    expect(result).toMatchObject({ lastDate: '2020-12-02', status: 'unverified' });
    expect(spy.mock.calls[0][0]).not.toContain('Unrelated vacancy');
  } finally { spy.mockRestore(); vi.unstubAllGlobals(); }
});

it('isolates article tables and links from sidebar widgets', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/test">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  const page = `<main><article><h1>SSC Recruitment 2099</h1><table><tr><th>Vacancy Details</th></tr><tr><td>Total</td><td>12</td></tr></table><a href="https://official.gov.in/apply">Apply Online</a></article><aside><table><tr><th>Vacancy Details</th></tr><tr><td>Total</td><td>999</td></tr></table><a href="https://other.gov.in/apply">Apply Online</a></aside></main>`;
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(page)));
  try {
    expect(await enrichJobDetail(job)).toMatchObject({ vacancies: 12, applyUrl: 'https://official.gov.in/apply' });
  } finally { vi.unstubAllGlobals(); }
});

it('selects only the matching JobPosting from structured data', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/test">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  const page = `<script type="application/ld+json">[{"@type":"JobPosting","url":"/articles/test","description":"Correct job.","hiringOrganization":{"name":"SSC"},"validThrough":"2099-12-31"},{"@type":"JobPosting","title":"Other recruitment","description":"Wrong job.","hiringOrganization":{"name":"Other"},"validThrough":"2098-01-01"}]</script><article>Job details</article>`;
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(page)));
  try {
    expect(await enrichJobDetail(job)).toMatchObject({ organization: 'SSC', summary: 'Correct job.', lastDate: '2099-12-31' });
  } finally { vi.unstubAllGlobals(); }
});

it('ignores a single unrelated JobPosting', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/test">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  Object.assign(job, { organization: 'SSC', lastDate: '', summary: 'Original summary.' });
  const page = `<script type="application/ld+json">{"@type":"JobPosting","title":"Unrelated vacancy","url":"/articles/other","description":"Wrong job.","hiringOrganization":{"name":"Other"},"validThrough":"2098-01-01"}</script><article>Job details</article>`;
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(page)));
  try {
    expect(await enrichJobDetail(job)).toMatchObject({ organization: 'SSC', lastDate: '', summary: 'Original summary.' });
  } finally { vi.unstubAllGlobals(); }
});

it.each(['Other Recruitment', 'Other 2026'])('ignores generic-only JobPosting title match: %s', async title => {
  const [job] = parseHtmlToJobs('<a href="/articles/test">SSC CGL Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  Object.assign(job, { organization: 'SSC', lastDate: '', summary: 'Original summary.' });
  const posting = { '@type': 'JobPosting', title, description: 'Wrong job.', hiringOrganization: { name: 'Other' }, validThrough: '2098-01-01' };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(`<script type="application/ld+json">${JSON.stringify(posting)}</script><article>Job details</article>`)));
  try { expect(await enrichJobDetail(job)).toMatchObject({ organization: 'SSC', lastDate: '', summary: 'Original summary.' }); }
  finally { vi.unstubAllGlobals(); }
});

it('selects a JobPosting with a strong distinctive title match', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/test">SSC CGL Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  const posting = { '@type': 'JobPosting', title: 'SSC CGL Exam', description: 'Correct job.' };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(`<script type="application/ld+json">${JSON.stringify(posting)}</script><article>Job details</article>`)));
  try { expect((await enrichJobDetail(job)).summary).toBe('Correct job.'); }
  finally { vi.unstubAllGlobals(); }
});

it('classifies syllabus and score card notices on general feeds', () => {
  for (const portal of ['Generic', 'FreeJobAlert Bihar', 'Sarkari Result']) {
    const jobs = parseHtmlToJobs('<a href="/syllabus-notice">SSC Syllabus 2099</a><a href="/score-notice">SSC Score Card 2099</a><a href="/score-syllabus">SSC Score Card Syllabus 2099</a>', portal, 'https://example.com/');
    expect(jobs.map(job => job.status)).toEqual(['syllabus', 'result', 'syllabus']);
    jobs.forEach(updateStatus);
    expect(jobs.map(job => job.status)).toEqual(['syllabus', 'result', 'syllabus']);
  }
});


it.each([' |', ' -', ' –'])('removes trailing title separator %s', separator => {
  expect(cleanTitle(`SSC Recruitment 2026${separator}`)).toBe('SSC Recruitment 2026');
});

it.each(['Information is available in the notification', 'Salary and pay scale and selection procedure'])('discards boilerplate salary: %s', async salary => {
  const [job] = parseHtmlToJobs('<a href="/articles/salary">SSC Recruitment 2026</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(`<table><tr><td>Salary</td><td>${salary}</td></tr></table>`)));
  try { expect((await enrichJobDetail(job)).salary).toBeUndefined(); } finally { vi.unstubAllGlobals(); }
});


it('extracts clean IndGovtJobs table rows', () => {
  const html = `<nav><a href="/jobs">Latest Recruitment Jobs</a></nav><table>
    <tr><th>Post Name</th><th>Vacancies</th><th>Last Date</th></tr>
    <tr><td><a href="/2026/ssc-recruitment.html">SSC Recruitment 2099</a></td><td>50</td><td>31-12-2099</td></tr>
  </table>`;
  const jobs = parseHtmlToJobs(html, 'IndGovtJobs', 'https://www.indgovtjobs.in/');
  expect(jobs).toHaveLength(1);
  expect(jobs[0]).toMatchObject({ title: 'SSC Recruitment 2099', sourcePortal: 'IndGovtJobs', sourceUrl: 'https://www.indgovtjobs.in/2026/ssc-recruitment.html', lastDate: '2099-12-31' });
  expect(getInitialPortalStatuses()).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'IndGovtJobs', url: 'https://www.indgovtjobs.in/' })]));
});

it.each([
  ['BSF HC RO / RM PET / PST Result 2026', 'result'],
  ['SSC CGL Cut-off 2026', 'result'],
  ['SSC CGL Eligible List 2026', 'result'],
  ['SSC CGL Interview Letter 2026', 'admit_card'],
  ['SSC CGL Call Letter 2026', 'admit_card'],
  ['SSC CGL Answer Key and Result 2026', 'answer_key'],
  ['SSC CGL Syllabus and Answer Key 2026', 'syllabus'],
])('classifies %s using phase precedence', (title, status) => {
  const [job] = parseHtmlToJobs(`<a href="/notice">${title}</a>`, 'Generic', 'https://example.com');
  expect(job).toMatchObject({ status, examPhase: status });
});

it.each([
  ['BSF', 'Defence', 'national'],
  ['CRPF', 'Defence', 'national'],
  ['CISF', 'Defence', 'national'],
  ['ITBP', 'Defence', 'national'],
  ['SSB', 'Defence', 'national'],
  ['Assam Rifles', 'Defence', 'national'],
  ['Coast Guard', 'Defence', 'national'],
  ['AFCAT', 'Defence', 'state'],
  ['IB', 'Police', 'national'],
  ['Intelligence Bureau', 'Police', 'national'],
  ['CBI', 'Police', 'national'],
  ['NIA', 'Police', 'national'],
  ['Civil Judge', 'Judiciary', 'state'],
])('classifies %s notices from a state hub', (name, category, level) => {
  const [job] = parseHtmlToJobs(`<a href="/articles/notice">${name} Recruitment 2026</a>`, 'FreeJobAlert Bihar', 'https://www.freejobalert.com/bihar-government-jobs/');
  expect(job).toMatchObject({ category, level });
  expect(job.organization).not.toBe(category);
});

it('retains separate phase postings with stable IDs and one canonical key', () => {
  const jobs = parseHtmlToJobs('<a href="/cgl">SSC CGL Recruitment 2026</a><a href="/result">SSC CGL Result 2026</a>', 'Generic', 'https://example.com');
  expect(deduplicateJobs(jobs)).toHaveLength(2);
  expect(jobs.map(job => job.examPhase)).toEqual(['notification', 'result']);
  expect(new Set(jobs.map(job => job.canonicalExamKey))).toEqual(new Set([['staff selection commission', 'ssc cgl 2026'].join('\0')]));
  for (const job of jobs) {
    // IDs are phase-distinct so same-URL phases never collapse into one record.
    expect(job).toMatchObject({ organization: 'Staff Selection Commission', shortName: 'SSC', id: createHash('sha256').update(`${job.sourceUrl}\0${job.examPhase}`).digest('hex').slice(0, 20) });
  }
});

it('keeps distinct phases sharing one source URL as separate records', () => {
  const jobs = parseHtmlToJobs('<a href="/cgl">SSC CGL Recruitment 2026</a><a href="/cgl">SSC CGL Result 2026</a>', 'Generic', 'https://example.com');
  expect(jobs).toHaveLength(2);
  expect(jobs.map(job => job.status)).toEqual(['unverified', 'result']);
  expect(new Set(jobs.map(job => job.id)).size).toBe(2);
  expect(deduplicateJobs(jobs)).toHaveLength(2);
  expect(jobs[0].title).toContain('Recruitment');
  expect(jobs[1].title).toContain('Result');
});

it('refreshes grouping metadata on jobs already in the store', () => {
  const [job] = parseHtmlToJobs('<a href="/notice">SSC CGL Result 2026</a>', 'Generic', 'https://example.com');
  const [merged] = mergeSyncedJobs([{ ...job, advtNo: '07/2026', examPhase: undefined, canonicalExamKey: 'old' }], []);
  expect(merged).toMatchObject({ id: job.id, examPhase: 'result', canonicalExamKey: ['staff selection commission', '07 2026', 'ssc cgl 2026'].join('\0') });
});

it('preserves the board cell and resolves only its short name', () => {
  const table = '<table><tr><td>staff  selection commission</td><td><a href="/articles/notice">CGL Recruitment 2026</a></td><td>Graduate</td><td>ADV 02</td><td></td></tr></table>';
  expect(parseLatestTableRows(table)[0]).toMatchObject({
    organization: 'staff  selection commission', shortName: 'SSC',
    canonicalExamKey: ['staff selection commission', 'adv 02', 'cgl 2026'].join('\0'),
  });
});

it('keeps undated rows and applies both inclusive age limits before the fallback anchor scan', async () => {
  const row = (name: string, posted: string, deadline: string) =>
    `<tr><td>SSC</td><td><a href="/articles/${name}">${name} Recruitment 2026</a></td><td>Graduate</td><td>${posted}</td><td>${deadline}</td></tr>`;
  const table = (rows: string[]) => `<table><tr><th>Board</th><th>Post Name</th><th>Qualification</th><th>Posted Date</th><th>Last Date</th></tr>${rows.join('')}</table>`;
  const stale = [row('OldPost', '07/10/2026', ''), row('OldDeadline', '', '06/11/2026')];
  const fresh = [row('Boundary', '08/10/2026', '07/11/2026'), row('Undated', '', '')];
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-07T12:00:00Z'));
  try {
    expect(parseLatestTableRows(table([...stale, ...fresh])).map(job => job.title)).toEqual(['Boundary Recruitment 2026', 'Undated Recruitment 2026']);
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      if (String(input).endsWith('/latest-notifications/')) return new Response(table(stale));
      throw new Error('offline');
    }));
    const result = await syncAllPortals();
    expect(result.jobs.some(job => /\/articles\/(OldPost|OldDeadline)$/.test(job.sourceUrl))).toBe(false);
  } finally { vi.unstubAllGlobals(); vi.useRealTimers(); }
});

it('blocks requests to disabled hosts from stored links and redirects', async () => {
  const [disabled, enabled] = [
    ...parseHtmlToJobs('<a href="/notice">SSC Recruitment 2099</a>', 'Sarkari Result', 'https://www.sarkariresult.com'),
    ...parseHtmlToJobs('<a href="/articles/notice">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com'),
  ];
  const fetchMock = vi.fn(async () => new Response(null, { status: 302, headers: { location: 'https://www.rojgarresult.com/notice' } }));
  vi.stubGlobal('fetch', fetchMock);
  try {
    expect(await enrichJobDetail(disabled)).toBe(disabled);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await enrichJobDetail(enabled)).toBe(enabled);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockClear();
    await syncAllPortals();
    expect(fetchMock).toHaveBeenCalledTimes(11);
  } finally { vi.unstubAllGlobals(); }
});

it('upgrades official site anchors and preserves HTTP on lookalike hostnames', async () => {
  const [job] = parseHtmlToJobs('<a href="/articles/links">SSC Recruitment 2099</a>', 'FreeJobAlert', 'https://www.freejobalert.com');
  const page = '<a href="http://jobs.nic.in">Official Website</a><a href="http://gov.in.example.com/apply">Apply Online</a>';
  vi.stubGlobal('fetch', vi.fn(async () => new Response(page)));
  try {
    expect(await enrichJobDetail(job)).toMatchObject({ officialSiteUrl: 'https://jobs.nic.in/', applyUrl: 'http://gov.in.example.com/apply' });
  } finally { vi.unstubAllGlobals(); }
});

it('assigns multi-category tags with Defence before UPSC for NDA/CDS and preserves distinct notice phases during deduplication', () => {
  const html = `
    <a href="/articles/nda-1">UPSC NDA Examination 2099</a>
    <a href="/articles/cgl-form">SSC CGL Recruitment 2099</a>
  `;
  const parsed = parseHtmlToJobs(html, 'FreeJobAlert', 'https://www.freejobalert.com');
  const nda = parsed.find(j => j.title.includes('NDA'));
  expect(nda).toMatchObject({ category: 'Defence', categories: ['Defence', 'UPSC'] });

  // Two distinct phases sharing the same canonical URL / exam must both survive deduplication.
  const formJob = parsed.find(j => j.title.includes('SSC CGL'));
  expect(formJob).toBeDefined();
  const admitJob = { ...formJob!, id: 'admit-1', title: 'SSC CGL 2099 Admit Card', status: 'admit_card' as const, examPhase: 'admit_card' as const };
  expect(deduplicateJobs([formJob!, admitJob])).toHaveLength(2);
});
