import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { officialSources, recruitmentSources } from '../data/recruitmentSources.js';
import type { Store } from '../services/store.js';
import { helperNotice, ncsShell, officialNotices, upscDetail, upscDetailUrl } from './fixtures/officialNotices.js';

let saved: Store;
let aggregator: typeof import('../services/aggregator.js');

const fixtures = new Map<string, string>(
  Object.entries(officialNotices).map(([key, html]) => [officialSources[key as keyof typeof officialSources].url, html]),
);
fixtures.set(upscDetailUrl, upscDetail);
const helperUrl = 'https://www.freejobalert.com/latest-notifications/';
const redirectedSscUrl = 'https://www.ssc.gov.in/home/notice-board';
const sync = () => aggregator.syncAllPortals([], { backgroundEnrich: false });

function fixtureFetch(overrides: Record<string, (request?: RequestInit) => Response | Promise<Response>> = {}) {
  const fetch = vi.fn(async (url: string | URL, request?: RequestInit) => {
    const target = String(url);
    if (Object.hasOwn(overrides, target)) return overrides[target](request);
    if (fixtures.has(target)) return new Response(fixtures.get(target));
    if (recruitmentSources.some(source => source.url === target)) return new Response(null, { status: 503 });
    throw new Error(`Unexpected fixture request: ${target}`);
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-20T12:00:00Z'));
  saved = {
    jobs: [], bookmarks: [], portalStatuses: [],
    profile: { name: '', homeState: '', preferredCenters: [], targetCategories: [] },
  };
  const store = await import('../services/store.js');
  vi.spyOn(store, 'readStore').mockImplementation(async () => structuredClone(saved));
  vi.spyOn(store, 'updateStore').mockImplementation(async update => {
    update(saved);
    return structuredClone(saved);
  });
  aggregator = await import('../services/aggregator.js');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const sscFields = {
  category: 'SSC', startDate: '2027-01-10', lastDate: '2027-01-31', examDate: '2027-03-15', status: 'upcoming',
  sourceUrl: 'https://www.ssc.gov.in/api/attachment/uploads/masterData/NoticeBoards/cgl.pdf',
  notificationUrl: 'https://www.ssc.gov.in/api/attachment/uploads/masterData/NoticeBoards/cgl.pdf',
  applyUrl: 'https://www.ssc.gov.in/candidate-portal/apply/cgl',
};

describe('official recruitment portal sync', () => {
  it('normalizes all five sources, following a same-source redirect and choosing official links', async () => {
    const fetch = fixtureFetch({
      [officialSources.ssc.url]: () => Response.redirect(redirectedSscUrl),
      [redirectedSscUrl]: () => new Response(officialNotices.ssc),
    });

    const { jobs, portals } = await sync();

    expect(jobs).toHaveLength(9);
    expect(jobs).toEqual(expect.arrayContaining([
      expect.objectContaining({
        officialSourceId: 'official-upsc', title: 'Civil Services Examination 2027', category: 'UPSC',
        status: 'upcoming', startDate: '2027-01-05', lastDate: '2027-01-26', examDate: '2027-05-23',
        sourceUrl: upscDetailUrl, advtNo: '05/2027-CSE', postedAt: '2027-01-05T00:00:00.000Z',
        notificationUrl: 'https://cms.upsc.gov.in/notices/cse.pdf',
        applyUrl: 'https://upsconline.nic.in/examinations/civil-services',
      }),
      expect.objectContaining({ officialSourceId: 'official-ssc', title: 'SSC Combined Graduate Level Examination 2027', ...sscFields }),
      expect.objectContaining({
        officialSourceId: 'official-ibps', title: 'IBPS Probationary Officers', category: 'Banking',
        status: 'upcoming', startDate: '2027-01-09', lastDate: '2027-01-29',
        sourceUrl: 'https://ibpsreg.ibps.in/crppo27/index.php', applyUrl: 'https://ibpsreg.ibps.in/crppo27/index.php',
      }),
      expect.objectContaining({ officialSourceId: 'official-ibps', organization: 'MANIT', category: 'State Govt' }),
      expect.objectContaining({ officialSourceId: 'official-ibps', organization: 'SBI', category: 'Banking' }),
      expect.objectContaining({
        officialSourceId: 'official-ncs', title: 'ISRO Technical Assistant Recruitment', organization: 'ISRO',
        status: 'upcoming', vacancies: 1240, startDate: '2027-01-03', lastDate: '2027-01-25',
        sourceUrl: 'https://ncs.gov.in/job-listing/applying?id=420', applyUrl: 'https://ncs.gov.in/job-listing/applying?id=420',
      }),
      expect.objectContaining({
        officialSourceId: 'official-employment-news', title: 'DRDO Technical Officer Notification Recruitment',
        status: 'active', lastDate: '2027-01-21', applyUrl: '',
        notificationUrl: 'https://www.drdo.gov.in/notices/officer.pdf',
      }),
      expect.objectContaining({
        officialSourceId: 'official-employment-news', title: 'ISRO Scientist Recruitment',
        sourceUrl: officialSources.employmentNews.url, notificationUrl: '', applyUrl: '',
      }),
    ]));
    for (const source of Object.values(officialSources)) {
      expect(portals.find(portal => portal.id === source.id)).toMatchObject({
        status: 'ok', fetchedCount: ['official-employment-news', 'official-ibps'].includes(source.id) ? 3 : 1,
      });
    }
    expect(officialSources.upsc.url).toBe('https://www.upsc.gov.in/active-examinations/');
    expect(fetch).toHaveBeenCalledTimes(recruitmentSources.length + 2);
    expect(fetch).toHaveBeenCalledWith(redirectedSscUrl, expect.objectContaining({ redirect: 'manual' }));
  });

  it('reconciles unlinked Employment News rows independently when their order and deadlines change', async () => {
    fixtureFetch();
    const { jobs } = await sync();
    const digestRows = jobs.filter(job => job.sourceUrl === officialSources.employmentNews.url);
    expect(digestRows).toHaveLength(2);
    expect(new Set(digestRows.map(job => job.id)).size).toBe(2);
    const [scientist, engineer] = ['Scientist', 'Engineer'].map(role => digestRows.find(job => job.title.includes(role))!);
    saved.bookmarks = [scientist.id];
    const reversedRows = officialNotices.employmentNews.replace(
      /(<tr><td>ISRO<\/td><td>Scientist.*?<\/tr>)\s*(<tr><td>ISRO<\/td><td>Engineer.*?<\/tr>)/,
      '$2$1',
    ).replace('29 January 2027', '28 January 2027');
    fixtureFetch({ [officialSources.employmentNews.url]: () => new Response(reversedRows) });

    const resynced = (await sync()).jobs.filter(job => job.sourceUrl === officialSources.employmentNews.url);
    expect(resynced).toHaveLength(2);
    expect(resynced).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: scientist.id, title: scientist.title, lastDate: '2027-01-28' }),
      expect.objectContaining({ id: engineer.id, title: engineer.title, lastDate: '2027-01-30' }),
    ]));
    expect(saved.bookmarks).toEqual([scientist.id]);
  });

  it('keeps the UPSC index notice when the detail request redirects off-host', async () => {
    const blocked = 'https://example.org/active-examinations/off-site/';
    const fetch = fixtureFetch({ [upscDetailUrl]: () => Response.redirect(blocked) });

    const { jobs } = await sync();

    expect(fetch.mock.calls.map(([url]) => String(url))).not.toContain(blocked);
    expect(jobs.find(job => job.officialSourceId === 'official-upsc')).toMatchObject({
      sourceUrl: upscDetailUrl, lastDate: '2027-01-25', applyUrl: '',
    });
  });

  it.each(['ncs.gov.in', 'www.ncs.gov.in'])('selects only matching NCS job IDs across hostnames (%s)', async host => {
    const otherHost = host === 'ncs.gov.in' ? 'www.ncs.gov.in' : 'ncs.gov.in';
    const matching = `https://${otherHost}/job-listing/applying?id=420`;
    const notice = officialNotices.ncs.replace('<a href="/job-listing/applying?id=420">Apply Now</a>', `
      <a href="https://${otherHost}/job-listing/applying?id=999">Apply Now</a>
      <a href="https://${host}/job-listing/applying?id=420">View job</a>
      <a href="${matching}">Apply Now</a>`);
    fixtureFetch({ [officialSources.ncs.url]: () => new Response(notice) });

    const ncsJobs = (await sync()).jobs.filter(job => job.officialSourceId === 'official-ncs');
    expect(ncsJobs).toHaveLength(1);
    expect(ncsJobs[0]).toMatchObject({ sourceUrl: `https://${host}/job-listing/applying?id=420`, applyUrl: matching });
  });

  it('retains populated SSC fields when newer helper enrichment competes in either merge order', async () => {
    fixtureFetch({ [officialSources.ssc.url]: () => Response.redirect(redirectedSscUrl), [redirectedSscUrl]: () => new Response(officialNotices.ssc) });
    const official = (await sync()).jobs.find(job => job.officialSourceId === 'official-ssc')!;
    const [helper] = aggregator.parseHtmlToJobs(helperNotice, 'FreeJobAlert', helperUrl);
    Object.assign(helper, {
      enrichedAt: '2026-12-20T12:00:01Z', dateModified: '2026-12-20T12:00:01Z',
      startDate: '2027-01-15', lastDate: '2027-02-28', examDate: '2027-04-01',
      applyUrl: 'https://ssc.gov.in/candidate-portal/apply/other', notificationUrl: 'https://ssc.gov.in/other.pdf',
      officialSiteUrl: 'https://ssc.gov.in/other', postedAt: '2026-12-21T00:00:00.000Z',
    });
    const protectedFields = {
      officialSourceId: official.officialSourceId, officialSiteUrl: official.officialSiteUrl, postedAt: official.postedAt,
      startDate: sscFields.startDate, lastDate: sscFields.lastDate, examDate: sscFields.examDate,
      applyUrl: sscFields.applyUrl, notificationUrl: sscFields.notificationUrl, vacancies: 120,
    };
    for (const [first, second] of [[official, helper], [helper, official]]) {
      expect(aggregator.deduplicateJobs([first, second])).toEqual([expect.objectContaining(protectedFields)]);
      expect(aggregator.mergeSyncedJobs([first], [second], Date.now(), [first.id])).toEqual([
        expect.objectContaining({ ...protectedFields, id: first.id }),
      ]);
      const sameSource = { ...second, id: first.id, sourceUrl: first.sourceUrl };
      expect(aggregator.mergeSyncedJobs([first], [sameSource])).toEqual([expect.objectContaining(protectedFields)]);
    }
  });

  it('retains cached NCS postings when the government search returns its client shell', async () => {
    fixtureFetch();
    const cached = (await sync()).jobs.find(job => job.officialSourceId === 'official-ncs');
    expect(cached).toBeDefined();
    fixtureFetch({ [officialSources.ncs.url]: () => new Response(ncsShell) });

    const { jobs, portals } = await sync();

    expect(jobs.filter(job => job.officialSourceId === 'official-ncs')).toEqual([cached]);
    expect(portals.find(portal => portal.id === 'official-ncs')).toMatchObject({
      status: 'cached', fetchedCount: 1, error: 'NCS government listings unavailable in page HTML',
    });
  });

  it('deduplicates SSC official and helper listings and retains official application details', async () => {
    fixtureFetch({
      [helperUrl]: () => new Response(helperNotice),
      [officialSources.ssc.url]: () => Response.redirect(redirectedSscUrl),
      [redirectedSscUrl]: () => new Response(officialNotices.ssc),
    });

    const { jobs } = await sync();

    const matches = jobs.filter(job => job.category === 'SSC');
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      officialSourceId: 'official-ssc', vacancies: 120, startDate: sscFields.startDate,
      lastDate: sscFields.lastDate, status: sscFields.status,
      applyUrl: sscFields.applyUrl, notificationUrl: sscFields.notificationUrl,
    });
  });

  it('merges a fresh IBPS notice with a helper record and preserves its bookmark ID', async () => {
    const html = '<a href="/ibps-po/">IBPS Probationary Officers - 120 Vacancies</a>';
    const [helper] = aggregator.parseHtmlToJobs(html, 'FreeJobAlert', helperUrl);
    expect(helper).toMatchObject({ vacancies: 120, applyUrl: '' });
    Object.assign(helper, {
      enrichedAt: '2026-12-20T11:00:00Z', startDate: '2027-01-15', applyUrl: 'https://example.test/apply',
    });
    saved.jobs = [helper];
    saved.bookmarks = [helper.id];
    fixtureFetch();

    const { jobs } = await sync();

    const matches = jobs.filter(job => job.title.includes('IBPS Probationary Officers'));
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      id: helper.id, sourceUrl: helper.sourceUrl, officialSourceId: 'official-ibps', vacancies: 120,
      applyUrl: 'https://ibpsreg.ibps.in/crppo27/index.php', startDate: '2027-01-09', lastDate: '2027-01-29',
    });
    expect(saved.bookmarks).toEqual([helper.id]);
  });

  it('aborts a stalled official request, falls back to saved notices, and keeps other sources live', async () => {
    fixtureFetch();
    await sync();
    const cached = saved.portalCache?.['official-upsc'];
    expect(cached).toHaveLength(1);
    let signal: AbortSignal | null | undefined;
    fixtureFetch({
      [officialSources.upsc.url]: request => {
        signal = request?.signal;
        return new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => reject(signal?.reason), { once: true });
        });
      },
    });

    const pending = sync();
    await vi.advanceTimersByTimeAsync(5000);
    const { jobs, portals } = await pending;

    expect(signal?.aborted).toBe(true);
    expect(portals.find(portal => portal.id === 'official-upsc')).toMatchObject({
      status: 'cached', fetchedCount: 1, error: 'Portal request timed out',
    });
    expect(portals.find(portal => portal.id === 'official-ssc')).toMatchObject({ status: 'ok', fetchedCount: 1 });
    expect(jobs.find(job => job.officialSourceId === 'official-upsc')).toMatchObject({
      id: cached?.[0].id, startDate: '2027-01-05', status: 'upcoming',
    });
  });

  it('rejects off-host redirects before fetching them and keeps a helper listing available', async () => {
    const blocked = 'https://ncs.gov.in/job-listing/applying?id=420';
    const fetch = fixtureFetch({
      [officialSources.upsc.url]: () => Response.redirect(blocked),
      [officialSources.ncs.url]: () => new Response(ncsShell),
      [helperUrl]: () => new Response(helperNotice),
      [officialSources.ssc.url]: () => new Response(null, { status: 503 }),
    });

    const { jobs, portals } = await sync();

    expect(fetch.mock.calls.map(([url]) => String(url))).not.toContain(blocked);
    expect(fetch).toHaveBeenCalledWith(officialSources.upsc.url, expect.objectContaining({ redirect: 'manual' }));
    expect(portals.find(portal => portal.id === 'official-upsc')).toMatchObject({
      status: 'error', fetchedCount: 0, error: 'Invalid or unapproved portal redirect',
    });
    expect(portals.find(portal => portal.id === 'official-ncs')).toMatchObject({
      status: 'error', fetchedCount: 0, error: 'NCS government listings unavailable in page HTML',
    });
    expect(jobs.find(job => job.sourcePortal === 'FreeJobAlert')).toMatchObject({
      vacancies: 120, applyUrl: '', sourceUrl: 'https://www.freejobalert.com/ssc-cgl/',
    });
  });
});

describe('official URL validation', () => {
  it.each([
    'http://ssc.gov.in/apply/cgl',
    'https://ssc.gov.in.example.test/apply/cgl',
    'https://ssc.gov.in:8443/apply/cgl',
    'https://user@ssc.gov.in/apply/cgl',
    'https://127.0.0.1/apply/cgl',
    'javascript:void(0)',
  ])('rejects %s', async url => {
    const { approvedUrl, officialApplyLink } = await import('../services/officialSources.js');
    expect(approvedUrl(url, officialSources.ssc.url, officialSources.ssc.hosts)).toBeUndefined();
    expect(officialApplyLink(url, officialSources.ssc.url, officialSources.ssc)).toBeUndefined();
  });
});
