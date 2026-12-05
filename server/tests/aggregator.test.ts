import { afterEach, describe, expect, it, vi } from 'vitest';
import { deduplicateJobs, getInitialPortalStatuses, parseHtmlToJobs, syncAllPortals } from '../services/aggregator.js';

const html = `<ul><li><a href="/jobs/bpsc">BPSC Bihar Teacher Recruitment 2025 - 1,250 Posts</a></li>
<li><a href="https://example.org/ssc">SSC CGL Recruitment 2025 500 Vacancies</a></li>
<li><a href="/about">About our website</a></li><li><a href="javascript:void(0)">SSC Recruitment</a></li></ul>`;

describe('portal aggregation', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('parses job links and infers details', () => {
    const jobs = parseHtmlToJobs(html, 'Sarkari Result', 'https://example.com/latest');
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({ state: 'Bihar', level: 'state', category: 'Teaching', vacancies: 1250, applyUrl: 'https://example.com/jobs/bpsc' });
    expect(jobs[1]).toMatchObject({ state: 'All India', level: 'national', category: 'SSC', vacancies: 500 });
  });
  it('filters navigation and boilerplate while retaining postings', () => {
    const links = ['FreeJobAlert.Com', 'Register for Job Alerts', 'All India Govt Jobs', '8th pass govt jobs', 'Admit Cards | Results', 'Home', 'Contact', 'SSC CGL Recruitment 2025', 'BPSC Teacher Admit Card 2025'];
    const markup = links.map((title, i) => `<a href="/link${i}">${title}</a>`).join('') + '<nav><a href="/menu">SSC Exam Notifications</a></nav>';
    expect(parseHtmlToJobs(markup, 'Sarkari Result', 'https://example.com').map(job => job.title)).toEqual(links.slice(-2));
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
    expect(deduplicateJobs([job, { ...job, title: job.title.toUpperCase().replace(' - ', ' ') }, { ...job, organization: 'Other' }])).toHaveLength(2);
  });
  it('isolates portal failures and falls back to cached jobs', async () => {
    expect(getInitialPortalStatuses()).toHaveLength(20);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response(html)).mockRejectedValue(new Error('offline')));
    const first = await syncAllPortals();
    expect(first.portals.map(p => p.status)).toEqual(['ok', ...Array(19).fill('error')]);
    const second = await syncAllPortals();
    expect(second.portals[0].status).toBe('cached');
    expect(second.jobs).toHaveLength(2);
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
