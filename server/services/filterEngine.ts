import MiniSearch from 'minisearch';
import type { AspirantProfile, FilterQuery, JobPosting } from '../types.js';
import { qualificationMatches } from './qualification.js';
import { effectiveMaxAge } from './relaxation.js';
const indexes = new WeakMap<JobPosting[], { index: MiniSearch; signature: string }>();
function isDeadlineExpired(lastDate: string | undefined, today: string, nowMs: number): boolean {
 const trimmed = (lastDate ?? '').trim();
 if (!trimmed) return false;
 const iso = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?$/i.exec(trimmed);
 if (iso) {
  const parsed = Date.parse(`${iso[1]}T${iso[2]}${iso[3] || '+05:30'}`);
  if (Number.isFinite(parsed)) return nowMs > parsed;
 }
 if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed < today;
 const parsed = Date.parse(trimmed);
 if (Number.isFinite(parsed) && /\d{1,2}:\d{2}/.test(trimmed)) return nowMs > parsed;
 return trimmed < today;
}

const matchesStatus = (job: JobPosting, target: string | undefined, today: string, nowMs: number): boolean => {
 if (!target) return true;
 const norm = target.trim().toLowerCase().replace(/[\s-]+/g, '_');
 if (norm === 'confirmed_open') {
  if (!['active', 'closing_soon'].includes(job.status)) return false;
  if (job.startDate && isDeadlineFuture(job.startDate, today, nowMs)) return false;
  return !isDeadlineExpired(job.lastDate, today, nowMs);
 }
 if (norm === 'openings') return ['active', 'closing_soon', 'upcoming', 'unverified'].includes(job.status);
 return job.status.toLowerCase() === target.toLowerCase();
};

function isDeadlineFuture(startDate: string, today: string, nowMs: number): boolean {
 const trimmed = startDate.trim();
 if (!trimmed) return false;
 const iso = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?$/i.exec(trimmed);
 if (iso) {
  const parsed = Date.parse(`${iso[1]}T${iso[2]}${iso[3] || '+05:30'}`);
  if (Number.isFinite(parsed)) return nowMs < parsed;
 }
 if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed > today;
 return trimmed > today;
}

export function filterJobs(jobs: JobPosting[], q: FilterQuery & {hideExpired?:boolean}): JobPosting[] {
 const eq=(a:string,b?:string)=>!b || a.toLowerCase()===b.toLowerCase();
 const nowMs = Date.now();
 const today=new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(nowMs));
 const query=q.q?.trim().toLowerCase() || '';
 const signature = query.length > 1 ? JSON.stringify(jobs.map(j => [j.id, j.title, j.organization, j.advtNo, j.summary, j.state])) : '';
 const cached = indexes.get(jobs);
 let index = cached?.signature === signature ? cached.index : undefined;
 if (query.length > 1 && !index) {
  index = new MiniSearch({fields:['title','organization','advtNo','summary','state'], idField:'searchId'});
  index.addAll(jobs.map((job, searchId) => ({...job, searchId})));
  indexes.set(jobs, { index, signature });
 }
 const matches = new Set(query.length > 1 && index ? index.search(query, {prefix:true, fuzzy:0.2, boost:{title:3, organization:2, advtNo:2, summary:1, state:1}}).map(hit => hit.id) : []);
 // Fallback matching tokenizes the query on non-alphanumeric separators, so
 // "rrb-group-d" matches "RRB Group D" just like "rrb group d".
 const queryTokens = query ? query.split(/[^\p{L}\p{N}]+/u).filter(Boolean) : [];
 const matchesCategory = (job: JobPosting, target?: string) => eq(job.category, target) || Boolean(target && job.categories?.some(c => eq(c, target)));
 const result=jobs.filter((j, i)=>(!q.hideExpired || j.status==='result' || j.status==='admit_card' || j.status==='answer_key' || j.status==='syllabus' || (!['closed', 'expired'].includes(j.status) && !isDeadlineExpired(j.lastDate, today, nowMs))) && (!query || matches.has(i) || queryTokens.every(token => [j.title,j.organization,j.state,j.category,j.advtNo,j.summary].some(v=>v?.toLowerCase().includes(token)))) && (q.level?.toLowerCase()==='all' || eq(j.level,q.level)) && (eq(j.state,q.state) || (!!q.state && !!q.includeNational && (j.level==='national' || eq(j.state,'All India')))) && matchesCategory(j,q.category) && (!q.categories?.length || q.categories.some(c=>matchesCategory(j,c))) && (!q.center || j.examCenters.some(c=>eq(c,q.center))) && (!q.qualification || qualificationMatches(j.qualification, q.qualification)) && (q.age===undefined || (!j.minAge || !j.maxAge || (q.age>=j.minAge && q.age<=effectiveMaxAge(j, q.reservation)))) && (!q.women || (q.women==='friendly' ? (j.womenFriendly || j.womenOnly) : !!j.womenOnly)) && matchesStatus(j,q.status,today,nowMs) && (!q.bookmarkedOnly || q.bookmarks?.includes(j.id)));
 return result.sort((a,b)=>q.sort==='deadline' || q.sort==='lastDate' ? a.lastDate.localeCompare(b.lastDate) : q.sort==='vacancies' ? b.vacancies-a.vacancies : b.postedAt.localeCompare(a.postedAt));
}
export function computeMatchScore(job:JobPosting, profile:AspirantProfile):number { let score=0; if(profile.targetCategories.includes(job.category) || job.categories?.some(c=>profile.targetCategories.includes(c))) score+=30; if(job.state==='All India'||job.state===profile.homeState) score+=25; if(job.examCenters.some(c=>profile.preferredCenters.includes(c))) score+=20; if(profile.age!==undefined&&profile.age>=job.minAge&&profile.age<=effectiveMaxAge(job,profile.reservation)) score+=15; if(profile.qualification&&qualificationMatches(job.qualification,profile.qualification)) score+=10; return score; }
export function getFacets(jobs:JobPosting[]) { const facets:Record<string,Record<string,number>>={state:{},category:{},level:{},qualification:{},examCenter:{},status:{},women:{friendly:0,only:0}}; for(const j of jobs) for(const [key,values] of Object.entries({state:[j.state],category:[j.category, ...(j.categories ?? [])],level:[j.level],qualification:j.qualification,examCenter:j.examCenters,status:[j.status]})) for(const v of new Set(values)) facets[key][v]=(facets[key][v]||0)+1; for(const j of jobs){if(j.womenFriendly||j.womenOnly)facets.women.friendly++;if(j.womenOnly)facets.women.only++;} return facets; }
