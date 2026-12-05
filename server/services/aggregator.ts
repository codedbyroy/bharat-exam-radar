import { createHash } from 'node:crypto';
import * as cheerio from 'cheerio';
import { readStore, updateStore } from './store.js';
import type { JobPosting, PortalStatus, ExamCategory, JobLevel } from '../types.js';

const portals = [
  ...['maharashtra','up','delhi','rajasthan','mp'].map(state => ({id:`free-job-alert-${state}`,name:`FreeJobAlert ${state.toUpperCase()}`,url:`https://www.freejobalert.com/${state}-government-jobs/`})),
  {id:'free-job-alert-rss',name:'FreeJobAlert RSS',url:'https://www.freejobalert.com/feed/'},
  {id:'free-job-alert-trending',name:'FreeJobAlert Trending',url:'https://user.freejobalert.com/assets/trending.json'},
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
  [/\b(?:uttar pradesh|uppsc|upsssc|up police|upessc|up primary|up tgt|up pgt)\b/i, 'Uttar Pradesh'],
  [/\b(?:bihar|bpsc|bssc)\b/i, 'Bihar'], [/\b(?:rajasthan|rpsc|rssb|rsmssb)\b/i, 'Rajasthan'],
  [/\b(?:maharashtra|mpsc|mahadiscom|bmc)\b/i, 'Maharashtra'], [/\b(?:madhya pradesh|mppsc|mpesb|mp police)\b/i, 'Madhya Pradesh'],
  [/\b(?:uttarakhand|ukpsc|uksssc)\b/i, 'Uttarakhand'], [/\b(?:jharkhand|jpsc|jssc)\b/i, 'Jharkhand'],
  [/\b(?:haryana|hpsc|hssc)\b/i, 'Haryana'], [/\b(?:punjab|ppsc|psssb)\b/i, 'Punjab'],
  [/\b(?:delhi|dsssb)\b/i, 'Delhi'], [/\b(?:west bengal|wbpsc)\b/i, 'West Bengal'],
  [/\b(?:odisha|opsc|ossc)\b/i, 'Odisha'], [/\b(?:gujarat|gpsc)\b/i, 'Gujarat'],
  [/\b(?:tamil nadu|tnpsc)\b/i, 'Tamil Nadu'], [/\b(?:telangana|tspsc|tgspsc)\b/i, 'Telangana'],
  [/\b(?:andhra pradesh|appsc)\b/i, 'Andhra Pradesh'], [/\b(?:karnataka|kpsc)\b/i, 'Karnataka'],
  [/\b(?:kerala)\b/i, 'Kerala'], [/\b(?:assam|apsc)\b/i, 'Assam'],
];
const categories: [RegExp, ExamCategory, string][] = [
  [/\b(?:medical|health|shsb|anm|nurse|cho|aiims)\b/i, 'Medical', 'Medical'],
  [/\b(?:collectorate|pds|welfare|patwari|clerk|state govt)\b/i, 'State Govt', 'State Govt'],
  [/\b(?:court|judiciary|judicial)\b/i, 'Judiciary', 'Judiciary'],
  [/\b(?:stet|tre|tet|teacher|teaching|lecturer|kvs|nvs)\b/i, 'Teaching', 'Teaching'],
  [/\b(?:bssc|ssc|staff selection commission)\b/i, 'SSC', 'SSC'],
  [/\b(?:csbc|bpssc|police|constable|si|sub[ -]inspector|daroga|home guard)\b/i, 'Police', 'Police'],
  [/\b(?:bpsc|uppsc|mppsc|rpsc|mpsc|a edo|aedo|psc|civil services)\b/i, 'State PSC', 'State PSC'],
  [/\b(?:railway|railways|rrb|rrc)\b/i, 'Railways', 'Railways'],
  [/\b(?:ibps|sbi|rbi|bank(?:ing)?)\b/i, 'Banking', 'Banking'],
  [/\b(?:upsc|nda|cds|ias|union public service commission)\b/i, 'UPSC', 'UPSC'],
  [/\b(?:army|navy|air force|agniveer|defence|defense)\b/i, 'Defence', 'Defence'],
  [/\b(?:psu|ntpc|ongc|bhel|sail|engineering|power|oil|tech|isro|drdo)\b/i, 'PSU', 'Recruitment'],
];

const day = 86400000;

function parseDate(value: string): string {
  const match = value.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/);
  if (!match) return '';
  const [, d, m, y] = match;
  const iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : '';
}

function daysLeft(date: string): number | undefined {
  if (!date || Number.isNaN(Date.parse(date))) return undefined;
  return Math.round((Date.parse(date) - Date.parse(new Date().toISOString().slice(0, 10))) / day);
}

function updateStatus(job: JobPosting): void {
  if (job.status === 'result' || job.status === 'admit_card') return;
  const days = daysLeft(job.lastDate);
  if (days !== undefined) job.status = days < 0 ? 'unverified' : days <= 7 ? 'closing_soon' : 'active';
}

function expired(job: JobPosting): boolean {
  const days = daysLeft(job.lastDate);
  return job.status !== 'result' && job.status !== 'admit_card' && days !== undefined && days < -30;
}

export function cleanTitle(value: string): string {
  let title = value.replace(/last date\s*:\s*\d{1,2}[/-]\d{1,2}[/-]\d{4}/ig, '')
    .replace(/([Pp]osts?)(?=[A-Z])/g, '$1 ').replace(/(20\d{2})(?=[A-Z])/g, '$1 ')
    .replace(/\s+/g, ' ').trim();
  const words = title.split(' ');
  for (let i = 3; i < words.length; i++) {
    const prefix = words.slice(0, Math.min(3, words.length - i)).join(' ').toLowerCase();
    if (prefix && words.slice(i, i + prefix.split(' ').length).join(' ').toLowerCase() === prefix) {
      title = words.slice(0, i).join(' ').replace(/[\s,;|–—-]+$/, '');
      break;
    }
  }
  return title;
}

export function parseHtmlToJobs(html: string, portalName: string, baseUrl: string): JobPosting[] {
  const $ = cheerio.load(html);
  const jobs: JobPosting[] = [];
  const bihar = /^(?:FreeJobAlert Bihar|BPSC|BSSC|CSBC|BPSSC|BTSC|SHSB|BELTRON)$/i.test(portalName);
  const selector = /freejobalert/i.test(portalName) ? 'table a[href], article a[href], main a[href], a[href]' : /^(?:BPSC|BSSC|CSBC|BPSSC|BTSC|SHSB|BELTRON)$/i.test(portalName) ? 'table a[href], li a[href], p a[href], a[href]' : 'a[href]';
  $(selector).each((_, element) => {
    const rawTitle = $(element).text().replace(/\s+/g, ' ').trim();
    const lastDate = parseDate(rawTitle.match(/last date\s*:\s*\d{1,2}[/-]\d{1,2}[/-]\d{4}/i)?.[0] ?? '');
    const title = cleanTitle(rawTitle);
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
    const portalCategory = /^(?:CSBC|BPSSC)$/i.test(portalName) ? categories.find(c => c[1] === 'Police')! : /^BPSC$/i.test(portalName) ? categories.find(c => c[1] === 'State PSC')! : /^BSSC$/i.test(portalName) ? categories.find(c => c[1] === 'SSC')! : /^(?:BTSC|SHSB|BELTRON)$/i.test(portalName) ? categories.find(c => c[1] === 'State Govt')! : /upsc/i.test(portalName) ? categories.find(c => c[1] === 'UPSC')! : /\bssc\b/i.test(portalName) ? categories.find(c => c[1] === 'SSC')! : undefined;
    // Generic portal navigation and unrelated news are not job postings.

    const match = portalCategory && /\bcivil services\b/i.test(title) ? portalCategory : categoryMatch ?? portalCategory ?? categories.find(c => c[1] === 'State Govt')!;
    const national = /\b(?:upsc|ssc|ibps|sbi|rbi|rrb|railway|crpf|bsf|cisf|itbp|nda|cds|agniveer|army|navy|air force|isro|drdo|neet|gate|supreme court|all india|central)\b/i.test(title);
    const hubState: Record<string,string> = {UP:'Uttar Pradesh', MAHARASHTRA:'Maharashtra', MH:'Maharashtra', RAJASTHAN:'Rajasthan', DELHI:'Delhi', MP:'Madhya Pradesh', WB:'West Bengal', TN:'Tamil Nadu'};
    const slug = new URL(baseUrl).pathname.match(/^\/(maharashtra|mh|up|mp|rajasthan|delhi|wb|tn)-government-jobs\/?$/i)?.[1].toUpperCase();
    const state = national ? 'All India' : states.find(([pattern]) => pattern.test(title))?.[1] ?? (bihar ? 'Bihar' : hubState[slug ?? portalName.replace(/^FreeJobAlert\s+/i,'').toUpperCase()] ?? 'All India');
    const level: JobLevel = state === 'All India' ? 'national' : 'state';
    const vacancyMatch = title.match(/\b([\d,]+)\s*(?:posts?|vacanc(?:y|ies))\b/i);
    const vacancies = vacancyMatch ? Number(vacancyMatch[1].replace(/,/g, '')) : 0;
    const organization = match[2];
    const id = createHash('sha256').update(`${portalName}\0${url.href}\0${title}`).digest('hex').slice(0, 20);
    jobs.push({ id, title, organization, shortName: organization, level, state, category: match[1], vacancies,
      qualification: [], minAge: 0, maxAge: 0, feeGeneral: '', feeReserved: '', startDate: '', lastDate,
      examCenters: ({'All India':['Delhi NCR','Patna','Lucknow','Jaipur','Mumbai','Bengaluru','Chennai','Kolkata','Hyderabad','Bhopal','Chandigarh','Guwahati'],Bihar:['Patna','Gaya','Muzaffarpur'],'Uttar Pradesh':['Lucknow','Prayagraj','Kanpur'],Maharashtra:['Mumbai','Pune','Nagpur'],Rajasthan:['Jaipur','Jodhpur'],Delhi:['Delhi NCR'],'Madhya Pradesh':['Bhopal','Indore']} as Record<string,string[]>)[state] ?? [], postingLocations: [], status: /\b(?:answer key|admit card|hall ticket|pet|pst)\b/i.test(title) ? 'admit_card' : /\b(?:result|results|merit list|eligible list|cut off)\b/i.test(title) ? 'result' : 'unverified', applyUrl: url.href, notificationUrl: url.href,
      sourcePortal: portalName, sourceUrl: url.href, summary: '', selectionProcess: [], postedAt: new Date(Date.now() - jobs.length).toISOString() });
    updateStatus(jobs[jobs.length - 1]);
    if (expired(jobs[jobs.length - 1])) jobs.pop();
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
    const normalize = (value: string) => value.toLowerCase().normalize('NFKC').replace(/(?:-\s*\d[\d,]*\s*vacanc(?:y|ies)|online form\s*20\d{2}|vacancy\s*20\d{2})/gi,'').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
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
  const saved = await readStore();
  const results = await Promise.all(portals.map(async portal => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    try {
      const response = await fetch(portal.url, { signal: controller.signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; BharatExamRadar/1.0; +https://bharat-exam-radar.local)' } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = await response.text();
      let jobs: JobPosting[];
      if (portal.id === 'free-job-alert-rss') {
        const xml = cheerio.load(body, { xmlMode: true });
        jobs = xml('item').toArray().flatMap((item, index) => {
          const title = xml(item).find('title').first().text();
          const link = xml(item).find('link').first().text();
          const date = xml(item).find('pubDate').first().text();
          const anchor = cheerio.load('<a></a>'); anchor('a').attr('href',link).text(title);
          return parseHtmlToJobs(anchor.html(), portal.name, portal.url).map(job => ({...job, postedAt: date && !isNaN(Date.parse(date)) ? new Date(date).toISOString() : new Date(Date.now() - index).toISOString()}));
        });
      } else if (portal.id === 'free-job-alert-trending') {
        const data: unknown = JSON.parse(body);
        const links: { title: string; url: string }[] = [];
        const visit = (item: unknown): void => {
          if (Array.isArray(item)) return item.forEach(visit);
          if (!item || typeof item !== 'object') return;
          const record = item as Record<string, unknown>;
          const title = record.t ?? record.title ?? record.name; const url = record.u ?? record.url ?? record.link;
          if (typeof title === 'string' && typeof url === 'string') links.push({title,url});
          Object.values(record).forEach(value => { if (typeof value === 'object') visit(value); });
        }; visit(data);
        const markup = cheerio.load('<main></main>');
        links.forEach(link => markup('main').append(markup('<a></a>').attr('href',link.url).text(link.title)));
        jobs = parseHtmlToJobs(markup.html(), portal.name, portal.url);
      } else jobs = parseHtmlToJobs(body, portal.name, response.url || portal.url);
      if (!jobs.length) throw new Error('No job listings found');
      cache.set(portal.id, jobs);
      return { jobs, status: { ...portal, status: 'ok' as const, fetchedCount: jobs.length, lastSyncedAt: new Date().toISOString() } };
    } catch (error) {
      const jobs = cache.get(portal.id) ?? saved.portalCache?.[portal.id] ?? [];
      return { jobs, status: { ...portal, status: jobs.length ? 'cached' as const : 'error' as const, fetchedCount: jobs.length, lastSyncedAt: '', error: error instanceof Error ? error.message : String(error) } };
    } finally { clearTimeout(timeout); }
  }));
  await updateStore(store => { store.portalCache = Object.fromEntries(results.map((result,i) => [portals[i].id,result.jobs])); });
  const jobs = deduplicateJobs(results.flatMap(result => result.jobs));
  const targets = jobs.filter(job => /(^|\.)(freejobalert\.com|sarkariresult\.com)$/i.test(new URL(job.sourceUrl).hostname)).slice(0,20);
  for (let i=0;i<targets.length;i+=5) await Promise.allSettled(targets.slice(i,i+5).map(async job => Object.assign(job, await enrichJobDetail(job))));
  return { jobs: jobs.filter(job => !expired(job)), portals: results.map(result => result.status) };
}

export async function enrichJobDetail(job: JobPosting): Promise<JobPosting> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const url = new URL(job.sourceUrl);
    if (!/(^|\.)(freejobalert\.com|sarkariresult\.com)$/i.test(url.hostname)) return job;
    const response = await fetch(url, { signal: controller.signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; BharatExamRadar/1.0; +https://bharat-exam-radar.local)', Accept: 'text/html' } });
    if (!response.ok) return job;
    const $ = cheerio.load(await response.text());
    const enriched: JobPosting = { ...job };
    $('script[type="application/ld+json"]').each((_, el) => {
      try {
        const visit = (item: any): void => {
          if (Array.isArray(item)) return item.forEach(visit);
          if (!item || typeof item !== 'object') return;
          if (['NewsArticle', 'JobPosting'].some(type => [item['@type']].flat().includes(type))) {
            if (item.datePublished && !isNaN(Date.parse(item.datePublished))) enriched.postedAt = new Date(item.datePublished).toISOString();
            const summary = item.description ?? item.summary;
            if (typeof summary === 'string') enriched.summary = cheerio.load(summary).text().trim();
            const org = typeof item.hiringOrganization === 'string' ? item.hiringOrganization : item.hiringOrganization?.name;
            if (typeof org === 'string' && org.trim()) enriched.organization = org.trim();
          }
          if (item['@graph']) visit(item['@graph']);
        };
        visit(JSON.parse($(el).html() || '{}'));
      } catch { /* Ignore malformed structured data. */ }
    });
    const text = (element: any) => $(element).text().replace(/\s+/g, ' ').trim();
    const dateRows: {label:string; date:string}[] = [];
    const vacancyRows: {label:string; value:string}[] = [];
    const feeRows: {label:string; value:string}[] = [];
    const addPair = (pair: {label:string; value:string}, context: string) => {
      const {label, value} = pair;
      if (!value) return;
      if (/^(?:advertisement|advt)\s*(?:no|number)/i.test(label)) enriched.advtNo = value;
      if (/salary|pay scale/i.test(label)) enriched.salary = value;
      if (/apply mode|mode of application/i.test(label)) enriched.applyMode = value;
      if (/selection process/i.test(label)) enriched.selectionProcess = value.split(/\s*(?:,|;|→)\s*/).filter(Boolean);
      if (/important dates/i.test(context) && parseDate(value)) dateRows.push({label, date: parseDate(value)});
      if ((/vacancy details/i.test(context) || /total vacanc/i.test(label)) && /\d/.test(value) && !/date|fee/i.test(label)) vacancyRows.push(pair);
      if (/application fee/i.test(context) && /\d|nil|free/i.test(value) && !/date/i.test(label)) feeRows.push(pair);
    };
    $('table').each((_, table) => {
      const tableText = text(table);
      let section = text($(table).prevAll('h2, h3, h4, strong').first());
      $(table).find('tr').each((_, row) => {
        const cells = $(row).children('th,td').toArray().map(text).filter(Boolean);
        if (!cells.length) return;
        const heading = cells.join(' ');
        if (/important dates|vacancy details|application fee|selection process|age limit|qualification|important links/i.test(heading)) {
          section = heading;
        }
        const context = section || tableText;
        const pairs = cells.length >= 2 ? [{ label: cells[0], value: cells.slice(1).join(' ') }] : $(row).find('li').toArray().map(li => {
          const value = text(li); const parts = value.split(/\s*:\s*/); return { label: parts.shift() || '', value: parts.join(': ') };
        });
        for (const pair of pairs) addPair(pair, context);
      });
    });
    $('h2, h3, h4, strong').not('table *').each((_, heading) => {
      const section = text(heading);
      if (!/important dates|vacancy details|application fee|selection process/i.test(section)) return;
      $(heading).nextUntil('h2, h3, h4, strong').filter('ul, ol').each((_, list) => {
        const items = $(list).children('li').toArray().map(text).filter(Boolean);
        if (/selection process/i.test(section) && items.length) enriched.selectionProcess = items;
        for (const item of items) {
          const [label, ...value] = item.split(/\s*:\s*/);
          addPair({ label, value: value.join(': ') }, section);
        }
      });
    });
    if (dateRows.length) {
      enriched.importantDates = dateRows;
      enriched.lastDate = dateRows.find(row => /last|closing|end/i.test(row.label))?.date || enriched.lastDate;
      enriched.startDate = dateRows.find(row => /start|begin|opening/i.test(row.label))?.date || enriched.startDate;
    }
    const pageText = $('article, main').length ? text($('article, main').first()) : text($('body'));
    enriched.lastDate ||= parseDate(pageText.match(/last date\s*:\s*\d{1,2}[/-]\d{1,2}[/-]\d{4}/i)?.[0] ?? '');
    if (vacancyRows.length) {
      enriched.vacancyBreakdown = vacancyRows;
      const total = vacancyRows.find(row => /total/i.test(row.label));
      if (total) enriched.vacancies = Number(total.value.match(/[\d,]+/)?.[0].replace(/,/g, '') || 0);
    }
    if (!enriched.vacancies) {
      const count = job.title.match(/\b(\d{2,5})\s+(?!posts?\b|vacanc(?:y|ies)\b|recruitment\b|exam\b|notification\b|online\b|form\b)[a-z][a-z-]*\b/i)?.[1];
      if (count && !/^20\d{2}$/.test(count)) enriched.vacancies = Number(count);
    }
    if (feeRows.length) {
      enriched.fees = feeRows;
      enriched.feeGeneral = feeRows.find(row => /general|gen\b|ur\b/i.test(row.label))?.value || enriched.feeGeneral;
      enriched.feeReserved = feeRows.find(row => /sc|st|reserved/i.test(row.label))?.value || enriched.feeReserved;
    }
    const age = pageText.match(/(\d{1,2})\s*(?:-|–|to)\s*(\d{1,2})\s*years/i);
    const min = pageText.match(/minimum age\s*:?\s*(\d{1,2})/i);
    const max = pageText.match(/maximum age\s*:?\s*(\d{1,2})/i);
    if (age || min) enriched.minAge = Number(age?.[1] ?? min?.[1]);
    if (age || max) enriched.maxAge = Number(age?.[2] ?? max?.[1]);
    const qualifications = (['10th','12th','Graduate','Post-Graduate','B.Tech','Diploma'] as const).filter(q => new RegExp(q.replace('.', '\\.'), 'i').test(pageText));
    if (qualifications.length) enriched.qualification = qualifications;
    for (const [pattern, key] of [[/advertisement (?:no|number)\.?\s*:\s*([^|\n]+)/i, 'advtNo'], [/salary\s*:\s*([^|\n]+)/i, 'salary'], [/apply mode\s*:\s*([^|\n]+)/i, 'applyMode']] as const) {
      const match = pageText.match(pattern); if (match) enriched[key] = match[1].trim();
    }
    $('table').each((_, table) => {
      if (!/selection process/i.test(text(table))) return;
      const steps = $(table).find('li').toArray().map(text).filter(Boolean);
      if (steps.length) enriched.selectionProcess = steps;
    });
    $('article a[href], main a[href], body a[href]').each((_, el) => {
        const label = `${text(el)} ${text($(el).closest('tr'))}`;
        try {
          const link = new URL($(el).attr('href')!, url);
          if (!/^https?:$/.test(link.protocol) || /(^|\.)(freejobalert\.com|sarkariresult\.com|facebook\.com|twitter\.com|whatsapp\.com|telegram\.me|t\.me)$/i.test(link.hostname)) return;
          if (/apply online/i.test(label)) enriched.applyUrl = link.href;
          else if (/notification|official pdf|advertisement/i.test(label) || /\.pdf(?:$|[?#])/i.test(link.href)) enriched.notificationUrl = link.href;
        } catch { /* Ignore invalid links. */ }
    });
    updateStatus(enriched);
    return enriched;
  } catch { return job; } finally { clearTimeout(timeout); }
}
