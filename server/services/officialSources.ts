import * as cheerio from 'cheerio';
import { officialSources } from '../data/recruitmentSources.js';
import type { ExamCategory } from '../types.js';

export type OfficialSource = typeof officialSources[keyof typeof officialSources];
export interface OfficialNotice {
  title: string;
  organization?: string;
  category?: ExamCategory;
  sourceUrl?: string;
  notificationUrl?: string;
  applyUrl?: string;
  posted?: string;
  start?: string;
  end?: string;
  exam?: string;
  vacancies?: number;
  advtNo?: string;
}

const upscApplyHosts = ['upsconline.nic.in', 'www.upsconline.nic.in'];
const ibpsRegistrationHosts = ['ibpsreg.ibps.in'];
const railwayApplyHosts = ['rrbapply.gov.in', 'www.rrbapply.gov.in'];
const recruitingHosts = [...upscApplyHosts, ...ibpsRegistrationHosts, ...railwayApplyHosts,
  ...Object.values(officialSources).flatMap(source => source.hosts),
  'ssc.nic.in', 'bpsc.bihar.gov.in', 'www.bpsc.bih.nic.in', 'onlinebpsc.bihar.gov.in',
  'uppsc.up.nic.in', 'rrb.indianrailways.gov.in', 'ctet.nic.in', 'examinationservices.nic.in',
  'sbi.co.in', 'www.sbi.co.in', 'rbi.org.in', 'www.rbi.org.in', 'opportunities.rbi.org.in',
  'www.joinindianarmy.nic.in', 'www.joinindiannavy.gov.in', 'www.isro.gov.in', 'www.drdo.gov.in',
  'aiimsexams.ac.in', 'www.aiimsexams.ac.in', 'www.nabard.org', 'pesb.gov.in'];

export function approvedUrl(raw: string | undefined, base: string | URL, hosts: readonly string[]): URL | undefined {
  const value = raw?.trim();
  if (!value || /^[#]/.test(value) || /[\\\x00-\x20\x7f]/.test(value) || /^(?:[a-z]+:)?\/\/[^/?#]*@/i.test(value)) return;
  try {
    const url = new URL(value, base);
    // Exact names also exclude all literal IPs and localhost, including alternate IP encodings.
    if (url.protocol === 'https:' && !url.port && !url.username && !url.password && hosts.includes(url.hostname)) return url;
  } catch { /* Ignore invalid URLs. */ }
}

export const recruitingUrl = (raw: string | undefined, base: string | URL): URL | undefined =>
  approvedUrl(raw, base, recruitingHosts);

const pdf = (url: URL): boolean => /\.pdf$/i.test(url.pathname);
const nonApplication = /(?:^|[/_-])(?:admit[-_]?card|call[-_]?letter|result|print|answer[-_]?key|corrigendum|tender|redirect)(?:$|[/_.-])/i;
export function officialApplyLink(raw: string | undefined, base: string | URL, source?: OfficialSource): URL | undefined {
  const url = recruitingUrl(raw, base);
  if (!url || pdf(url) || nonApplication.test(url.pathname)) return;
  // Explicit application labels establish context. Provider paths exclude home, notice and help pages.
  const { hostname, pathname } = url;
  const upsc = upscApplyHosts.includes(hostname);
  const ssc = officialSources.ssc.hosts.some(host => host === hostname) || hostname === 'ssc.nic.in';
  const ibps = ibpsRegistrationHosts.includes(hostname);
  const ncs = officialSources.ncs.hosts.some(host => host === hostname);
  if (source?.id === officialSources.upsc.id && !upsc || source?.id === officialSources.ssc.id && !ssc || source?.id === officialSources.ibps.id && !ibps) return;
  if (upsc) return pathname === '/' || /^\/(?:candidate|examinations?|apply|ora)(?:\/|$)/i.test(pathname) ? url : undefined;
  if (ssc) return /^\/(?:candidate-portal\/)?(?:apply|application)(?:\/|$)/i.test(pathname) ? url : undefined;
  if (ibps) return /^\/[a-z0-9_-]+\d{2}[a-z0-9_-]*\/(?:index\.php|register\.php)?$/i.test(pathname) ? url : undefined;
  if (ncs) return /^\/job-listing\/applying\/?$/.test(pathname) && /^\d+$/.test(url.searchParams.get('id') ?? '') ? url : undefined;
  if (railwayApplyHosts.includes(hostname) && pathname === '/') return url;
  if (/\b(?:apply|application|registration|recruitment|applyonline|register)\b/i.test(pathname)) return url;
}

const text = (value: string): string => value.replace(/\s+/g, ' ').trim();
const linkText = ($: cheerio.CheerioAPI, link: CheerioSelection): string =>
  text(link.contents().toArray().map(node => $(node).text()).join(' '));
const applicationLabel = /\b(?:apply(?:\s+(?:online|now))?|(?:online\s+)?registration(?:\s+link)?|online application(?:\s+(?:form|link))?)\b/i;
const referenceLabel = /\b(?:notification|advertisement|notice|download|view|details)\b/i;
const administrative = /\b(?:corrigendum|addendum|tentative|time ?table|calendar|exam(?:ination)? schedule|shortlist(?:ed|ing)?|option.cum.preference|answer key|admit card|admission certificate|marks|result|skill test|call letter|city of exam|tender)\b/i;

type CheerioSelection = ReturnType<cheerio.CheerioAPI>;
const isApplicationAnchor = (link: CheerioSelection) => applicationLabel.test(text(link.text()) + ' ' + (link.attr('aria-label') ?? ''));

function applyAnchor($: cheerio.CheerioAPI, selector: CheerioSelection, base: string, source: OfficialSource, matches?: (url: URL) => boolean): string | undefined {
  return selector.find('a[href]').toArray().flatMap(anchor => {
    const link = $(anchor);
    if (!isApplicationAnchor(link)) return [];
    const url = officialApplyLink(link.attr('href'), base, source);
    return url && (!matches || matches(url)) ? [url.href] : [];
  })[0];
}

function noticeAnchor($: cheerio.CheerioAPI, anchors: CheerioSelection, base: string, hosts: readonly string[]): string | undefined {
  return anchors.toArray().map(anchor => {
    const url = approvedUrl($(anchor).attr('href'), base, hosts);
    const label = text($(anchor).text());
    if (url && (pdf(url) || (referenceLabel.test(label) && !applicationLabel.test(label))) &&
        url.pathname !== '/' && url.href !== base) return url.href;
  }).find(Boolean);
}

// The active index renders cards and a table for the same detail pages.
function upscNotices($: cheerio.CheerioAPI, base: string): OfficialNotice[] {
  const notices = new Map<string, OfficialNotice>();
  $('a[href]').each((_, anchor) => {
    const link = $(anchor);
    const url = approvedUrl(link.attr('href'), base, officialSources.upsc.hosts);
    if (!url || !/^\/active-examinations\/[^/]+\/?$/.test(url.pathname)) return;
    const cells = link.closest('tr').children('td');
    const value = linkText($, link);
    const title = text(cells.eq(0).text() || link.find('h2, h3, h4').first().text() ||
      value.split(/Examination Notice No\.|Date of Commencement of Examination/i)[0]);
    const end = text(cells.eq(3).text() || value.match(/Last date for submission of Application\s*:?\s*(.+)/i)?.[1] || '');
    const exam = text(cells.eq(2).text() || value.match(/Date of Commencement of Examination\s*:?\s*(.*?)(?=Last date for submission|$)/i)?.[1] || '');
    if (!title || administrative.test(title) || !end || /^(?:N\/?A|[-–—])$/i.test(end)) return;
    const advtNo = text(cells.eq(1).text() || value.match(/Examination Notice No\.\s*:?\s*([\w/-]+)/i)?.[1] || '');
    const key = url.pathname.replace(/\/$/, '');
    if (!notices.has(key)) notices.set(key, { title, organization: 'UPSC', end, exam, sourceUrl: url.href,
      advtNo: /\d/.test(advtNo) ? advtNo : undefined });
  });
  return [...notices.values()];
}

export function upscNoticeDetails($: cheerio.CheerioAPI, base: string): Partial<OfficialNotice> {
  const field = (label: string) => {
    const heading = $('body *').filter((_, node) => text($(node).text()) === label).last();
    return text(heading.next().text() || heading.parent().next().text()) || undefined;
  };
  const posted = field('Date of Notification');
  const end = field('Last date for submission of Application');
  const exam = field('Date of Commencement of Examination');
  const sectionHeading = $('h2, h3, h4').filter((_, node) => text($(node).text()) === 'Download Notification').first();
  const download = sectionHeading.parents().filter((_, node) => $(node).find('a[href]').length > 0).first();
  const applyUrl = applyAnchor($, download, base, officialSources.upsc);
  return {
    ...(posted && { posted, ...(applyUrl && { start: posted }) }),
    ...(end && { end }),
    ...(exam && { exam }),
    notificationUrl: noticeAnchor($, download.find('a[href]'), base, officialSources.upsc.hosts) || (sectionHeading.length ? base : undefined),
    applyUrl,
  };
}

// The SSC SPA exposes PDF attachments in notice cards (or table rows when rendered).
// Require the notice-board attachment path and a local title/date, so navigation and
// the separately rendered examination calendar cannot become recruitment notices.
function sscNotices($: cheerio.CheerioAPI, base: string): OfficialNotice[] {
  return $('a[href]').toArray().flatMap(anchor => {
    const notificationUrl = approvedUrl($(anchor).attr('href'), base, officialSources.ssc.hosts);
    if (!notificationUrl || !/^\/api\/attachment\/uploads\/masterData\/Notice-?Boards\//i.test(notificationUrl.pathname) || !pdf(notificationUrl)) return [];
    const row = $(anchor).closest('tr, li, article, .notice-card');
    const cells = row.children('td');
    const title = text(cells.eq(1).text() || row.find('h2, h3, h4, .notice-title').first().text());
    const posted = text(cells.eq(0).text() || row.find('time, .notice-date').first().text()).replace(/^new\s+/i, '');
    if (!title || !posted || administrative.test(title) || !/\b(?:examination|recruitment|selection posts|vacanc(?:y|ies)|advertisement)\b/i.test(title)) return [];
    return [{ title, organization: 'SSC', category: 'SSC', posted, sourceUrl: notificationUrl.href,
      notificationUrl: notificationUrl.href, applyUrl: applyAnchor($, row, base, officialSources.ssc),
      start: text(row.find('[data-application-start]').first().text()), end: text(row.find('[data-application-close]').first().text()),
      exam: text(row.find('[data-exam-date]').first().text()) }];
  });
}

// IBPS wraps the organization/details/start/end row in the third-party employer's
// IBPS registration link. The project slug identifies the form without opening it.
function ibpsNotices($: cheerio.CheerioAPI, base: string): OfficialNotice[] {
  return $('a[href]').toArray().flatMap(anchor => {
    const applyUrl = officialApplyLink($(anchor).attr('href'), base, officialSources.ibps)?.href;
    if (!applyUrl || $(anchor).closest('nav, header, footer').length) return [];
    const link = $(anchor);
    const value = linkText($, link);
    const dates = [...value.matchAll(/\b\d{1,2}-[a-z]{3}-\d{4}\b/gi)];
    if (dates.length !== 2) return [];
    const title = value.slice(0, dates[0].index).trim();
    if (!title || /\b(?:promotion|call letter|mock test|result)\b/i.test(title)) return [];
    const firstColumn = text(link.children().first().text());
    const organization = firstColumn && firstColumn !== title && title.startsWith(firstColumn) ? firstColumn : undefined;
    const employer = organization || title.match(/^(.*?)(?=\s+(?:recruitment|direct recruitment|lateral recruitment)\b)/i)?.[1] || title.split(' ')[0];
    const bank = /\b(?:sbi|rbi|psb|sidbi|nabard|ippb|pnb|bank)\b/i.test(employer);
    const commonBankRecruitment = /^IBPS\b/i.test(employer) && /\b(?:CRP|probationary officers?|specialist officers?|customer service associates?|clerks?|RRBs?)\b/i.test(title);
    return [{ title, organization: organization || (employer === 'IBPS' ? undefined : employer),
      category: bank || commonBankRecruitment ? 'Banking' : undefined,
      start: dates[0][0], end: dates[1][0], applyUrl, sourceUrl: applyUrl }];
  });
}

// NCS links government search results to the job-specific applying route. Use only
// populated cards with a title and employer. A client-only shell or login page is empty.
function ncsNotices($: cheerio.CheerioAPI, base: string): OfficialNotice[] {
  if (new URL(base).searchParams.get('isGovernmentJob') !== 'true') return [];
  const seenCards = new Set<CheerioSelection[0]>();
  return $('a[href]').toArray().flatMap(anchor => {
    const card = $(anchor).closest('article, li, .job-card');
    if (!card.length || seenCards.has(card[0])) return [];
    seenCards.add(card[0]);
    const title = text(card.find('h2, h3, h4, h5').first().text());
    const contents = text(card.text());
    const organization = text(card.find('.company-name, [itemprop="hiringOrganization"]').first().text() ||
      contents.match(/(?:Company|Organi[sz]ation) Name\s*:\s*(.*?)(?=\s*(?:Job Id|Salary|Number of Openings|Posted on|Last date to apply|$))/i)?.[1] || '');
    if (!title || !organization || /^n\/a$/i.test(title) || administrative.test(title)) return [];
    const jobLinks = card.find('a[href]').toArray().flatMap(candidate => {
      const link = $(candidate);
      const url = approvedUrl(link.attr('href'), base, officialSources.ncs.hosts);
      return url && officialApplyLink(url.href, base, officialSources.ncs) ? [{ link, url }] : [];
    });
    const sourceUrl = (jobLinks.find(({ link }) => !isApplicationAnchor(link)) ?? jobLinks[0])?.url;
    if (!sourceUrl) return [];
    const dateAfter = (label: RegExp) => contents.split(label)[1]?.match(/^\s*:?\s*(\d{1,2}\/\d{1,2}\/\d{4})/)?.[1];
    const openings = contents.match(/Number of Openings\s*:\s*(\d[\d,]*)/i)?.[1];
    const jobId = sourceUrl.searchParams.get('id');
    const applyUrl = applyAnchor($, card, base, officialSources.ncs, url =>
      !officialSources.ncs.hosts.some(host => host === url.hostname) || url.searchParams.get('id') === jobId);
    return [{ title, organization, sourceUrl: sourceUrl.href, applyUrl,
      posted: dateAfter(/Posted on/i), start: dateAfter(/Application start date/i), end: dateAfter(/Last date to apply/i),
      vacancies: openings ? Number(openings.replace(/,/g, '')) : undefined }];
  });
}

// Employment News's Job Highlights table often has plain text rows. A digest row
// may link to a notice or an application, but its issue page is never an application.
function employmentNewsNotices($: cheerio.CheerioAPI, base: string): OfficialNotice[] {
  return $('table').toArray().flatMap(table => {
    const header = text($(table).find('tr').first().text());
    if (!/organi[sz]ation/i.test(header) || !/method of appointment/i.test(header) || !/last date/i.test(header)) return [];
    return $(table).find('tr').toArray().flatMap(row => {
      const cells = $(row).children('td');
      const organization = text(cells.eq(0).text());
      const post = text(cells.eq(1).text());
      const end = text(cells.eq(3).text());
      if (!organization || !post || !end || !/recruitment|deputation/i.test(cells.eq(2).text())) return [];
      const notificationUrl = noticeAnchor($, cells.eq(1).find('a[href]'), base, recruitingHosts);
      return [{ title: `${organization} ${post} Recruitment`, organization, end, notificationUrl,
        sourceUrl: notificationUrl, applyUrl: applyAnchor($, $(row), base, officialSources.employmentNews) }];
    });
  });
}

export const officialAdapters = {
  [officialSources.upsc.id]: { source: officialSources.upsc, parse: upscNotices },
  [officialSources.ssc.id]: { source: officialSources.ssc, parse: sscNotices },
  [officialSources.ibps.id]: { source: officialSources.ibps, parse: ibpsNotices },
  [officialSources.ncs.id]: { source: officialSources.ncs, parse: ncsNotices },
  [officialSources.employmentNews.id]: { source: officialSources.employmentNews, parse: employmentNewsNotices },
};

export function officialAdapter(id: string): typeof officialAdapters[keyof typeof officialAdapters] | undefined {
  return Object.hasOwn(officialAdapters, id) ? officialAdapters[id as keyof typeof officialAdapters] : undefined;
}
