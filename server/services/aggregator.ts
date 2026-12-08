import { deduplicateDates, parseFallbackDate } from './dateUtils.js';
import { createHash } from 'node:crypto';
import * as cheerio from 'cheerio';
import { XMLParser } from 'fast-xml-parser';
import { detectExamPhase, refreshCanonicalExam } from './canonicalExam.js';
import { extractOrganization, shortNameFor } from './organization.js';
import { canonicalSourceUrl, isEmploymentNewsDigestRow, jobSourceKey } from './jobSourceKey.js';
import { readStore, updateStore } from './store.js';
import { extractArticle } from './readability.js';
import { extractWithFreeLlmBridge } from './llmBridge.js';
import { getInitialPortalStatuses, recruitmentSources as portals } from '../data/recruitmentSources.js';
import { approvedUrl, officialAdapter, officialApplyLink, recruitingUrl, upscNoticeDetails, type OfficialNotice } from './officialSources.js';
import { indiaToday, isoDay, isExpectedMonth } from './upcoming.js';
import type { JobPosting, PortalStatus, ExamCategory, JobLevel, TrendingItem } from '../types.js';

export { getInitialPortalStatuses };

const approvedPortalHosts = [
  ...portals.filter(portal => !officialAdapter(portal.id)).map(portal => new URL(portal.url).hostname),
  'freejobalert.com', 'indgovtjobs.in',
];

const disabledPortalHost = /(?:^|\.)(?:sarkariresult|rojgarresult)\.com\.?$/i;

let trendingItems: TrendingItem[] = [];
export function getTrendingItems(): TrendingItem[] { return trendingItems; }
const cache = new Map<string, JobPosting[]>();
const enrichmentRetryAt = new Map<string, number>();
const enrichmentCooldown = 5 * 60 * 1000;
const syncProtectedIds = new Set<string>();
let recentlyPrunedJobs = new Map<string, JobPosting>();
let syncPruned = false;
let syncInFlight: Promise<{ jobs: JobPosting[]; portals: PortalStatus[]; trending: TrendingItem[] }> | undefined;

export function isAggregatorHost(hostname: string): boolean {
  return /(^|\.)(freejobalert\.com|sarkariresult\.com|rojgarresult\.com|indgovtjobs\.in)$/i.test(hostname);
}

export function supportsEnrichment(sourceUrl: string): boolean {
  try {
    const url = approvedUrl(sourceUrl, sourceUrl, approvedPortalHosts);
    return Boolean(url && !disabledPortalHost.test(url.hostname)
      && (!/(^|\.)freejobalert\.com$/i.test(url.hostname) || /^\/articles(?:\/|$)/i.test(url.pathname))
      && (!/(^|\.)indgovtjobs\.in$/i.test(url.hostname) || url.pathname !== '/'));
  } catch { return false; }
}
const states: [RegExp, string][] = [
  [/\b(?:uttar pradesh|uppsc|upsssc|up police|upessc|up primary|up tgt|up pgt|uptet)\b/i, 'Uttar Pradesh'],
  [/\b(?:bihar|bpsc|bssc)\b/i, 'Bihar'], [/\b(?:rajasthan|rpsc|rssb|rsmssb)\b/i, 'Rajasthan'],
  [/\b(?:maharashtra|mpsc|mahadiscom|bmc)\b/i, 'Maharashtra'], [/\b(?:madhya pradesh|mppsc|mpesb|mp police)\b/i, 'Madhya Pradesh'],
  [/\b(?:uttarakhand|ukpsc|uksssc)\b/i, 'Uttarakhand'], [/\b(?:jharkhand|jpsc|jssc)\b/i, 'Jharkhand'],
  [/\b(?:haryana|hpsc|hssc)\b/i, 'Haryana'], [/\b(?:punjab|ppsc|psssb)\b/i, 'Punjab'],
  [/\b(?:delhi|dsssb)\b/i, 'Delhi'], [/\b(?:west bengal|wbpsc)\b/i, 'West Bengal'],
  [/\b(?:odisha|opsc|ossc)\b/i, 'Odisha'], [/\b(?:gujarat|gpsc)\b/i, 'Gujarat'],
  [/\b(?:tamil nadu|tnpsc|tnrd)\b/i, 'Tamil Nadu'], [/\b(?:telangana|tspsc|tgspsc)\b/i, 'Telangana'],
  [/\b(?:andhra pradesh|appsc|slprb ap)\b/i, 'Andhra Pradesh'], [/\b(?:karnataka|kpsc)\b/i, 'Karnataka'],
  [/\b(?:himachal pradesh|hpsebl)\b/i, 'Himachal Pradesh'], [/\b(?:khagaria)\b/i, 'Bihar'],
  [/\b(?:kerala)\b/i, 'Kerala'], [/\b(?:assam|apsc)\b/i, 'Assam'],
];
const categories: [RegExp, ExamCategory, string][] = [
  [/\b(?:medical|health|shsb|anm|nurse|cho|aiims|doctor|physician|paramedic|pharmacist|mbbs|nbems|jipmer|pgimer|esic|nhm|gmch|hospital|hbch)\b/i, 'Medical', 'Medical'],
  [/\b(?:ibps|sbi|rbi|bank(?:ing)?|nabard|sidbi|sebi|irdai|lic|nicl|niacl|uiic|oicl|ippb|nabfid|pnb|canara|bob|bank of baroda|indian bank|central bank)\b/i, 'Banking', 'Banking'],
  [/\b(?:upsc|nda|cds|ias|union public service commission)\b/i, 'UPSC', 'UPSC'],
  [/\b(?:bssc|ssc|staff selection commission)\b/i, 'SSC', 'SSC'],
  [/\b(?:railway|railways|rrb|rrc)\b/i, 'Railways', 'Railways'],
  [/\b(?:army|navy|air force|agniveer|defence|defense|bsf|crpf|cisf|itbp|ssb|assam rifles|coast guard|afcat)\b/i, 'Defence', 'Defence'],
  [/\b(?:csbc|bpssc|police|constable|si|sub[ -]inspector|daroga|home guard|slprb|ib|intelligence bureau|cbi|nia)\b/i, 'Police', 'Police'],
  [/\b(?:court|judiciary|judicial|dlsa|civil judge)\b/i, 'Judiciary', 'Judiciary'],
  [/(?<!non[- ])\b(?:stet|tre|tet|teacher|teaching|lecturer|kvs|nvs|dsssb|nta|ugc|professor|faculty|tgt|pgt|prt|uptet|ctet|btet|htet|reet|emrs|central university|curaj|shikshak)\b/i, 'Teaching', 'Teaching'],
  [/\b(?:bpsc|uppsc|mppsc|rpsc|mpsc|a edo|aedo|psc|civil services)\b/i, 'State PSC', 'State PSC'],
  [/\b(?:psu|ntpc|ongc|bhel|sail|isro|drdo|iocl|hpcl|bpcl|gail|rcf|nlc|iffco|kribhco|bel|hal|barc|csir|npcil|pgcil|powergrid|nhpc|sjvn|thdc|coal india|nmdc|moil|nbcc|eil|rites|ircon|aai|bric)\b/i, 'PSU', 'Recruitment'],
  [/\b(?:collectorate|pds|welfare|patwari|clerk|state govt)\b/i, 'State Govt', 'State Govt'],
];
const nationalPattern = /\b(?:ippb|nabfid|nabard|sidbi|sebi|irdai|lic|nicl|niacl|uiic|oicl|pnb|canara|bob|bank of baroda|indian bank|central bank|aiims|iit|nit|iiit|curaj|central university|csir|bric|iffco|kribhco|rcf|nlc|nbems|jipmer|pgimer|esic|barc|iocl|hpcl|bpcl|gail|bel|hal|npcil|pgcil|powergrid|nhpc|sjvn|thdc|coal india|nmdc|moil|nbcc|eil|rites|ircon|aai|ntpc|ongc|bhel|sail|upsc|ssc|ibps|sbi|rbi|rrb|railway|crpf|bsf|cisf|itbp|ssb|assam rifles|coast guard|intelligence bureau|cbi|nia|ib|nda|cds|agniveer|army|navy|air force|isro|drdo|neet|gate|supreme court|all india|central govt|central government)\b/i;

const day = 86400000;

const datePattern = /\b(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/-]\d{1,2}[/-]\d{4}|\d{1,2}\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{4}|(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2},?\s+\d{4})\b/i;

function parseDate(value: string): string {
  const revised = value.match(/\b(?:extended|revised|postponed|reopened)\s+(?:to|till|until|upto|up\s+to)\s*[:(-]?\s*(.+)/i);
  if (revised) {
    const date = parseDate(revised[1]);
    if (date) return date;
  }
  const match = value.match(datePattern)?.[0];
  if (!match) return parseFallbackDate(value);
  let year: number, month: number, dayOfMonth: number;
  const numeric = match.match(/^(\d{1,4})[/-](\d{1,2})[/-](\d{1,4})$/);
  if (numeric) {
    if (numeric[1].length === 4) [year, month, dayOfMonth] = numeric.slice(1).map(Number);
    else [dayOfMonth, month, year] = numeric.slice(1).map(Number);
  } else {
    const parts = match.replace(',', '').split(/\s+/);
    const months = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
    const monthFirst = /^[a-z]/i.test(parts[0]);
    month = months.indexOf(parts[monthFirst ? 0 : 1].slice(0, 3).toLowerCase()) + 1;
    dayOfMonth = Number(parts[monthFirst ? 1 : 0]);
    year = Number(parts[2]);
  }
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(dayOfMonth).padStart(2, '0')}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : '';
}

function extractDeadlineFromCell(raw: string): string {
  const revisedText = raw.match(/\b(?:extended|revised|postponed|reopened)\s+(?:to|till|until|upto|up\s+to)\s*[:(-]?\s*(.+)/i)?.[1];
  if (revisedText) {
    const date = parseDate(revisedText);
    if (date) return date;
  }
  const matches = [...raw.matchAll(new RegExp(datePattern.source, 'gi'))]
    .map(match => ({ date: parseDate(match[0]), index: match.index, text: match[0] }))
    .filter(match => match.date);
  if (matches.length <= 1) return matches[0]?.date || parseFallbackDate(raw);
  const revised = matches.filter(match => {
    const prefix = raw.slice(0, match.index);
    return /\b(?:extended|revised|postponed|reopened)\s+(?:to|till|until|upto|up\s+to)\s*[:(-]?\s*$/i.test(prefix)
      || /\(\s*(?:now|revised)\s*[:(-]?\s*$/i.test(prefix);
  });
  if (revised.length) return revised[revised.length - 1].date;
  for (let i = 1; i < matches.length; i++) {
    const previous = matches[i - 1];
    if (/^\s*(?:to|till|until|upto|up to|-|–|—)\s*$/i.test(raw.slice(previous.index + previous.text.length, matches[i].index))) return matches[i].date;
  }
  return matches.find(match => !/\b(?:extended\s+from|revised\s+from|from|earlier|previously|old)\s*[:(-]?\s*$/i.test(raw.slice(0, match.index)))?.date || matches[0].date;
}

function deadline(value: string): string {
  const text = value.match(/(?:last|closing|end) date(?: to apply(?: online)?)?\s*:?\s*[^\n.]{0,80}/i)?.[0] ?? '';
  return parseDate(text);
}

function daysLeft(date: string): number | undefined {
  if (!date || Number.isNaN(Date.parse(date))) return undefined;
  return Math.round((Date.parse(date) - Date.parse(indiaToday())) / day);
}

export function updateStatus(job: JobPosting): void {
  if (job.status === 'result' || job.status === 'admit_card' || job.status === 'answer_key' || job.status === 'syllabus') return;
  if (/\bsyllabus\b/i.test(job.title)) { job.status = 'syllabus'; return; }
  const date = isoDay(job.lastDate);
  const days = date ? daysLeft(date) : undefined;
  if (days !== undefined && days < 0) { job.status = 'expired'; return; }
  const today = indiaToday();
  const start = isoDay(job.startDate);
  if (start && start > today) { job.status = 'upcoming'; return; }
  if (job.status === 'upcoming' && !start && isExpectedMonth(job.expectedMonth) && job.expectedMonth >= today.slice(0, 7)) return;
  if (days !== undefined) job.status = days <= 7 ? 'closing_soon' : 'active';
  else if (job.status === 'upcoming') job.status = 'active';
}

function staleUndated(job: JobPosting): boolean {
  const posted = Date.parse(job.postedAt);
  return !['result', 'admit_card', 'answer_key', 'syllabus'].includes(job.status) && !job.lastDate && job.status !== 'upcoming' && Number.isFinite(posted) && posted < Date.now() - 45 * day;
}

function expired(job: JobPosting): boolean {
  const days = daysLeft(job.lastDate);
  return job.status !== 'result' && job.status !== 'admit_card' && job.status !== 'answer_key' && job.status !== 'syllabus' && days !== undefined && days < -30;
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
  return title.replace(/\s+[|–-]+\s*$/, '').trim();
}

function examCentersForState(state: string): string[] {
  return ({'All India':['Delhi NCR','Patna','Lucknow','Jaipur','Mumbai','Bengaluru','Chennai','Kolkata','Hyderabad','Bhopal','Chandigarh','Guwahati'],Bihar:['Patna','Gaya','Muzaffarpur'],'Uttar Pradesh':['Lucknow','Prayagraj','Kanpur'],Maharashtra:['Mumbai','Pune','Nagpur'],Rajasthan:['Jaipur','Jodhpur'],Delhi:['Delhi NCR'],'Madhya Pradesh':['Bhopal','Indore']} as Record<string,string[]>)[state] ?? [];
}

function titleVacancies(title: string): number {
  const preceding = /\b(?:posts?|vacanc(?:y|ies))\s*$/i.test(title)
    ? title.match(/(?:^\s*|\s-\s*|:\s*)([\d,]+)\s+(?=\D)/)?.[1] : undefined;
  const precedingCount = preceding ? Number(preceding.replace(/,/g, '')) : 0;
  const count = [...title.matchAll(/\b([\d,]+)\s*(posts?|vacanc(?:y|ies))\b/gi)].find(match => {
    if (!/^20\d{2}$/.test(match[1])) return true;
    const before = title.slice(0, match.index);
    if (/,\s*$/.test(before) || /\b(?:exam(?:ination)?|notification)\b[^\d]*$/i.test(before)) return false;
    return !precedingCount || /^vacanc(?:y|ies)$/i.test(match[2]) && precedingCount === Number(match[1]);
  });
  if (count) return Number(count[1].replace(/,/g, ''));
  if (precedingCount && (precedingCount < 2000 || precedingCount > 2099 || preceding?.includes(','))) return precedingCount;
  const leading = title.match(/^\s*([\d,]+)\s+(?=\D)/)?.[1];
  return leading && /\b(?:posts?|vacanc(?:y|ies))\b/i.test(title) ? Number(leading.replace(/,/g, '')) : 0;
}

const genericLabel = /^(?:upcoming notifications?|any post[ -]?graduate|click here|read more|view all|teaching|banking|police|recruitment|medical|railways|defence|judiciary|state psc)$/i;
const jobKeyword = /\b(?:recruitment|examinations?|exams?|posts?|vacanc(?:y|ies)|total\s*:\s*\d+|syllabus|score[\s_-]*cards?|results?|admit[\s_-]*cards?|answer[\s_-]*keys?|hall[\s_-]*tickets?|(?:bpsc|ssc|upsc|bssc|bpssc|aiims)\b.*\b(?:notices?|notifications?))\b/i;
function hasJobSignal(title: string, vacancies: number, lastDate: string, status = titleStatus(title)): boolean {
  return !genericLabel.test(title.trim()) && (vacancies > 0 || Boolean(lastDate) || jobKeyword.test(title) || status !== 'unverified');
}

function titleStatus(title: string): JobPosting['status'] {
  const phase = detectExamPhase(title);
  return phase === 'notification' || phase === 'other' ? 'unverified' : phase;
}

export function parseHtmlToJobs(html: string, portalName: string, baseUrl: string, deferExpiry = false): JobPosting[] {
  return parseLoadedJobs(cheerio.load(html), portalName, baseUrl, deferExpiry);
}

function parseLoadedJobs($: cheerio.CheerioAPI, portalName: string, baseUrl: string, deferExpiry = false, allowPhaseNotices = false): JobPosting[] {
  const jobs: JobPosting[] = [];
  if (portalName === 'IndGovtJobs') {
    $('table tr').each((_, row) => {
      const cells = $(row).children('td');
      const anchor = cells.first().find('a[href]').first();
      if (cells.length < 2 || !anchor.length) return;
      const markup = cheerio.load('<a></a>');
      markup('a').attr('href', anchor.attr('href') || '').text(anchor.text().trim());
      const job = parseLoadedJobs(markup, 'IndGovtJobs row', baseUrl, true)[0];
      if (!job) return;
      const lastDate = extractDeadlineFromCell(cells.last().text());
      if (lastDate) job.lastDate = lastDate;
      updateStatus(job);
      if (deferExpiry || !expired(job)) jobs.push(job);
      job.sourcePortal = portalName;
    });
    const unique = deduplicateJobs(jobs);
    unique.forEach(refreshCanonicalExam);
    return unique;
  }
  const bihar = /^(?:FreeJobAlert Bihar|BPSC|BSSC|CSBC|BPSSC|BTSC|SHSB|BELTRON)$/i.test(portalName);
  const newJobsOnly = /^FreeJobAlert RSS$/i.test(portalName) || (/^FreeJobAlert$/i.test(portalName) && /^\/(?:latest-notifications|feed)\/?$/i.test(new URL(baseUrl).pathname));
  const selector = /freejobalert/i.test(portalName) ? 'table a[href], article a[href], main a[href], a[href]' : /^(?:BPSC|BSSC|CSBC|BPSSC|BTSC|SHSB|BELTRON)$/i.test(portalName) ? 'table a[href], li a[href], p a[href], a[href]' : 'a[href]';
  $(selector).each((_, element) => {
    const rawTitle = $(element).text().replace(/\s+/g, ' ').trim();
    const lastDate = deadline(rawTitle);
    const title = cleanTitle(rawTitle);
    const status = titleStatus(title);
    const href = $(element).attr('href')?.trim();
    if (genericLabel.test(title)) return;
    if (!deferExpiry && !hasJobSignal(title, titleVacancies(title), lastDate, status)) return;
    if (!href || title.length < 12 || /^(?:#|javascript:|mailto:|tel:)/i.test(href)) return;
    let url: URL;
    try { url = new URL(href, baseUrl); } catch { return; }
    if (!['http:', 'https:'].includes(url.protocol)) return;
    if ($(element).closest('nav, header, footer, [role="navigation"]').length) return;
    if (/\b(?:corrigendum|tender|menu|navigation|contact|about us)\b/i.test(title)) return;
    if (newJobsOnly && !allowPhaseNotices && /\b(?:results?|score[\s_-]*cards?|admit[\s_-]*cards?|answer[\s_-]*keys?|hall[\s_-]*tickets?)\b/i.test(title)) return;
    if (/^(?:sarkari result|exam pattern|interview results|latest notifications|govt jobs without exam|freejobalert\.com.*|all india govt jobs|(?:8th|10th|12th) pass govt jobs)$/i.test(title)) return;
    if (/^(?:\/|.*\/(?:sarkariresult|exam-pattern|interview-results|latest-notifications|government-jobs-without-exams|admit-card|syllabus|answer-key|cut-off)\/?)$/i.test(url.pathname)) return;
    if (status === 'unverified' && !/\b(?:recruitment|examinations?|exams?|notifications?|notices?|advertisements?|vacanc(?:y|ies)|posts?|forms?|results?|syllabus|score[\s_-]*cards?|admit[\s_-]*cards?|answer[\s_-]*keys?|hall[\s_-]*tickets?)\b/i.test(title) && !(/freejobalert/i.test(portalName) && /^\/articles\//i.test(url.pathname))) return;
    if (/^(?:admit\s*cards?\s*[|/]\s*results?|results?\s*[|/]\s*admit\s*cards?)$/i.test(title)) return;
    const categoryMatch = categories.find(([pattern]) => pattern.test(title));
    const portalCategory = /^(?:CSBC|BPSSC)$/i.test(portalName) ? categories.find(c => c[1] === 'Police')! : /^BPSC$/i.test(portalName) ? categories.find(c => c[1] === 'State PSC')! : /^BSSC$/i.test(portalName) ? categories.find(c => c[1] === 'SSC')! : /^(?:BTSC|SHSB|BELTRON)$/i.test(portalName) ? categories.find(c => c[1] === 'State Govt')! : /upsc/i.test(portalName) ? categories.find(c => c[1] === 'UPSC')! : /\bssc\b/i.test(portalName) ? categories.find(c => c[1] === 'SSC')! : undefined;
    // Generic portal navigation and unrelated news are not job postings.

    const match = portalCategory && /\bcivil services\b/i.test(title) ? portalCategory : categoryMatch ?? portalCategory ?? categories.find(c => c[1] === 'State Govt')!;
    const national = nationalPattern.test(title);
    const hubState: Record<string,string> = {UP:'Uttar Pradesh', MAHARASHTRA:'Maharashtra', MH:'Maharashtra', RAJASTHAN:'Rajasthan', DELHI:'Delhi', MP:'Madhya Pradesh', WB:'West Bengal', TN:'Tamil Nadu'};
    const slug = new URL(baseUrl).pathname.match(/^\/(maharashtra|mh|up|mp|rajasthan|delhi|wb|tn)-government-jobs\/?$/i)?.[1].toUpperCase();
    const state = national ? 'All India' : states.find(([pattern]) => pattern.test(title))?.[1] ?? (bihar ? 'Bihar' : hubState[slug ?? portalName.replace(/^FreeJobAlert\s+/i,'').toUpperCase()] ?? 'All India');
    const level: JobLevel = state === 'All India' ? 'national' : 'state';
    const vacancies = titleVacancies(title);
    const prefix = title.match(/^(.+?)(?:\s+(?:recruitment|vacanc(?:y|ies)|notification|exam|posts?|clerk)\b|\s*[-–—|])/i)?.[1]?.trim();
    const inferredOrg = prefix && !genericLabel.test(prefix) ? prefix : title.match(/^[A-Z]{2,}\b/)?.[0];
    const organization = extractOrganization(title) || inferredOrg || (level === 'national' ? 'Central Govt' : 'State Govt');
    const id = createHash('sha256').update(url.href).digest('hex').slice(0, 20);
    jobs.push({ id, title, organization, shortName: shortNameFor(organization), level, state, category: match[1], vacancies,
      qualification: [], minAge: 0, maxAge: 0, feeGeneral: '', feeReserved: '', startDate: '', lastDate,
      examCenters: examCentersForState(state), postingLocations: [], status, applyUrl: '', notificationUrl: '',
      sourcePortal: portalName, sourceUrl: url.href, summary: `${organization} published ${title}.${lastDate ? ` The application deadline is ${lastDate}.` : ''}`,  selectionProcess: [], postedAt: new Date(Date.now() - jobs.length).toISOString() });
    updateStatus(jobs[jobs.length - 1]);
    if (!deferExpiry && expired(jobs[jobs.length - 1])) jobs.pop();
  });
  const signal = (job: JobPosting) =>
    (/\b(?:recruitment|advertisements?|vacanc(?:y|ies)|posts?|forms?)\b/i.test(job.title) ? 4 : 0) +
    (/\b(?:notices?|notifications?)\b/i.test(job.title) ? 2 : 0) +
    (/\b20\d{2}\b/.test(job.title) ? 1 : 0);
  const unique = deduplicateJobs(jobs);
  unique.forEach(refreshCanonicalExam);
  return unique.length > 60 ? unique.sort((a, b) => signal(b) - signal(a)).slice(0, 60) : unique;
}

function qualificationsFromText(value: string): JobPosting['qualification'] {
  const patterns: [JobPosting['qualification'][number], RegExp][] = [
    ['10th', /\b10th\b/i], ['12th', /\b12th\b/i],
    ['Graduate', /\b(?:any graduate|(?<!post[- ])(?<!post)graduate|b\.?sc\.?|ca|llb|mbbs)\b/i],
    ['Post-Graduate', /\b(?:post[ -]?graduate|m\.?sc\.?|mba)\b/i],
    ['B.Tech', /\b(?:b\.?tech|bachelor of (?:engineering|technology))\b/i], ['Diploma', /\b(?:diploma|iti)\b/i],
  ];
  return patterns.filter(([name, pattern]) => pattern.test(value) || (name === 'B.Tech' && (/\bb\.e\b/i.test(value) || /\bBE\b/.test(value)))).map(([name]) => name);
}

export function parseLatestTableRows(html:string, portalName='FreeJobAlert', baseUrl='https://www.freejobalert.com/latest-notifications/'): JobPosting[] {
  return parseLatestRows(cheerio.load(html), portalName, baseUrl);
}

function parseLatestRows($: cheerio.CheerioAPI, portalName: string, baseUrl: string): JobPosting[] {
  const jobs:JobPosting[] = [];
  $('tr').each((_, row) => {
    const cells = $(row).children('td').toArray();
    if (cells.length < 5 || cells.length > 7) return;
    const anchor = $(row).find('a[href*="/articles/"]').first();
    const href = anchor.attr('href');
    if (!href) return;
    const values = cells.map(cell => $(cell).text().replace(/\s+/g, ' ').trim());
    const leadingDate = parseDate(values[0]);
    const table = $(row).closest('table');
    const headerRow = table.find('thead tr').first().length ? table.find('thead tr').first() : table.find('tr').first();
    const headers = headerRow.children('th').toArray().map(cell => $(cell).text().trim());
    const index = (pattern: RegExp, fallback: number) => { const found = headers.findIndex(header => pattern.test(header)); return found >= 0 ? found : fallback; };
    const postedDateIndex = index(/\b(?:post(?:ed)?|publish(?:ed)?)\s*date\b|\bdate\s*(?:posted|published)\b/i, -1);
    const offset = leadingDate || postedDateIndex === 0 ? 1 : 0;
    const boardIndex = index(/\bboard\b|organization|department/i, offset);
    const titleIndex = index(/post name|job title/i, offset + 1);
    const advtIndex = index(/advt|advertisement/i, -1);
    const postedDate = postedDateIndex < 0 ? leadingDate : parseDate(values[postedDateIndex] || '');
    const title = values[titleIndex] || anchor.text().trim();
    const markup = cheerio.load('<a></a>'); markup('a').attr('href',href).text(title.length < 12 ? `${values[boardIndex]} ${title} Recruitment` : title);
    const job = parseLoadedJobs(markup, portalName, baseUrl, true, true)[0];
    if (!job) return;
    job.title = title;
    if (postedDate) job.postedAt = `${postedDate}T00:00:00.000Z`;
    const boardCell = $(cells[boardIndex]).text().trim();
    if (boardCell) job.organization = boardCell;
    const classification = `${job.organization} ${title}`;
    job.category = categories.find(([pattern]) => pattern.test(classification))?.[1] ?? job.category;
    if (nationalPattern.test(classification)) { job.level = 'national'; job.state = 'All India'; }
    else { const state = states.find(([pattern]) => pattern.test(classification))?.[1]; if (state) { job.level = 'state'; job.state = state; } }
    job.examCenters = examCentersForState(job.state);
    job.shortName = shortNameFor(job.organization);
    const dateIndex = headers.findIndex((header, i) => i !== boardIndex && i !== titleIndex && i !== postedDateIndex && !/post(?:ed)?\s*date|start\s*date|\b(?:exam(?:ination)?|admit\s*card|result|fee|correction|objection)\b/i.test(header) && /last\s*date|closing\s*(?:date|on)|deadline|end\s*date|due\s*date|apply(?:\s*online)?\s*by|(?:apply|application)\s*(?:cut[\s-]*off\s*(?:window|date)|window)/i.test(header));
    const qualificationIndex = index(/qualification|eligibility/i, -1);
    const eligibleVacancyHeader = (header: string, i: number) => i !== titleIndex && i !== boardIndex && !/\bdate\b|\bpost\s*code\b|\bpostal\s*address\b/i.test(header);
    let vacancyIndex = headers.findIndex((header, i) => eligibleVacancyHeader(header, i) && /\b(?:total\s*|no\.?\s*of\s*)?vacanc(?:y|ies)\b|\bvacancy\s*details\b/i.test(header));
    if (vacancyIndex < 0) vacancyIndex = headers.findIndex((header, i) => eligibleVacancyHeader(header, i) && !/\bpost\s*name\b/i.test(header) && /^(?:(?:no\.?|number)\s*of\s*|total\s*|available\s*)?post(?:\(s\)|s)?$|\b(?:no\.?\s*of|number\s*of|total|available)\s+post(?:\(s\)|s)?(?:\b|(?<=\)))|\bpost\s*count\b/i.test(header));
    let qualification = '';
    if (headers.length) {
      job.lastDate = dateIndex >= 0 ? extractDeadlineFromCell(values[dateIndex] || '') : '';
      qualification = qualificationIndex >= 0 ? values[qualificationIndex] || '' : '';
      const vacancy = vacancyIndex >= 0 ? values[vacancyIndex]?.match(/^[\d,]+/)?.[0] : undefined;
      if (vacancy && !job.vacancies && Number(vacancy.replace(/,/g, '')) <= 100000) job.vacancies = Number(vacancy.replace(/,/g, ''));
      const advt = values[advtIndex];
      if (advt && !parseDate(advt) && !/^(?:get details|click here|view|apply(?: online)?|links?|[-–—])$/i.test(advt)) job.advtNo = advt;
    } else {
      const rest = values.map((value, i) => ({ value, i })).filter(({ value, i }) => i >= offset + 2 && value && !/^(?:get details|click here|view|apply(?: online)?|links?|[-–—])$/i.test(value));
      const date = rest.find(({ value }) => parseDate(value));
      job.lastDate = date ? parseDate(date.value) : '';
      const qualifications = rest.filter(({ value }) => qualificationsFromText(value).length > 0);
      qualification = qualifications.map(({ value }) => value).join(' ');
      const remaining = rest.filter(cell => cell !== date && !qualifications.includes(cell));
      const titleHasVacancies = job.vacancies > 0;
      const vacancy = remaining.find(({ value }) => {
        if (/^[\d,]+\s*(?:posts?|vacancies)$/i.test(value)) return true;
        if (/^20\d{2}$/.test(value)) return false;
        const number = Number(value.replace(/,/g, ''));
        return !titleHasVacancies && /^[\d,]{1,6}$/.test(value) && !/^0/.test(value) && number <= 100000;
      });
      if (vacancy && !job.vacancies) job.vacancies = Number(vacancy.value.match(/[\d,]+/)![0].replace(/,/g, ''));
      const advertisements = remaining.filter(cell => cell !== vacancy);
      advertisements.sort((a, b) => Math.abs(a.i - (offset + 3)) - Math.abs(b.i - (offset + 3)));
      if (advertisements[0]) job.advtNo = advertisements[0].value;
    }
    if ((daysLeft(postedDate) ?? 0) < -60 || expired(job)) {
      // Keep the link out of the portal's fallback anchor scan as well.
      $(row).remove();
      return;
    }
    if (!hasJobSignal(title, job.vacancies, job.lastDate)) return;
    job.qualification = qualificationsFromText(qualification);
    const facts = [job.vacancies ? `${job.vacancies} vacancies` : '', qualification ? `qualification: ${qualification}` : ''].filter(Boolean);
    job.summary = `${job.organization} published ${job.title}.${[...facts, job.lastDate ? `last date: ${job.lastDate}` : ''].filter(Boolean).length ? ` ${[...facts, job.lastDate ? `last date: ${job.lastDate}` : ''].filter(Boolean).join('; ')}.` : ''}`;
    updateStatus(job);
    refreshCanonicalExam(job);
    if (!expired(job)) jobs.push(job);
  });
  return jobs;
}

const jobKey = (job: JobPosting) => {
  const normalize = (value: string) => value.toLowerCase().normalize('NFKC').replace(/(?:-\s*\d[\d,]*\s*vacanc(?:y|ies)|online form\s*20\d{2}|vacancy\s*20\d{2})/gi,'').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
  const organization = normalize(job.organization);
  return `${normalize(job.title)}\0${organization === 'staff selection commission' ? 'ssc' : organization}`;
};

const officialDate = (value?: string) => value ? parseDate(value.replace(/\b(\d{1,2})[.-](\d{1,2})[.-](\d{4})\b/g, '$1/$2/$3').replace(/(?<=\d)-([a-z]{3})-(?=\d)/gi, ' $1 ')) : '';

function parseOfficialJobs(source: NonNullable<ReturnType<typeof officialAdapter>>['source'], notices: OfficialNotice[], base: string): JobPosting[] {
  return notices.flatMap(notice => {
    const sourceUrl = notice.sourceUrl || base;
    const organization = notice.organization || extractOrganization(notice.title) || source.name;
    const title = cleanTitle(notice.title);
    if (!title || !organization) return [];
    const posted = officialDate(notice.posted);
    const startDate = officialDate(notice.start);
    const lastDate = officialDate(notice.end);
    const examDate = officialDate(notice.exam);
    const category = notice.category ?? categories.find(([pattern, category]) =>
      (source.id !== 'official-ibps' || category !== 'Banking') && pattern.test(`${organization} ${title}`))?.[1] ?? (source.id === 'official-upsc' ? 'UPSC' : 'State Govt');
    const state = nationalPattern.test(`${organization} ${title}`) ? 'All India' : states.find(([pattern]) => pattern.test(`${organization} ${title}`))?.[1] ?? 'All India';
    if (sourceUrl === base && !posted && !lastDate) return [];
    const identity = sourceUrl === base ? `${source.id}\0${organization.toLowerCase()}\0${title.toLowerCase()}\0${posted || (lastDate || startDate).slice(0, 4)}` : sourceUrl;
    const job: JobPosting = {
      id: createHash('sha256').update(identity).digest('hex').slice(0, 20), title, organization,
      shortName: shortNameFor(organization), state, level: state === 'All India' ? 'national' : 'state', category,
      vacancies: notice.vacancies ?? titleVacancies(title), qualification: [], minAge: 0, maxAge: 0,
      feeGeneral: '', feeReserved: '', startDate, lastDate, ...(examDate && { examDate }), examCenters: examCentersForState(state),
      postingLocations: [], status: 'unverified', applyUrl: notice.applyUrl ?? '', notificationUrl: notice.notificationUrl ?? '',
      sourcePortal: source.name, sourceUrl, officialSourceId: source.id, officialSiteUrl: base,
      summary: `${organization} published ${title}.`, selectionProcess: [],
      postedAt: posted ? `${posted}T00:00:00.000Z` : new Date().toISOString(), ...(notice.advtNo && { advtNo: notice.advtNo }),
    };
    job.officialFields = officialFields(job);
    updateStatus(job);
    refreshCanonicalExam(job);
    job.examPhase = 'notification';
    return expired(job) || (daysLeft(posted) ?? 0) < -60 && !startDate && !lastDate ? [] : [job];
  });
}

const jobMatchKey = (job: JobPosting) => isEmploymentNewsDigestRow(job) ? jobSourceKey(job) : jobKey(job);

const officialFieldKeys = ['officialSiteUrl', 'notificationUrl', 'applyUrl', 'startDate', 'lastDate', 'examDate', 'postedAt'] as const;
// Track the adapter's contributions so helper fields can still be refreshed later.
function officialFields(job: JobPosting): JobPosting['officialFields'] {
  if (!job.officialSourceId) return;
  const fields = job.officialFields ?? (job.officialSourceId === 'official-ssc' ? job.officialSscFields : undefined) ?? job;
  const populated = officialFieldKeys.flatMap(key => {
    const value = fields[key];
    return typeof value === 'string' && value.trim() ? [[key, value]] : [];
  });
  return { ...Object.fromEntries(populated), officialSourceId: job.officialSourceId };
}

function preserveOfficialFields(merged: JobPosting, preferred: JobPosting['officialFields'], fallback?: JobPosting['officialFields']) {
  const source = preferred ?? fallback;
  if (!source) return;
  merged.officialFields = { ...fallback, ...source };
  Object.assign(merged, merged.officialFields);
}

export function deduplicateJobs(jobs: JobPosting[]): JobPosting[] {
  const groups: { job: JobPosting; urls: Set<string>; ids: Set<string>; keys: Set<string> }[] = [];
  for (const job of jobs) {
    const url = jobSourceKey(job);
    const key = jobMatchKey(job);
    const matches = groups.filter(group => (url && group.urls.has(url)) || (job.id && group.ids.has(job.id)) || group.keys.has(key));
    const group = matches[0] ?? { job: { ...job }, urls: new Set<string>(), ids: new Set<string>(), keys: new Set<string>() };
    if (!matches.length) groups.push(group);
    const combine = (other: JobPosting) => {
      const merged = group.job;
      const preferredOfficial = officialFields(merged);
      const otherOfficial = officialFields(other);
      const previousStatus = merged.status;
      const previousDate = merged.lastDate;
      const previousStart = merged.startDate;
      const mergedSourceIsOlder = Boolean(other.dateModified && merged.dateModified && Date.parse(merged.dateModified) < Date.parse(other.dateModified));
      if (other.title.length > merged.title.length) merged.title = other.title;
      if ((!merged.organization || /^(?:State Govt|Central Govt|Recruitment)$/i.test(merged.organization)) && other.organization) merged.organization = other.organization;
      const otherSourceIsOlder = Boolean(other.dateModified && merged.dateModified && Date.parse(other.dateModified) < Date.parse(merged.dateModified));
      const newerRevision = !otherSourceIsOlder && (mergedSourceIsOlder || Boolean(other.stageOneHash && merged.stageOneHash && other.stageOneHash !== merged.stageOneHash));
      if (newerRevision) {
        for (const key of ['lastDate', 'vacancies', 'qualification', 'advtNo', 'dateModified', 'stageOneHash'] as const) {
          const value = other[key];
          if (value && (!Array.isArray(value) || value.length)) Object.assign(merged, { [key]: value });
        }
      }
      if (other.enrichedAt && !otherSourceIsOlder && (!merged.enrichedAt || other.enrichedAt > merged.enrichedAt)) {
        merged.enrichedAt = other.enrichedAt;
        const enrichedKeys = ['summary', 'lastDate', 'startDate', 'examDate', 'minAge', 'maxAge', 'feeGeneral', 'feeReserved', 'importantDates', 'vacancyBreakdown', 'fees', 'selectionProcess', 'applyUrl', 'notificationUrl', 'officialSiteUrl', 'salary', 'advtNo', 'applyMode', 'dateModified', 'status'] as const;
        for (const key of enrichedKeys) {
          const value = other[key];
          if (value && (typeof value !== 'string' || value.trim()) && (!Array.isArray(value) || value.length)) Object.assign(merged, { [key]: value });
        }
        if (other.organization) merged.organization = other.organization;
        if (other.postedAt) merged.postedAt = other.postedAt;
      } else if (!merged.postedAt && other.postedAt) merged.postedAt = other.postedAt;
      if (!merged.lastDate && other.lastDate && !otherSourceIsOlder) merged.lastDate = other.lastDate;
      preserveOfficialFields(merged, preferredOfficial, otherOfficial);
      const special = (status: JobPosting['status']) => status === 'result' || status === 'admit_card' || status === 'answer_key' || status === 'syllabus';
      if (!otherSourceIsOlder && special(other.status)) merged.status = other.status;
      else if (!mergedSourceIsOlder && special(previousStatus)) merged.status = previousStatus;
      else if (special(merged.status)) { merged.status = 'unverified'; updateStatus(merged); }
      else if (preferredOfficial || otherOfficial || merged.lastDate !== previousDate || merged.startDate !== previousStart) updateStatus(merged);
      if (!merged.vacancies && other.vacancies) merged.vacancies = other.vacancies;
      if (other.qualification.length > merged.qualification.length) merged.qualification = other.qualification;
      if (other.level === 'national') { merged.level = 'national'; merged.state = 'All India'; merged.examCenters = examCentersForState('All India'); }
    };
    for (const match of matches.slice(1)) {
      combine(match.job);
      match.urls.forEach(value => group.urls.add(value));
      match.ids.forEach(value => group.ids.add(value));
      match.keys.forEach(value => group.keys.add(value));
      groups.splice(groups.indexOf(match), 1);
    }
    combine(job);
    if (url) group.urls.add(url);
    if (job.id) group.ids.add(job.id);
    group.keys.add(key);
  }
  return groups.map(group => group.job);
}

const stageOneKeys = ['lastDate', 'vacancies', 'qualification', 'advtNo', 'title', 'organization'] as const;
const stageOneHash = (job: JobPosting) => createHash('sha256').update(JSON.stringify(stageOneKeys.map(key => job[key] ?? null))).digest('hex');
const populatedStageOne = (value: unknown) => Array.isArray(value) ? value.length > 0 : typeof value === 'string' ? Boolean(value.trim()) : typeof value === 'number' && value > 0;

export function mergeSyncedJobs(currentStoreJobs: JobPosting[], freshJobs: JobPosting[], syncStartedAt = 0, bookmarks: string[] = [], okPortalNames?: Set<string>, initialJobIds?: Set<string>, changedDuringSync?: Set<string>, changedFieldsById?: Map<string, Set<string>>): JobPosting[] {
  freshJobs = freshJobs.map(job => job.enrichedAt ? job : { ...job, stageOneHash: stageOneHash(job) });
  const previous = new Map(currentStoreJobs.map(job => [jobSourceKey(job), job]));
  const freshBySource = new Map(freshJobs.map(job => [jobSourceKey(job), job]));
  const freshMatchKeys = new Set(freshJobs.map(jobMatchKey));
  const merge = (old: JobPosting, job: JobPosting, crossUrl = false): JobPosting => {
    const merged = {...job, id: old.id, sourceUrl: old.sourceUrl};
    if (crossUrl) {
      if (old.sourcePortal?.trim()) merged.sourcePortal = old.sourcePortal;
      for (const [key, value] of Object.entries(old)) {
        const fresh = job[key as keyof JobPosting];
        if (key !== 'enrichedAt' && (fresh == null || fresh === '' || (Array.isArray(fresh) && !fresh.length))) Object.assign(merged, { [key]: value });
      }
    }
    const newerEnrichment = Boolean((old.dateModified ?? '') === (job.dateModified ?? '') && (!job.stageOneHash || !old.stageOneHash || old.stageOneHash === job.stageOneHash) && old.enrichedAt && ((syncStartedAt > 0 && Date.parse(old.enrichedAt) >= syncStartedAt) || (Boolean(job.dateModified) && job.dateModified === old.dateModified && Date.parse(old.enrichedAt) > (Date.parse(job.enrichedAt ?? '') || 0))));
    const freshTime = Date.parse(job.enrichedAt ?? '');
    const oldTime = Date.parse(old.enrichedAt ?? '');
    const freshEnrichmentIsNewer = Number.isFinite(freshTime) && (!Number.isFinite(oldTime) || freshTime > oldTime);
    if (!freshEnrichmentIsNewer && (newerEnrichment || (old.dateModified ?? '') === (job.dateModified ?? '') || !job.dateModified)) {
      if (old.enrichedAt) {
        if (old.organization?.trim()) merged.organization = old.organization;
        if (old.postedAt?.trim()) merged.postedAt = old.postedAt;
      }
      const keys = ['qualification', 'vacancies', 'summary', 'lastDate', 'startDate', 'examDate', 'minAge', 'maxAge', 'feeGeneral', 'feeReserved', 'importantDates', 'vacancyBreakdown', 'fees', 'selectionProcess', 'applyUrl', 'notificationUrl', 'officialSiteUrl', 'salary', 'advtNo', 'applyMode', 'enrichedAt'] as const;
      for (const key of keys) {
        const value = old[key];
        const fresh = job[key];
        if (value && (typeof value !== 'string' || value.trim()) && (!Array.isArray(value) || value.length) && (old.enrichedAt || !fresh || (Array.isArray(fresh) && !fresh.length))) Object.assign(merged, { [key]: value });
      }
      if (old.enrichedAt && !newerEnrichment) {
        const changed = Boolean(old.stageOneHash && job.stageOneHash && old.stageOneHash !== job.stageOneHash);
        const missing = !old.stageOneHash && stageOneKeys.some(key => populatedStageOne(job[key]) && !populatedStageOne(old[key]));
        const stale = Date.now() - Date.parse(old.enrichedAt) > 86_400_000;
        if (changed || (!job.dateModified && (missing || stale))) {
          for (const key of stageOneKeys) {
            if (populatedStageOne(job[key])) Object.assign(merged, { [key]: job[key] });
          }
          if (populatedStageOne(job.postedAt)) merged.postedAt = job.postedAt;
          merged.enrichedAt = undefined;
        }
      }
    }
    if (changedDuringSync?.has(old.id)) {
      const fallbackFields = ['summary', 'importantDates', 'vacancyBreakdown', 'fees', 'selectionProcess', 'applyUrl', 'notificationUrl', 'officialSiteUrl', 'salary', 'applyMode', 'title', 'organization', 'postedAt', 'qualification', 'advtNo', 'startDate', 'examDate', 'minAge', 'maxAge', 'feeGeneral', 'feeReserved'];
      const fields = changedFieldsById ? changedFieldsById.get(old.id) ?? new Set<string>() : new Set(fallbackFields);
      for (const key of fields) {
        if (key !== 'id' && key !== 'sourceUrl') Object.assign(merged, { [key]: old[key as keyof JobPosting] });
      }
      if (!changedFieldsById) {
        for (const key of ['lastDate', 'vacancies'] as const) {
          if (job[key]) Object.assign(merged, { [key]: job[key] });
          else if (old[key]) Object.assign(merged, { [key]: old[key] });
        }
      }
    }
    if (!merged.enrichedAt && old.enrichAttemptedAt && !merged.enrichAttemptedAt) merged.enrichAttemptedAt = old.enrichAttemptedAt;
    preserveOfficialFields(merged, officialFields(job), officialFields(old));
    if (job.level === 'national' || job.state === 'All India' || nationalPattern.test(`${job.organization} ${job.title}`)) { merged.level = 'national'; merged.state = 'All India'; merged.examCenters = examCentersForState('All India'); }
    updateStatus(merged);
    return merged;
  };
  const jobs = freshJobs.map(job => {
    const old = previous.get(jobSourceKey(job)) ?? currentStoreJobs.find(old => old.id === job.id);
    return old ? merge(old, job) : job;
  });
  const matchedIds = new Set(jobs.map(job => job.id));
  const preserve = (job: JobPosting) => bookmarks.includes(job.id) || changedDuringSync?.has(job.id) || (initialJobIds && !initialJobIds.has(job.id)) || (syncStartedAt > 0 && Date.parse(job.postedAt) >= syncStartedAt);
  const preserved = currentStoreJobs.filter(job => preserve(job) && !matchedIds.has(job.id));
  const candidates = [...preserved, ...jobs, ...currentStoreJobs.filter(job => !matchedIds.has(job.id) && !preserve(job) && (freshBySource.has(jobSourceKey(job)) || freshMatchKeys.has(jobMatchKey(job)) || !okPortalNames || !okPortalNames.has(job.sourcePortal) || !job.lastDate || (daysLeft(job.lastDate) ?? -1) >= 0 || Date.parse(job.postedAt) >= Date.now() - (job.status === 'result' || job.status === 'admit_card' || job.status === 'answer_key' || job.status === 'syllabus' ? 45 : 14) * day))];
  const priority = (job: JobPosting) => [Date.parse(job.dateModified ?? '') || 0, Number(Boolean(job.enrichedAt)), Date.parse(job.postedAt) || 0];
  const rankedFresh = [...freshJobs].sort((a, b) => {
    const left = priority(a), right = priority(b);
    return right[0] - left[0] || right[1] - left[1] || right[2] - left[2] || a.sourceUrl.localeCompare(b.sourceUrl);
  });
  const currentIds = new Set(currentStoreJobs.map(job => job.id));
  const reconciled = candidates.map(job => {
    if (!currentIds.has(job.id) || matchedIds.has(job.id)) return job;
    const sameSourceFresh = freshBySource.get(jobSourceKey(job));
    if (sameSourceFresh) return merge(job, sameSourceFresh);
    const fresh = rankedFresh.find(candidate => candidate.sourceUrl !== job.sourceUrl && jobMatchKey(candidate) === jobMatchKey(job));
    return fresh ? merge(job, fresh, true) : job;
  }).map(job => { const updated = {...job}; updateStatus(updated); refreshCanonicalExam(updated); return updated; })
    .filter(job => bookmarks.includes(job.id) || !expired(job));
  const bookmarked = reconciled.filter(job => bookmarks.includes(job.id));
  const priorityIds = new Set([...preserved, ...jobs.filter(job => currentIds.has(job.id))].map(job => job.id));
  const unique = deduplicateJobs([...bookmarked, ...reconciled.filter(job => priorityIds.has(job.id)), ...reconciled.filter(job => currentIds.has(job.id) && !priorityIds.has(job.id)), ...reconciled.filter(job => !currentIds.has(job.id))]);
  const retainedIds = new Set(unique.map(job => job.id));
  unique.forEach(refreshCanonicalExam);
  return [...unique, ...bookmarked.filter(job => !retainedIds.has(job.id) && retainedIds.add(job.id))];
}

export function syncAllPortals(protectedBookmarkIds: Iterable<string | number> = [], options: { backgroundEnrich?: boolean } = {}): Promise<{ jobs: JobPosting[]; portals: PortalStatus[]; trending: TrendingItem[] }> {
  const ids = Array.from(protectedBookmarkIds, String);
  if (syncInFlight && syncPruned) return syncInFlight.then(() => syncAllPortals(ids, options));
  if (options.backgroundEnrich === false) syncBackgroundEnrich = false;
  for (const id of ids) syncProtectedIds.add(id);
  if (!syncInFlight) {
    syncInFlight = runPortalSync().finally(() => { syncInFlight = undefined; syncPruned = false; syncProtectedIds.clear(); syncBackgroundEnrich = true; });
  }
  return syncInFlight;
}

let syncBackgroundEnrich = true;

type RssItem = Partial<Record<'title' | 'link' | 'pubDate' | 'updated' | 'lastBuildDate' | 'description', unknown>>;

async function fetchPortalPage(url: string, hosts: readonly string[], timeoutMs: number) {
  const controller = new AbortController();
  const request: RequestInit = { redirect: 'manual', signal: controller.signal, headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' } };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const read = async () => {
    let target = url;
    for (let redirects = 0; ; redirects++) {
      const response = await fetch(target, request);
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const next = approvedUrl(response.headers.get('location') ?? undefined, target, hosts);
        if (!next || redirects >= 4) throw new Error('Invalid or unapproved portal redirect');
        target = next.href;
        continue;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return { body: await response.text(), portalUrl: target };
    }
  };
  try {
    return await Promise.race([read(), new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('Portal request timed out'));
        controller.abort();
      }, timeoutMs);
    })]);
  } finally { clearTimeout(timer); }
}

async function runPortalSync(): Promise<{ jobs: JobPosting[]; portals: PortalStatus[]; trending: TrendingItem[] }> {
  const syncStartedAt = Date.now();
  const saved = await readStore();
  const initialJobs = new Map(saved.jobs.map(job => [job.id, JSON.stringify(job)]));
  const results = await Promise.all(portals.map(async portal => {
    try {
      const adapter = officialAdapter(portal.id);
      const { body, portalUrl } = await fetchPortalPage(portal.url, adapter?.source.hosts ?? approvedPortalHosts, adapter ? 5000 : 10000);
      let jobs: JobPosting[];
      if (adapter) {
        let notices = adapter.parse(cheerio.load(body), portalUrl).slice(0, 60);
        if (portal.id === 'official-upsc') {
          notices = await Promise.all(notices.filter(notice => notice.sourceUrl && (daysLeft(officialDate(notice.end)) ?? -1) >= 0).map(async notice => {
            try {
              const detail = await fetchPortalPage(notice.sourceUrl!, adapter.source.hosts, 5000);
              return { ...notice, ...upscNoticeDetails(cheerio.load(detail.body), detail.portalUrl) };
            } catch {
              return notice;
            }
          }));
        }
        jobs = parseOfficialJobs(adapter.source, notices, portalUrl);
        if (portal.id === 'official-ncs' && !jobs.length) throw new Error('NCS government listings unavailable in page HTML');
      } else if (portal.id === 'free-job-alert-rss') {
        const parser = new XMLParser({ ignoreAttributes: true, parseTagValue: false, removeNSPrefix: true, trimValues: false });
        const feed: { rss?: { channel?: { item?: RssItem | RssItem[] } } } = parser.parse(body);
        const items = [feed.rss?.channel?.item ?? []].flat();
        const rssText = (value: unknown): string => {
          const field = Array.isArray(value) ? value[0] : value;
          return typeof field === 'string' ? field.trim() : '';
        };
        jobs = items.flatMap((item, index) => {
          if (!item || typeof item !== 'object') return [];
          const title = rssText(item.title);
          const link = rssText(item.link);
          const date = rssText(item.pubDate);
          const modified = rssText(item.updated) || rssText(item.lastBuildDate);
          const description = cheerio.load(rssText(item.description)).text().replace(/\s+/g, ' ').trim();
          const anchor = cheerio.load('<a></a>'); anchor('a').attr('href',link).text(title);
          return parseHtmlToJobs(anchor.html(), portal.name, portalUrl, true).map(job => {
            Object.assign(job, {summary: description || job.summary, lastDate: deadline(description) || job.lastDate, dateModified: modified || undefined, postedAt: date && !isNaN(Date.parse(date)) ? new Date(date).toISOString() : new Date(Date.now() - index).toISOString()});
            updateStatus(job);
            return job;
          }).filter(job => !expired(job));
        });
      } else if (portal.id === 'free-job-alert-trending') {
        const data: unknown = JSON.parse(body);
        const links: TrendingItem[] = [];
        const visit = (item: unknown): void => {
          if (Array.isArray(item)) return item.forEach(visit);
          if (!item || typeof item !== 'object') return;
          const record = item as Record<string, unknown>;
          const title = record.t ?? record.title ?? record.name; const url = record.u ?? record.url ?? record.link;
          if (typeof title === 'string' && typeof url === 'string') links.push({title,url,...(typeof record.v === 'number' ? {views:record.v} : {})});
          Object.values(record).forEach(value => { if (typeof value === 'object') visit(value); });
        }; visit(data);
        trendingItems = links;
        const markup = cheerio.load('<main></main>');
        links.forEach(link => markup('main').append(markup('<a></a>').attr('href',link.url).text(link.title)));
        jobs = parseHtmlToJobs(markup.html(), portal.name, portal.url);
      } else {
        const $ = cheerio.load(body);
        const baseUrl = portalUrl;
        const rows = parseLatestRows($, portal.name, baseUrl);
        jobs = portal.id === 'free-job-alert' && rows.length ? rows : deduplicateJobs([...rows, ...parseLoadedJobs($, portal.name, baseUrl)]);
      }
      if (!jobs.length) throw new Error('No job listings found');
      cache.set(portal.id, jobs);
      return { jobs, status: { ...portal, status: 'ok' as const, fetchedCount: jobs.length, lastSyncedAt: new Date().toISOString() } };
    } catch (error) {
      const jobs = saved.portalCache?.[portal.id] ?? cache.get(portal.id) ?? [];
      return { jobs, status: { ...portal, status: jobs.length ? 'cached' as const : 'error' as const, fetchedCount: jobs.length, lastSyncedAt: '', error: error instanceof Error ? error.message : String(error) } };
    }
  }));
  await updateStore(store => { store.portalCache = { ...store.portalCache, ...Object.fromEntries(results.map((result,i) => [portals[i].id,result.jobs])) }; if (results.find((r,i) => portals[i].id === 'free-job-alert-trending')?.status.status === 'ok') store.trending = trendingItems; });
  const okPortalNames = new Set(results.filter(result => result.status.status === 'ok').map(result => result.status.name));
  const freshSources = new Set(results.filter(result => result.status.status === 'ok').flatMap(result => result.jobs.map(jobSourceKey)));
  const jobs = mergeSyncedJobs(saved.jobs, results.flatMap(result => result.jobs), syncStartedAt, [...saved.bookmarks, ...syncProtectedIds], okPortalNames);
  const retained = jobs;
  const now = Date.now();
  const candidates = retained.filter(job => !job.enrichedAt && job.status !== 'result' && job.status !== 'admit_card' && supportsEnrichment(job.sourceUrl) && (enrichmentRetryAt.get(job.id) ?? 0) <= now).sort((a,b) => (enrichmentRetryAt.get(a.id) ?? 0) - (enrichmentRetryAt.get(b.id) ?? 0) || Date.parse(b.postedAt) - Date.parse(a.postedAt)).slice(0,15);
  const enrichmentDeadline = Date.now() + 12000;
  const enrichmentController = new AbortController();
  for (let i = 0; i < candidates.length; i += 2) {
    if (i && !process.env.VITEST) await new Promise(resolve => setTimeout(resolve, 350));
    const remaining = enrichmentDeadline - Date.now();
    if (remaining <= 0) break;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const batch = candidates.slice(i, i + 2);
    const enriched = await Promise.race([
      Promise.all(batch.map(job => enrichJobDetail(job, enrichmentController.signal))),
      new Promise<null>(resolve => { timeout = setTimeout(() => { enrichmentController.abort(); resolve(null); }, remaining); }),
    ]).catch(() => null);
    clearTimeout(timeout);
    if (!enriched) {
      for (const candidate of batch) enrichmentRetryAt.set(candidate.id, Date.now() + enrichmentCooldown);
      break;
    }
    for (let j = 0; j < enriched.length; j++) {
      const candidate = candidates[i + j];
      Object.assign(candidate, enriched[j]);
      if (candidate.enrichedAt) enrichmentRetryAt.delete(candidate.id);
      else enrichmentRetryAt.set(candidate.id, Date.now() + enrichmentCooldown);
    }
  }
  const trending = results.find((r,i) => portals[i].id === 'free-job-alert-trending')?.status.status === 'ok' ? trendingItems : saved.trending ?? [];
  trendingItems = trending;
  let prunedJobs = new Map<string, JobPosting>();
  const updated = await updateStore(store => {
    syncPruned = true;
    const previousJobs = new Map([...saved.jobs, ...store.jobs].map(job => [job.id, job]));
    const currentIds = new Set(store.jobs.map(job => job.id));
    for (const id of syncProtectedIds) {
      const job = recentlyPrunedJobs.get(id);
      if (job && !currentIds.has(id)) store.jobs.push(job);
    }
    const changedDuringSync = new Set(store.jobs.filter(job => initialJobs.has(job.id) && initialJobs.get(job.id) !== JSON.stringify(job)).map(job => job.id));
    const changedFieldsById = new Map<string, Set<string>>();
    for (const job of store.jobs) {
      if (!changedDuringSync.has(job.id)) continue;
      const initial = JSON.parse(initialJobs.get(job.id)!) as JobPosting;
      const keys = new Set([...Object.keys(initial), ...Object.keys(job)]);
      changedFieldsById.set(job.id, new Set([...keys].filter(key => JSON.stringify(initial[key as keyof JobPosting]) !== JSON.stringify(job[key as keyof JobPosting]))));
    }
    store.jobs = mergeSyncedJobs(store.jobs, retained, syncStartedAt, [...store.bookmarks, ...syncProtectedIds], okPortalNames, new Set(initialJobs.keys()), changedDuringSync, changedFieldsById).filter(job => (store.bookmarks.includes(job.id) || syncProtectedIds.has(job.id)) || (!expired(job) && (!initialJobs.has(job.id) || changedDuringSync.has(job.id) || !okPortalNames.has(job.sourcePortal) || freshSources.has(jobSourceKey(job)) || !staleUndated(job))));
    const retainedIds = new Set(store.jobs.map(job => job.id));
    prunedJobs = new Map([...previousJobs].filter(([id]) => !retainedIds.has(id)));
    for (const job of store.jobs) { const item = trending.find(t => t.url === job.sourceUrl); job.isTrending = !!item; job.trendingScore = item?.views; }
  });
  recentlyPrunedJobs = prunedJobs;
  if (syncBackgroundEnrich && !process.env.VITEST) setTimeout(() => { void enrichPendingJobs().catch(error => console.error('Background enrichment failed:', error)); }, 0);
  return { jobs: updated.jobs, portals: results.map(result => result.status), trending };
}

let backgroundEnrichment: Promise<void> | undefined;
let backgroundEnrichController: AbortController | undefined;
let backgroundEnrichRemaining = Infinity;
export function enrichPendingJobs(options: { maxJobs?: number; maxDurationMs?: number } = {}): Promise<void> {
  const deadline = options.maxDurationMs === undefined ? Infinity : Date.now() + Math.max(0, options.maxDurationMs);
  if (backgroundEnrichment) backgroundEnrichRemaining = Math.min(backgroundEnrichRemaining, Math.max(0, options.maxJobs ?? Infinity));
  if (!backgroundEnrichment) {
    backgroundEnrichRemaining = Math.max(0, options.maxJobs ?? Infinity);
    const controller = backgroundEnrichController = new AbortController();
    backgroundEnrichment = (async () => {
    const store = await readStore();
    const now = Date.now();
    const needsDetails = (job: JobPosting) => !job.lastDate || !job.qualification.length || (!job.applyUrl && !job.notificationUrl);
    const candidates = store.jobs.filter(job => !job.enrichedAt && supportsEnrichment(job.sourceUrl) && (enrichmentRetryAt.get(job.id) ?? 0) <= now).sort((a, b) => (a.enrichAttemptedAt ? Date.parse(a.enrichAttemptedAt) : 0) - (b.enrichAttemptedAt ? Date.parse(b.enrichAttemptedAt) : 0) || Number(needsDetails(b)) - Number(needsDetails(a)));
    for (let i = 0; i < candidates.length && backgroundEnrichRemaining > 0 && Date.now() < deadline;) {
      if (i) await new Promise(resolve => setTimeout(resolve, 350));
      if (Date.now() >= deadline || controller.signal.aborted) break;
      const batch = candidates.slice(i, i + Math.min(2, backgroundEnrichRemaining));
      i += batch.length;
      backgroundEnrichRemaining -= batch.length;
      const enriched = await Promise.all(batch.map(job => enrichJobDetail(job, controller.signal)));
      if (controller.signal.aborted) break;
      await updateStore(current => {
        for (let j = 0; j < batch.length; j++) {
          const index = current.jobs.findIndex(job => job.id === batch[j].id);
          if (index >= 0 && JSON.stringify(current.jobs[index]) === JSON.stringify(batch[j])) current.jobs[index] = enriched[j];
          if (index >= 0 && !enriched[j].enrichedAt && !controller.signal.aborted && !current.jobs[index].enrichedAt) current.jobs[index].enrichAttemptedAt = new Date().toISOString();
          if (enriched[j].enrichedAt) enrichmentRetryAt.delete(batch[j].id);
          else enrichmentRetryAt.set(batch[j].id, Date.now() + enrichmentCooldown);
        }
      });
    }
    })().finally(() => { backgroundEnrichment = undefined; backgroundEnrichController = undefined; });
  }
  if (options.maxDurationMs === undefined) return backgroundEnrichment;
  const running = backgroundEnrichment;
  const controller = backgroundEnrichController!;
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { controller.abort(); }, Math.max(0, deadline - Date.now()));
    running.then(() => { clearTimeout(timer); resolve(); }, error => { clearTimeout(timer); reject(error); });
  });
}

function officialUrl(url: URL): string {
  if (url.protocol === 'http:' && /(?:^|\.)(?:gov|nic)\.in\.?$/i.test(url.hostname)) url.protocol = 'https:';
  return url.href;
}

export async function enrichJobDetail(job: JobPosting, signal?: AbortSignal): Promise<JobPosting> {
  const timeoutSignal = AbortSignal.timeout(5000);
  try {
    let url = new URL(job.sourceUrl);
    if (!supportsEnrichment(job.sourceUrl)) return job;
    if (job.enrichedAt) return job;
    const fetchSignal = signal ? AbortSignal.any([timeoutSignal, signal]) : timeoutSignal;
    let response: Response;
    for (let redirects = 0; ; redirects++) {
      response = await fetch(url, { redirect: 'manual', signal: fetchSignal, headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', Accept: 'text/html' } });
      if (response.status < 300 || response.status >= 400) break;
      const location = response.headers.get('location');
      if (!location || redirects >= 3) return job;
      const target = approvedUrl(location, url, approvedPortalHosts);
      if (!target) return job;
      url = target;
    }
    if (!response.ok) return job;
    const html = await response.text();
    const $ = cheerio.load(html);
    const enriched: JobPosting = { ...job, applyUrl: job.applyUrl === job.sourceUrl ? '' : job.applyUrl, notificationUrl: job.notificationUrl === job.sourceUrl ? '' : job.notificationUrl };
    let hadDeterministicSummary = false;
    const jobStructured: string[] = [];
    const postings: any[] = [];
    const words = (value: string) => value.toLowerCase().match(/[a-z0-9]+/g) ?? [];
    const titleWords = words(job.title).filter(word => word.length > 2);
    const similarity = (value: string) => {
      const tokens = new Set(words(value));
      return titleWords.filter(word => tokens.has(word)).length / Math.max(titleWords.length, 1);
    };
    const containers = $('article, main, .entry-content, .post-content').toArray()
      .filter(el => !$(el).closest('aside, nav, header, footer, [role="complementary"], .sidebar, .related-posts, .related-post').length);
    const primary = containers.sort((a, b) => similarity(textForMatch(b)) - similarity(textForMatch(a)) || $(b).parents().length - $(a).parents().length)[0];
    function textForMatch(el: any): string { return $(el).find('h1, h2').first().text() || $(el).text(); }
    const content = primary ? $(primary).clone() : $('body').clone();
    content.find('aside, nav, header, footer, [role="complementary"], .sidebar, .related-posts, .related-post').remove();
    $('script[type="application/ld+json"]').each((_, el) => {
      try {
        const visit = (item: any): void => {
          if (Array.isArray(item)) return item.forEach(visit);
          if (!item || typeof item !== 'object') return;
          if ([item['@type']].flat().includes('JobPosting')) {
            postings.push(item);
          }
          if (item['@graph']) visit(item['@graph']);
        };
        visit(JSON.parse($(el).html() || '{}'));
      } catch { /* Ignore malformed structured data. */ }
    });
    const genericTitleWords = new Set('recruitment online form post posts vacancy vacancies notification exam job jobs apply for and the with date result admit card answer key syllabus latest update new'.split(' '));
    const distinctive = titleWords.filter(word => !genericTitleWords.has(word) && !/^20\d{2}$/.test(word));
    const distinctWords = distinctive.length ? distinctive : titleWords;
    const postingScore = (item: any) => {
      let score = typeof item.title === 'string' ? similarity(item.title) : 0;
      const org = typeof item.hiringOrganization === 'string' ? item.hiringOrganization : item.hiringOrganization?.name;
      if (typeof org === 'string' && org.length > 2 && job.organization.toLowerCase() === org.toLowerCase()) score += 1;
      let urlMatch = false;
      for (const candidate of [item.url, item['@id']]) {
        if (typeof candidate !== 'string') continue;
        try { if (canonicalSourceUrl(new URL(candidate, url).href) === canonicalSourceUrl(job.sourceUrl)) { score += 2; urlMatch = true; } } catch { /* Ignore invalid URL. */ }
      }
      const tokens = new Set(words(typeof item.title === 'string' ? item.title : ''));
      const matchedDistinct = distinctWords.filter(word => tokens.has(word));
      const titleMatch = matchedDistinct.length > 0 && matchedDistinct.length >= Math.min(2, distinctWords.length) && matchedDistinct.length / distinctWords.length >= 0.5;
      return urlMatch || titleMatch ? score : -1;
    };
    const ranked = postings.map(item => ({ item, score: postingScore(item) })).sort((a, b) => b.score - a.score);
    const selected = ranked[0]?.score >= 0 ? ranked[0]?.item : undefined;
    if (selected) {
      const item = selected;
      jobStructured.push(JSON.stringify(item));
      if (typeof item.hiringOrganization?.sameAs === 'string') { try { const u = new URL(item.hiringOrganization.sameAs); if (/^https?:$/.test(u.protocol) && !isAggregatorHost(u.hostname)) enriched.officialSiteUrl = officialUrl(u); } catch { /* Ignore invalid URL. */ } }
      if (typeof item.dateModified === 'string') enriched.dateModified = item.dateModified;
      if (typeof item.validThrough === 'string' && !enriched.lastDate && parseDate(item.validThrough)) enriched.lastDate = parseDate(item.validThrough);
      if (item.datePublished && !isNaN(Date.parse(item.datePublished))) enriched.postedAt = new Date(item.datePublished).toISOString();
      const summary = item.description ?? item.summary;
      if (typeof summary === 'string' && cheerio.load(summary).text().trim()) {
        enriched.summary = (cheerio.load(summary).text().replace(/\s+/g, ' ').trim().split(/\s+(?=Check the vacancy details|Read the complete)/i)[0].match(/[^.!?]+[.!?]+|[^.!?]+$/g) || []).slice(0, 2).map(sentence => sentence.trim()).join(' ').trim();
        hadDeterministicSummary = true;
      }
      const org = typeof item.hiringOrganization === 'string' ? item.hiringOrganization : item.hiringOrganization?.name;
      if (typeof org === 'string' && org.trim()) enriched.organization = org.trim();
    }
    const text = (element: any) => $(element).text().replace(/\s+/g, ' ').trim();
    const dateRows: {label:string; date:string}[] = [];
    const vacancyRows: {label:string; value:string}[] = [];
    const feeRows: {label:string; value:string}[] = [];
    const salaryLabel = /\bsalary\b|\bpay\s*(?:scale|band|level|matrix|grade|commission)\b|\b(?:basic|grade)\s*pay\b|^pay$|\bremuneration\b|\bstipend\b|\bemoluments?\b/i;
    const inferRowContext = (label: string, value = '', existingContext = '') => {
      if (/^(?:last|closing|end|start|begin|opening|exam(?:ination)?|admit\s*card|result|advertisement|release|apply|application)\b.*\bdate\b|\bdate\b.*\b(?:exam|apply|start|close|end)\b|\b(?:last|closing|end|start|exam)\s*date\b/i.test(label)) return 'Important Dates';
      if (!salaryLabel.test(label) && (
        /\bfees?\b/i.test(label) || (!/\b(?:vacanc\w*|important dates|selection|eligibility|age limit|exam(?:ination)? cent(?:er|re)s?|document)\b/i.test(existingContext) &&
          /\b(?:gen(?:eral)?|ur|obc|ews|sc(?:\/st)?|st|pwbd?|ph|female|ex[- ]servicemen|all\s*categor(?:y|ies))\b/i.test(label) &&
          (/application fee/i.test(existingContext) || ((!existingContext || /overview/i.test(existingContext)) && /(?:rs\.?|₹|\binr\b|\bnil\b|\bfree\b|exempt)/i.test(value)))
        )
      )) return 'Application Fee';
      return '';
    };
    const addPair = (pair: {label:string; value:string}, context: string) => {
      const {label, value} = pair;
      if (!value || /^(?:view appendix|page(?: no| number)?|contents?)\b/i.test(label) || /^(?:view appendix|page\s*\d)/i.test(value)) return;
      if (/^(?:advertisement|advt)\s*(?:no|number)/i.test(label)) enriched.advtNo = value;
      if (salaryLabel.test(label)) enriched.salary = value;
      if (/apply mode|mode of application/i.test(label)) enriched.applyMode = value;
      if (/selection process|how.*select|mode of selection/i.test(label) && !/view appendix/i.test(value)) enriched.selectionProcess = value.split(/\s*(?:,|;|→)\s*/).filter(Boolean);
      const date = /last|closing|end|deadline|due/i.test(label) ? extractDeadlineFromCell(value) : parseDate(value);
      if (/important dates/i.test(context) && !/advertisement|panel year|vacanc|salary/i.test(label) && date) dateRows.push({label, date});
      if ((/vacancy details/i.test(context) || /total vacanc/i.test(label)) && /^\s*[\d,]+\s*$/.test(value) && !/date|fee|category.wise vacancy details|page|advertisement|panel year|salary/i.test(label) && !salaryLabel.test(label)) vacancyRows.push(pair);
      if (/application fee/i.test(context) && /\d|nil|free|exempt/i.test(value) && !/^\s*\d+\s*[-–]\s*\d+\s*$/.test(value) && !salaryLabel.test(label) && !/date|advertisement|advt|panel year|total vacanc|ctc|allowance|page/i.test(label)) feeRows.push(pair);
    };
    const sectionKeywords = /important dates|vacancy details|application fee|selection process|how.*select|mode of selection|age limit|qualification|important links/i;
    const isIndexTable = (table: any) => {
      const rows = $(table).find('tr').toArray().map(row => $(row).children('th,td').toArray().map(text).filter(Boolean));
      if (rows.some(cells => cells.some(cell => /^(?:page\s*(?:no\.?|number)|index)$/i.test(cell)))) return true;
      const values = rows.filter(cells => cells.length >= 2).map(cells => cells[cells.length - 1]);
      return values.length >= 2 && values.every(value => /^\d{1,3}(?:\s*[-–]\s*\d{1,3})?$/.test(value)) && values.some(value => /[-–]/.test(value));
    };
    content.find('table').each((_, table) => {
      if (isIndexTable(table)) return;
      let section = text($(table).prevAll('h2, h3, h4, strong').first()) || text($(table).closest('figure').prevAll('h2, h3, h4, strong').first());
      let fallbackSection = !section;
      let vacancyColumn = -1;
      if (!section) section = text($(table).find('tr').first());
      $(table).find('tr').each((_, row) => {
        const rowCells = $(row).children('th,td').toArray().map(text);
        const cells = rowCells.filter(Boolean);
        if (!cells.length) return;
        const heading = cells.join(' ');
        const headerRow = $(row).children('td').length === 0 && $(row).children('th').length > 0;
        if (headerRow && /\b(?:event|schedule)\b.*\bdate\b/i.test(heading)) { section = 'Important Dates'; fallbackSection = false; vacancyColumn = -1; }
        else if (headerRow && /\b(?:post|category)\b.*\bvacanc/i.test(heading)) { section = 'Vacancy Details'; fallbackSection = false; vacancyColumn = rowCells.findIndex(cell => /\bvacanc/i.test(cell)); }
        else if ((cells.length === 1 || headerRow) && sectionKeywords.test(heading)) { section = heading; fallbackSection = false; vacancyColumn = -1; }
        const listCells = $(row).children('td').filter((_, cell) => $(cell).find('ul li, ol li').length > 0);
        if (cells.length > 1 && listCells.length) {
          let extracted = false;
          const nonListCells = $(row).children('th,td').toArray().filter(cell => !$(cell).find('ul li, ol li').length);
          const cleanLabel = (value: string) => value.replace(/\s*:\s*$/, '').trim();
          const isPureLabel = (raw: string) => Boolean(cleanLabel(raw)) && !/:\s*\S/.test(raw) && !/^\s*(?:rs\.?|₹|inr)?\s*[\d,]+(?:\.\d+)?\s*(?:\/-)?\s*$/i.test(raw) && !/₹/.test(raw) && !parseDate(raw);
          const associatedLabels = new Map<any, any>();
          listCells.each((_, cell) => {
            const prev = $(cell).prev('td,th')[0];
            if (prev && nonListCells.includes(prev) && isPureLabel(text(prev))) associatedLabels.set(cell, prev);
            else if (listCells.length === 1 && nonListCells.length === 1 && isPureLabel(text(nonListCells[0]))) associatedLabels.set(cell, nonListCells[0]);
          });
          const remainingCells = nonListCells.filter(cell => ![...associatedLabels.values()].includes(cell)).map(text).filter(Boolean);
          const selectionItems: string[] = [];
          listCells.each((_, cell) => {
            const cellHeading = text($(cell).find('strong, b, h2, h3, h4').not('li, li *').first());
            const effectiveCellHeading = sectionKeywords.test(cellHeading) ? cellHeading : '';
            const rowLabel = associatedLabels.has(cell) ? cleanLabel(text(associatedLabels.get(cell))) : '';
            const explicitRowContext = inferRowContext(rowLabel) || (/selection process|vacancy details/i.test(rowLabel) ? rowLabel : '');
            $(cell).find('ul li, ol li').each((_, li) => {
              const item = text(li);
              if (/\bselection\s*process\b|how.*select|mode of selection/i.test(explicitRowContext || effectiveCellHeading || section) && item && !/^(?:view appendix|page\s*\d|contents?)\b/i.test(item)) selectionItems.push(item);
              const [label, ...value] = item.split(/\s*:\s*/);
              if (value.length && value.join(': ').trim()) {
                const itemValue = value.join(': ');
                const existingContext = explicitRowContext || effectiveCellHeading || (fallbackSection ? '' : section);
                const inferredItemContext = inferRowContext(label, itemValue, existingContext);
                addPair({ label, value: itemValue }, explicitRowContext || effectiveCellHeading || inferredItemContext || inferRowContext(rowLabel, itemValue, existingContext) || section);
                extracted = true;
              } else if (!value.length && rowLabel && item) {
                const context = explicitRowContext || effectiveCellHeading || section;
                if (!/selection process|how.*select|mode of selection/i.test(rowLabel)) {
                  addPair({ label: rowLabel, value: item }, explicitRowContext || effectiveCellHeading || inferRowContext(rowLabel, item, fallbackSection ? '' : section) || context);
                }
                extracted = true;
              }
            });
          });
          if (selectionItems.length) enriched.selectionProcess = [...new Set([...enriched.selectionProcess, ...selectionItems])];
          if (extracted || (remainingCells.length && cells.length > 2)) {
            for (let i = 0; i < remainingCells.length; i++) {
              const parts = remainingCells[i].split(/\s*:\s*/);
              const label = parts.shift() || '';
              const value = parts.length ? parts.join(': ') : remainingCells[++i] || '';
              const inferred = inferRowContext(label, value, fallbackSection ? '' : section);
              addPair({ label, value }, inferred || section);
            }
            return;
          }
        }
        const context = section;
        const pairs = cells.length >= 2 ? [{ label: cells[0], value: !headerRow && /vacancy details/i.test(context) && vacancyColumn > 0 ? rowCells[vacancyColumn] || '' : cells.slice(1).join(' ') }] : $(row).find('li').toArray().map(li => {
          const value = text(li); const parts = value.split(/\s*:\s*/); return { label: parts.shift() || '', value: parts.join(': ') };
        });
        for (const pair of pairs) addPair(pair, context);
      });
    });
    content.find('h2, h3, h4, strong').not('table *').each((_, heading) => {
      const section = text(heading);
      if (!/important dates|vacancy details|application fee|selection process|how.*select|mode of selection/i.test(section)) return;
      $(heading).nextUntil('h2, h3, h4, strong').filter('ul, ol').each((_, list) => {
        const items = $(list).children('li').toArray().map(text).filter(Boolean);
        if (/selection process|how.*select|mode of selection/i.test(section) && items.length) enriched.selectionProcess = items.filter(item => !/view appendix/i.test(item));
        for (const item of items) {
          const [label, ...value] = item.split(/\s*:\s*/);
          addPair({ label, value: value.join(': ') }, section);
        }
      });
    });
    if (dateRows.length) {
      enriched.importantDates = deduplicateDates(dateRows);
      enriched.lastDate = dateRows.find(row => !/\b(?:exam(?:ination)?|admit\s*card|result|fee|correction|objection)\b/i.test(row.label) && /last|closing|end|deadline|due/i.test(row.label))?.date || enriched.lastDate;
      enriched.startDate = dateRows.find(row => /start|begin|opening/i.test(row.label))?.date || enriched.startDate;
    }
    const pageText = text(content);
    enriched.lastDate ||= deadline(enriched.summary) || deadline(pageText);
    if (vacancyRows.length) {
      enriched.vacancyBreakdown = vacancyRows;
      const total = vacancyRows.find(row => /total/i.test(row.label));
      if (total) enriched.vacancies = Number(total.value.match(/[\d,]+/)?.[0].replace(/,/g, '') || 0);
      else if (vacancyRows.length === 1 && /^\s*[\d,]+\s*$/.test(vacancyRows[0].value)) enriched.vacancies = Number(vacancyRows[0].value.replace(/,/g, ''));
    }
    if (!enriched.vacancies) {
      const count = titleVacancies(job.title) || Number(job.title.match(/\btotal\s*:\s*(\d[\d,]*)\b/i)?.[1].replace(/,/g, '') || 0);
      if (count) enriched.vacancies = count;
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
    const qualifications = qualificationsFromText(pageText);
    if (qualifications.length) enriched.qualification = qualifications;
    for (const [pattern, key] of [[/advertisement (?:no|number)\.?\s*:\s*([^|\n]+)/i, 'advtNo'], [/salary\s*:\s*([^|\n]+)/i, 'salary'], [/apply mode\s*:\s*([^|\n]+)/i, 'applyMode']] as const) {
      const match = pageText.match(pattern); if (match) enriched[key] = match[1].trim();
    }
    content.find('table').each((_, table) => {
      if (isIndexTable(table)) return;
      const heading = text($(table).prevAll('h2, h3, h4, strong').first()) || text($(table).closest('figure').prevAll('h2, h3, h4, strong').first()) || text($(table).find('tr').first());
      if (!/selection process|how.*select|mode of selection/i.test(heading)) return;
      const steps = $(table).find('li').toArray().filter(li => {
        const cell = $(li).closest('td, th');
        const rowLabel = text(cell.prev('td, th'));
        const cellHeading = text(cell.find('strong, b, h2, h3, h4').not('li, li *').first());
        const context = inferRowContext(rowLabel) || (sectionKeywords.test(rowLabel) ? rowLabel : '') || (sectionKeywords.test(cellHeading) ? cellHeading : '') || heading;
        return /\bselection\s*process\b|how.*select|mode of selection/i.test(context);
      }).map(text).filter(step => Boolean(step) && !/view appendix/i.test(step));
      if (steps.length) enriched.selectionProcess = steps;
    });
    content.find('a[href]').each((_, el) => {
        const label = `${text(el)} ${text($(el).closest('tr'))}`;
        try {
          const link = new URL($(el).attr('href')!, url);
          if (!/^https?:$/.test(link.protocol) || (isAggregatorHost(link.hostname) || /(^|\.)(facebook\.com|twitter\.com|whatsapp\.com|telegram\.me|t\.me)$/i.test(link.hostname))) return;
          if (/apply|application|registration|portal/i.test(label) && !/\.pdf(?:$|[?#])/i.test(link.href) && !/notification|advertisement/i.test(text(el))) enriched.applyUrl = officialUrl(link);
          else if (/notification|official pdf|advertisement/i.test(label) || /\.pdf(?:$|[?#])/i.test(link.href)) enriched.notificationUrl = officialUrl(link);
          else if (/official (?:website|site)/i.test(label)) enriched.officialSiteUrl = officialUrl(link);
        } catch { /* Ignore invalid links. */ }
    });
    let extractionCompleted = true;
    if (!hadDeterministicSummary || !enriched.lastDate || !enriched.qualification.length || (!enriched.applyUrl && !enriched.notificationUrl)) {
      let cleanArticle: { html: string; text: string };
      try { cleanArticle = extractArticle($.html(content)); } catch { cleanArticle = { html: '', text: '' }; }
      const article = cheerio.load(cleanArticle.html);
      const externalLinks = article('a[href]').toArray().flatMap(el => { try { const u = new URL(article(el).attr('href')!, url); return /^https?:$/.test(u.protocol) && !isAggregatorHost(u.hostname) && !/(^|\.)(whatsapp\.com|t\.me)$/i.test(u.hostname) ? [`${text(el)}: ${u.href}`] : []; } catch { return []; } }).slice(0,20).join(' ');
      const sections = article('table').toArray().filter(el => !isIndexTable(el)).filter(el => /overview|important dates|vacancy|eligibility|age limit|application fee|selection process/i.test(text(el))).map(el => text(el)).join(' ');
      const paragraphs = article('p').not('table p').toArray().filter(el => /eligib|qualif|age|last date|closing date|deadline|vacanc|posts?|overview|recruitment|application/i.test(`${text(el)} ${text($(el).prevAll('h1, h2, h3, h4').first())}`)).map(el => text(el)).join(' ');
      const core = `${jobStructured.join(' ')} ${sections} ${externalLinks} ${paragraphs} ${cleanArticle.text.trim() || content.text()}`.replace(/\s+/g, ' ').slice(0, 3200);
      const extracted = await extractWithFreeLlmBridge(core, {title:job.title,url:job.sourceUrl,pdfUrl:enriched.notificationUrl || undefined}, signal);
      extractionCompleted = extracted !== null;
      if (extracted) {
        if (!hadDeterministicSummary && extracted.summary.trim()) enriched.summary = extracted.summary;
        enriched.lastDate ||= extracted.lastDate;
        if (!enriched.qualification.length) enriched.qualification = extracted.qualification;
        enriched.minAge ||= extracted.minAge;
        enriched.maxAge ||= extracted.maxAge;
        enriched.vacancies ||= extracted.vacancies;
        enriched.examDate ||= extracted.examDate;
        if (!enriched.importantDates?.length) enriched.importantDates = extracted.importantDates;
        if (!enriched.vacancyBreakdown?.length) enriched.vacancyBreakdown = extracted.vacancyBreakdown;
        if (!enriched.fees?.length) enriched.fees = extracted.fees;
        if (!enriched.selectionProcess.length) enriched.selectionProcess = extracted.selectionProcess;
        // Only accept links already present on the article.
        const links = new Set(content.find('a[href]').toArray().flatMap(el => { try { return [new URL($(el).attr('href')!,url).href]; } catch { return []; } }));
        const official = (link?:string) => { try { const u = new URL(link || ''); return /^https?:$/.test(u.protocol) && !isAggregatorHost(u.hostname) && !/(^|\.)(whatsapp\.com|t\.me)$/i.test(u.hostname) && links.has(u.href) ? officialUrl(u) : ''; } catch { return ''; } };
        const candidateApply = official(extracted.officialApplyUrl);
        const candidatePdf = official(extracted.officialNotificationPdf);
        if (candidateApply && !/\.pdf(?:$|[?#])/i.test(candidateApply) && /apply|application|registration|portal/i.test(candidateApply)) enriched.applyUrl ||= candidateApply;
        if (candidatePdf && /\.pdf(?:$|[?#])|advertisement/i.test(candidatePdf)) enriched.notificationUrl ||= candidatePdf;
        enriched.officialSiteUrl ||= official(extracted.officialSiteUrl) || undefined;
      }
    }
    preserveOfficialFields(enriched, officialFields(job));
    enriched.summary ||= `${enriched.organization} published ${enriched.title}.${enriched.lastDate ? ` The application deadline is ${enriched.lastDate}.` : ''}`;
    if (extractionCompleted) enriched.enrichedAt = new Date().toISOString();
    if (job.lastDate !== enriched.lastDate || job.startDate !== enriched.startDate) updateStatus(enriched);
    if (enriched.salary && /information is available in the notification|salary.*pay scale.*selection procedure/i.test(enriched.salary)) enriched.salary = undefined;
    refreshCanonicalExam(enriched);
    return enriched;
  } catch { return job; }
}
