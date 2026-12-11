try { process.loadEnvFile('.env'); } catch {}
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { getInitialPortalStatuses } from './services/aggregator.js';
import { filterJobs, getFacets } from './services/filterEngine.js';
import { readStore, updateStore } from './services/store.js';
import type { ExamCategory, FilterQuery } from './types.js';
import { assistJobs } from './services/llmAssist.js';
const app=express(); app.use(cors()); app.use(express.json());
app.get('/api/health',(_req,res)=>{res.set('Cache-Control', 'no-store'); res.json({status:'ok', providers:{groq:Boolean(process.env.GROQ_API_KEY||process.env.GROq_API_KEY), gemini:Boolean(process.env.GEMINI_API_KEY), openrouter:Boolean(process.env.OPENROUTER_API_KEY)}});});
app.post('/api/assist', async (req, res, next) => {
  try {
    const body = req.body;
    if (!body || typeof body !== 'object' || typeof body.query !== 'string' || !body.query.trim()) {
      return res.status(400).json({ error: 'query required', code: 'invalid_query' });
    }
    const { jobs } = await readStore();
    const result = await assistJobs(jobs, {
      query: body.query,
      state: typeof body.state === 'string' ? body.state : undefined,
      category: typeof body.category === 'string' ? body.category : undefined,
      lang: body.lang === 'hi' ? 'hi' : 'en',
    });
    res.json(result);
  } catch (error) { next(error); }
});
app.get('/api/jobs',async(req,res,next)=>{try {const s=await readStore(); const q=req.query as Record<string,string>; const query:FilterQuery & {hideExpired?:boolean}={...q,category:undefined,categories:[req.query.category,req.query.targetCategories].flatMap(value=>Array.isArray(value)?value:[value]).flatMap(value=>typeof value==='string'?value.split(','):[]).map(c=>c.trim()).filter(Boolean) as ExamCategory[],includeNational:q.includeNational!=='false',hideExpired:q.hideExpired==='true',age:q.age?Number(q.age):undefined,bookmarkedOnly:q.bookmarkedOnly==='true',bookmarks:s.bookmarks}; res.set('Cache-Control', 'public, max-age=300'); res.json(filterJobs(s.jobs,query));}catch(e){next(e)}});
// Sync enriches the stored listings. Detail reads serve that snapshot in both runtimes.
app.get('/api/jobs/:id', async (req, res, next) => {
  try {
    const { jobs } = await readStore();
    const job = jobs.find(job => job.id === req.params.id);
    if (!job) return res.status(404).json({ error: 'Job not found' });
    res.set('Cache-Control', 'public, max-age=300');
    res.json(job);
  } catch (error) { next(error); }
});
app.get('/api/exams/:key', async (req, res, next) => {
  try {
    const { jobs } = await readStore();
    const canonicalExamKey = req.params.key;
    const phaseCount = jobs.filter(job => job.canonicalExamKey === canonicalExamKey).length;
    if (!phaseCount) return res.status(404).json({ error: 'Exam group not found' });
    res.set('Cache-Control', 'public, max-age=300');
    res.json({ canonicalExamKey, phaseCount });
  } catch (error) { next(error); }
});
app.get('/api/meta',async(_req,res,next)=>{try {const s=await readStore(); const facets=getFacets(s.jobs); res.set('Cache-Control', 'public, max-age=300'); res.json({facets,states:Object.keys(facets.state).sort(),examCenters:Object.keys(facets.examCenter).sort(),portalStatuses:s.portalStatuses.length?s.portalStatuses:getInitialPortalStatuses(),trending:s.trending ?? [],kpis:{activeJobs:s.jobs.filter(j=>j.status==='active'||j.status==='closing_soon').length,closingThisWeek:s.jobs.filter(j=>j.status==='closing_soon').length,totalVacancies:s.jobs.reduce((sum,j)=>sum+j.vacancies,0),portalsLive:s.portalStatuses.filter(p=>p.status==='ok').length}});}catch(e){next(e)}});
app.get('/api/bookmarks',async(_req,res,next)=>{try{res.json((await readStore()).bookmarks)}catch(e){next(e)}});
app.post('/api/bookmarks',async(req,res,next)=>{try {const id=req.body?.id ?? req.body?.jobId; if(typeof id!=='string'||!id) return res.status(400).json({error:'id required'}); const s=await updateStore(s=>{if(!s.bookmarks.includes(id)) s.bookmarks.push(id)}); res.json(s.bookmarks)}catch(e){next(e)}});
app.delete('/api/bookmarks/:id',async(req,res,next)=>{try {const s=await updateStore(s=>{s.bookmarks=s.bookmarks.filter(id=>id!==req.params.id)}); res.json(s.bookmarks)}catch(e){next(e)}});
app.get('/api/profile',async(_req,res,next)=>{try{res.json((await readStore()).profile)}catch(e){next(e)}});
app.put('/api/profile',async(req,res,next)=>{try{const p=req.body; if(!p || (p.name!==undefined && typeof p.name!=='string')||typeof p.homeState!=='string'||!Array.isArray(p.preferredCenters)||!Array.isArray(p.targetCategories)) return res.status(400).json({error:'Invalid profile'}); const s=await updateStore(s=>{s.profile={...p,name:p.name ?? 'Aspirant'}}); res.json(s.profile)}catch(e){next(e)}});
let syncInFlight:Promise<unknown>|undefined;
const syncBookmarks = new Set<string>();
let aggregatorSync: ((ids: Set<string>) => Promise<unknown>) | undefined;
let aggregatorResolved = false;
app.post('/api/sync',async(req,res,next)=>{try { const requestIds = new Set<string>(); for (const ids of [req.body?.bookmarkedIds, req.body?.protectedBookmarkIds]) if (Array.isArray(ids)) for (const id of ids) if (typeof id === 'string' || typeof id === 'number') requestIds.add(String(id)); if (syncInFlight && aggregatorResolved) try { await syncInFlight } catch {} for (const id of requestIds) syncBookmarks.add(id); if (syncInFlight && aggregatorSync && requestIds.size) await aggregatorSync(requestIds); if (!syncInFlight) { syncInFlight=(async()=>{const modulePath='./services/aggregator.js'; let aggregator; try {aggregator=await import(modulePath)} catch(e) {if((e as NodeJS.ErrnoException).code==='ERR_MODULE_NOT_FOUND' && String((e as Error).message).includes('aggregator.js')) return {message:'Aggregator unavailable',jobs:(await readStore()).jobs,portalStatuses:(await readStore()).portalStatuses,trending:(await readStore()).trending ?? []}; throw e;} const sync=aggregator.syncAllPortals ?? aggregator.syncJobs ?? aggregator.aggregateJobs; if(typeof sync!=='function') throw new Error('Aggregator has no sync function'); if (sync===aggregator.syncAllPortals) aggregatorSync=sync; const result=await sync(sync===aggregator.syncAllPortals ? new Set(syncBookmarks) : syncBookmarks); aggregatorResolved=true; const jobs=Array.isArray(result)?result:result.jobs; const statuses=result.portalStatuses ?? result.portals; if(!Array.isArray(jobs)) throw new Error('Invalid aggregator result'); const s=await updateStore(s=>{if(sync!==aggregator.syncAllPortals) s.jobs=aggregator.mergeSyncedJobs(s.jobs,jobs,0,s.bookmarks); if(Array.isArray(result.trending)) s.trending=result.trending;if(Array.isArray(statuses)) s.portalStatuses=statuses.map(status=>({...status,lastSyncedAt:status.lastSyncedAt || s.portalStatuses.find(previous=>previous.id===status.id)?.lastSyncedAt || ''}))}); return {jobs:s.jobs,portalStatuses:s.portalStatuses,trending:s.trending ?? []}; })().finally(()=>{syncInFlight=undefined; aggregatorSync=undefined; aggregatorResolved=false; syncBookmarks.clear()}); } res.set('Cache-Control', 'no-store'); res.json(await syncInFlight);}catch(e){next(e)}});
if(process.env.NODE_ENV==='production') { const clientDist=path.resolve('client/dist'); app.use(express.static(clientDist)); app.get(/^(?!\/api(?:\/|$)).*/,(_req,res)=>res.sendFile(path.join(clientDist,'index.html'))); }
app.listen(Number(process.env.PORT)||3001,()=>console.log(`Server listening on port ${process.env.PORT||3001}`));
export { app };
