import { createHash } from 'node:crypto';
import * as cheerio from 'cheerio';
import type { JobPosting, PortalStatus, ExamCategory, JobLevel } from '../types.js';

const portals = [
  { id: 'free-job-alert-bihar', name: 'FreeJobAlert Bihar', url: 'https://www.freejobalert.com/bihar-government-jobs/' },
  { id: 'bpsc', name: 'BPSC', url: 'https://bpsc.bihar.gov.in/' },
  { id: 'bssc', name: 'BSSC', url: 'https://bssc.bihar.gov.in/NoticeBoard.htm' },
  { id: 'csbc', name: 'CSBC', url: 'https://csbc.bihar.gov.in/' },
  { id: 'bpssc', name: 'BPSSC', url: 'https://bpssc.bihar.gov.in/' },
  { id: 'btsc', name: 'BTSC', url: 'https://btsc.bihar.gov.in/' },
  { id: 'shsb', name: 'SHSB', url: 'https://shs.bihar.gov.in/' },
  { id: 'beltron', name: 'BELTRON', url: 'https://bsedc.bihar.gov.in/' },
  { id: 'sarkari-result', name: 'Sarkari Result', url: 'https://www.sarkariresult.com/latestjob.php' },
  { id: 'free-job-alert', name: 'FreeJobAlert', url: 'https://www.freejobalert.com/government-jobs/' },
  { id: 'rojgar-result', name: 'Rojgar Result', url: 'https://www.rojgarresult.com/' },
  { id: 'upsc', name: 'UPSC Latest', url: 'https://upsc.gov.in/whats-new' },
  { id: 'ssc', name: 'SSC Notices', url: 'https://ssc.gov.in/' },
];
const cache = new Map<string, JobPosting[]>();
const states: [RegExp, string][] = [
  [/\b(?:uttar pradesh|uppsc|upsssc|up police)\b/i, 'Uttar Pradesh'],
  [/\b(?:bihar|bpsc|bssc)\b/i, 'Bihar'], [/\b(?:rajasthan|rpsc|rssb|rsmssb)\b/i, 'Rajasthan'],
  [/\b(?:maharashtra|mpsc)\b/i, 'Maharashtra'], [/\b(?:madhya pradesh|mppsc|mpesb|mp police)\b/i, 'Madhya Pradesh'],
  [/\b(?:uttarakhand|ukpsc|uksssc)\b/i, 'Uttarakhand'], [/\b(?:jharkhand|jpsc|jssc)\b/i, 'Jharkhand'],
  [/\b(?:haryana|hpsc|hssc)\b/i, 'Haryana'], [/\b(?:punjab|ppsc|psssb)\b/i, 'Punjab'],
  [/\b(?:delhi|dsssb)\b/i, 'Delhi'], [/\b(?:west bengal|wbpsc)\b/i, 'West Bengal'],
  [/\b(?:odisha|opsc|ossc)\b/i, 'Odisha'], [/\b(?:gujarat|gpsc)\b/i, 'Gujarat'],
  [/\b(?:tamil nadu|tnpsc)\b/i, 'Tamil Nadu'], [/\b(?:telangana|tspsc|tgspsc)\b/i, 'Telangana'],
  [/\b(?:andhra pradesh|appsc)\b/i, 'Andhra Pradesh'], [/\b(?:karnataka|kpsc)\b/i, 'Karnataka'],
  [/\b(?:kerala)\b/i, 'Kerala'], [/\b(?:assam|apsc)\b/i, 'Assam'],
];
const categories: [RegExp, ExamCategory, string][] = [
  [/\b(?:court|judiciary|judicial)\b/i, 'Judiciary', 'Judiciary'],
  [/\b(?:stet|tre|tet|teacher|teaching|lecturer|kvs|nvs)\b/i, 'Teaching', 'Teaching'],
  [/\b(?:bssc|ssc|staff selection commission)\b/i, 'SSC', 'SSC'],
  [/\b(?:csbc|bpssc|police|constable|si|sub[ -]inspector|daroga|home guard)\b/i, 'Police', 'Police'],
  [/\b(?:bpsc|uppsc|mppsc|rpsc|mpsc|a edo|aedo|psc|civil services)\b/i, 'State PSC', 'State PSC'],
  [/\b(?:railway|railways|rrb|rrc)\b/i, 'Railways', 'Railways'],
  [/\b(?:ibps|sbi|rbi|bank(?:ing)?)\b/i, 'Banking', 'Banking'],
  [/\b(?:upsc|nda|cds|ias|union public service commission)\b/i, 'UPSC', 'UPSC'],
  [/\b(?:army|navy|air force|agniveer|defence|defense)\b/i, 'Defence', 'Defence'],
  [/\b(?:psu|ntpc|ongc|bhel|sail|recruitment|vacanc(?:y|ies)|posts?|jobs?)\b/i, 'PSU', 'Recruitment'],
];

export function parseHtmlToJobs(html: string, portalName: string, baseUrl: string): JobPosting[] {
  const $ = cheerio.load(html);
  const jobs: JobPosting[] = [];
  const bihar = /^(?:FreeJobAlert Bihar|BPSC|BSSC|CSBC|BPSSC|BTSC|SHSB|BELTRON)$/i.test(portalName);
  const selector = /freejobalert/i.test(portalName) ? 'table a[href], article a[href], main a[href], a[href]' : /^(?:BPSC|BSSC|CSBC|BPSSC|BTSC|SHSB|BELTRON)$/i.test(portalName) ? 'table a[href], li a[href], p a[href], a[href]' : 'a[href]';
  $(selector).each((_, element) => {
    const title = $(element).text().replace(/\s+/g, ' ').trim();
    const href = $(element).attr('href')?.trim();
    if (!href || title.length < 12 || /^(?:#|javascript:|mailto:|tel:)/i.test(href)) return;
    let url: URL;
    try { url = new URL(href, baseUrl); } catch { return; }
    if (!['http:', 'https:'].includes(url.protocol)) return;
    if ($(element).closest('nav, header, footer, [role="navigation"]').length) return;
    if (/\b(?:corrigendum|tender|menu|navigation|contact|about us)\b/i.test(title)) return;
    if (/^(?:sarkari result|exam pattern|interview results|latest notifications|govt jobs without exam|freejobalert\.com.*|all india govt jobs|(?:8th|10th|12th) pass govt jobs)$/i.test(title)) return;
    if (/^(?:\/|.*\/(?:sarkariresult|exam-pattern|interview-results|latest-notifications|government-jobs-without-exams|admit-card|syllabus|answer-key|cut-off)\/?)$/i.test(url.pathname)) return;
    if (!/\b(?:recruitment|examinations?|exams?|notifications?|notices?|advertisements?|vacanc(?:y|ies)|posts?|forms?|admit\s*cards?|results?)\b/i.test(title)) return;
    if (/^(?:admit\s*cards?\s*[|/]\s*results?|results?\s*[|/]\s*admit\s*cards?)$/i.test(title)) return;
    const categoryMatch = categories.find(([pattern]) => pattern.test(title));
    const portalCategory = /^(?:CSBC|BPSSC)$/i.test(portalName) ? categories[3] : /^BPSC$/i.test(portalName) ? categories[4] : /^BSSC$/i.test(portalName) ? categories[2] : /^(?:BTSC|SHSB|BELTRON)$/i.test(portalName) ? categories[9] : /upsc/i.test(portalName) ? categories[7] : /\bssc\b/i.test(portalName) ? categories[2] : undefined;
    // Generic portal navigation and unrelated news are not job postings.
    if (!categoryMatch && !portalCategory && !bihar) return;
    const match = portalCategory && /\bcivil services\b/i.test(title) ? portalCategory : categoryMatch ?? portalCategory ?? categories[9];
    const state = bihar ? 'Bihar' : states.find(([pattern]) => pattern.test(title))?.[1] ?? 'All India';
    const level: JobLevel = state === 'All India' ? 'national' : 'state';
    const vacancyMatch = title.match(/\b([\d,]+)\s*(?:posts?|vacanc(?:y|ies))\b/i);
    const vacancies = vacancyMatch ? Number(vacancyMatch[1].replace(/,/g, '')) : 0;
    const organization = match[2];
    const id = createHash('sha256').update(`${portalName}\0${url.href}\0${title}`).digest('hex').slice(0, 20);
    jobs.push({ id, title, organization, shortName: organization, level, state, category: match[1], vacancies,
      qualification: [], minAge: 0, maxAge: 0, feeGeneral: '', feeReserved: '', startDate: '', lastDate: '',
      examCenters: state === 'Bihar' ? ['Patna'] : [], postingLocations: [], status: /\badmit\s*cards?\b/i.test(title) ? 'admit_card' : /\bresults?\b/i.test(title) ? 'result' : 'unverified', applyUrl: url.href, notificationUrl: url.href,
      sourcePortal: portalName, sourceUrl: baseUrl, summary: '', selectionProcess: [], postedAt: '' });
  });
  const signal = (job: JobPosting) =>
    (/\b(?:recruitment|advertisements?|vacanc(?:y|ies)|posts?|forms?)\b/i.test(job.title) ? 4 : 0) +
    (/\b(?:notices?|notifications?)\b/i.test(job.title) ? 2 : 0) +
    (/\b20\d{2}\b/.test(job.title) ? 1 : 0);
  const unique = deduplicateJobs(jobs);
  return unique.length > 60 ? unique.sort((a, b) => signal(b) - signal(a)).slice(0, 60) : unique;
}

export function deduplicateJobs(jobs: JobPosting[]): JobPosting[] {
  const seen = new Set<string>();
  return jobs.filter(job => {
    const normalize = (value: string) => value.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
    const key = `${normalize(job.title)}\0${normalize(job.organization)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function getInitialPortalStatuses(): PortalStatus[] {
  return portals.map(portal => ({ ...portal, status: 'cached', fetchedCount: 0, lastSyncedAt: '' }));
}

export async function syncAllPortals(): Promise<{ jobs: JobPosting[]; portals: PortalStatus[] }> {
  const results = await Promise.all(portals.map(async portal => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    try {
      const response = await fetch(portal.url, { signal: controller.signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; BharatExamRadar/1.0; +https://bharat-exam-radar.local)' } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const jobs = parseHtmlToJobs(await response.text(), portal.name, response.url || portal.url);
      if (!jobs.length) throw new Error('No job listings found');
      cache.set(portal.id, jobs);
      return { jobs, status: { ...portal, status: 'ok' as const, fetchedCount: jobs.length, lastSyncedAt: new Date().toISOString() } };
    } catch (error) {
      const jobs = cache.get(portal.id) ?? [];
      return { jobs, status: { ...portal, status: jobs.length ? 'cached' as const : 'error' as const, fetchedCount: jobs.length, lastSyncedAt: '', error: error instanceof Error ? error.message : String(error) } };
    } finally { clearTimeout(timeout); }
  }));
  return { jobs: deduplicateJobs(results.flatMap(result => result.jobs)), portals: results.map(result => result.status) };
}
