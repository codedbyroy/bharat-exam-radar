import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { seedJobs } from '../data/seedJobs.js';
import { detectExamPhase } from './canonicalExam.js';
import type { AspirantProfile, JobPosting, PortalStatus, TrendingItem } from '../types.js';
export interface Store { jobs:JobPosting[]; bookmarks:string[]; profile:AspirantProfile; portalStatuses:PortalStatus[]; portalCache?:Record<string,JobPosting[]>; trending?:TrendingItem[] }
export const storePath=()=>process.env.STORE_PATH || (process.env.VITEST ? path.join(os.tmpdir(),`bharat-exam-radar-vitest-${process.pid}-${process.env.VITEST_POOL_ID || '0'}.json`) : path.resolve('server/data/store.json'));
const defaults=():Store=>({jobs:seedJobs.map(job => ({...job})),bookmarks:[],profile:{name:'',homeState:'',preferredCenters:[],targetCategories:[]},portalStatuses:[]});
const canonicalNoticeUrl=(value?:string)=>{
 if (!value) return '';
 try {
  const url=new URL(value);
  url.hash='';
  const cleanPath = url.pathname.replace(/\/+$/,'');
  // Bare portal homepages (e.g. https://ssc.gov.in/) are not unique notice identifiers.
  if (!cleanPath && !url.search) return '';
  return `${url.host.toLowerCase()}${cleanPath}${url.search}`;
 }
 catch {
  const cleaned = value.replace(/#.*$/,'').replace(/\/+$/,'');
  return /^[a-z]+:\/\/[^/?#]+$/i.test(cleaned) ? '' : cleaned;
 }
};
const normalizeTitle = (title?: string) => (title || '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const noticePhase = (job: Pick<JobPosting, 'status' | 'examPhase' | 'title'>) => {
 if (job.status === 'result' || job.status === 'admit_card' || job.status === 'answer_key' || job.status === 'syllabus') return job.status;
 if (job.examPhase === 'result' || job.examPhase === 'admit_card' || job.examPhase === 'answer_key' || job.examPhase === 'syllabus') return job.examPhase;
 const detected = detectExamPhase(job.title || '');
 return detected === 'result' || detected === 'admit_card' || detected === 'answer_key' || detected === 'syllabus' ? detected : 'application';
};
const compatibleUrlRecords = (a: JobPosting, b: JobPosting) => {
 if (noticePhase(a) !== noticePhase(b)) return false;
 const left = normalizeTitle(a.title), right = normalizeTitle(b.title);
 if (!left || !right) return true;
 return left === right || left.includes(right) || right.includes(left);
};
const useful=(value:unknown)=>value !== undefined && value !== null && value !== '' && value !== 0 && (!Array.isArray(value) || value.length>0);
const realistic=(key:string,value:unknown)=>{
 if (!useful(value)) return false;
 if (typeof value==='number') return Number.isFinite(value) && value >= 0 && (key !== 'minAge' && key !== 'maxAge' || value <= 100) && (key !== 'vacancies' || value <= 10000000);
 if (typeof value==='string' && /(?:Date|At)$/.test(key) && key !== 'enrichedAt') return /^\d{4}-\d{2}-\d{2}/.test(value) && !Number.isNaN(Date.parse(value));
 return true;
};
function mergeJobs(a:JobPosting,b:JobPosting):JobPosting {
 const aRevision=Date.parse(a.dateModified || ''), bRevision=Date.parse(b.dateModified || '');
 if (!Number.isNaN(aRevision) && !Number.isNaN(bRevision) && aRevision !== bRevision) return {...(bRevision>aRevision ? b : a)};
 let preferred=b.enrichedAt && !a.enrichedAt ? b : a;
 if (a.enrichedAt && b.enrichedAt) {
  const aEnriched=Date.parse(a.enrichedAt), bEnriched=Date.parse(b.enrichedAt);
  if (!Number.isNaN(bEnriched) && (Number.isNaN(aEnriched) || bEnriched>aEnriched)) preferred=b;
 }
 const other=preferred===a ? b : a;
 const result={...preferred};
 for (const key of Object.keys(other) as (keyof JobPosting)[]) {
  if (!realistic(key,result[key]) && realistic(key,other[key])) Object.assign(result,{[key]:other[key]});
 }
 return result;
}
function normalizeJobGroups(jobs:JobPosting[]) {
 const groups:{job:JobPosting;ids:Set<string>;urls:Set<string>}[]=[];
 for (const job of jobs) {
  const id=job.id, url=canonicalNoticeUrl(job.sourceUrl);
  const matches=groups.filter(group=>(id && group.ids.has(id) && noticePhase(group.job) === noticePhase(job)) || (url && group.urls.has(url) && compatibleUrlRecords(group.job, job)));
  if (!matches.length) { groups.push({job,ids:new Set(id?[id]:[]),urls:new Set(url?[url]:[])}); continue; }
  const target=matches[0]; target.job=mergeJobs(target.job,job); if(id) target.ids.add(id); if(url) target.urls.add(url);
  for (const group of matches.slice(1)) { target.job=mergeJobs(target.job,group.job); group.ids.forEach(value=>target.ids.add(value)); group.urls.forEach(value=>target.urls.add(value)); groups.splice(groups.indexOf(group),1); }
 }
 return groups;
}
export function normalizeJobs(jobs:JobPosting[]):JobPosting[] { return normalizeJobGroups(jobs).map(group=>group.job); }
const normalize=(store:Store):Store=>{
 const groups=normalizeJobGroups(store.jobs);
 const retainedIds=new Map<string,string>();
 for (const group of groups) for (const id of group.ids) retainedIds.set(id,group.job.id);
 return {...store,jobs:groups.map(group=>group.job),bookmarks:[...new Set(store.bookmarks.map(id=>retainedIds.get(id) ?? id))]};
};
async function readStoreAt(file:string):Promise<Store> { try { return normalize({...defaults(),...JSON.parse(await fs.readFile(file,'utf8'))}); } catch(e) { if((e as NodeJS.ErrnoException).code==='ENOENT') return normalize(defaults()); throw e; } }
export async function readStore():Promise<Store> { return readStoreAt(storePath()); }
let queue=Promise.resolve();
export async function updateStore(fn:(store:Store)=>void):Promise<Store> { let result!:Store; const file=storePath(); const operation=queue.then(async()=>{result=await readStoreAt(file); fn(result); result=normalize(result); await fs.mkdir(path.dirname(file),{recursive:true}); const temp=`${file}.${process.pid}.tmp`; await fs.writeFile(temp,JSON.stringify(result,null,2)); await fs.rename(temp,file);}); queue=operation.catch(()=>{}); await operation; return result; }
