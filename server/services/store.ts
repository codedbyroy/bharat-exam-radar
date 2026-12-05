import { promises as fs } from 'node:fs';
import path from 'node:path';
import { seedJobs } from '../data/seedJobs.js';
import type { AspirantProfile, JobPosting, PortalStatus, TrendingItem } from '../types.js';
export interface Store { jobs:JobPosting[]; bookmarks:string[]; profile:AspirantProfile; portalStatuses:PortalStatus[]; portalCache?:Record<string,JobPosting[]>; trending?:TrendingItem[] }
const file=path.resolve('server/data/store.json');
const defaults=():Store=>({jobs:seedJobs.map(job => ({...job})),bookmarks:[],profile:{name:'',homeState:'',preferredCenters:[],targetCategories:[]},portalStatuses:[]});
export async function readStore():Promise<Store> { try { return {...defaults(),...JSON.parse(await fs.readFile(file,'utf8'))}; } catch(e) { if((e as NodeJS.ErrnoException).code==='ENOENT') return defaults(); throw e; } }
let queue=Promise.resolve();
export async function updateStore(fn:(store:Store)=>void):Promise<Store> { let result!:Store; const operation=queue.then(async()=>{result=await readStore(); fn(result); await fs.mkdir(path.dirname(file),{recursive:true}); const temp=`${file}.${process.pid}.tmp`; await fs.writeFile(temp,JSON.stringify(result,null,2)); await fs.rename(temp,file);}); queue=operation.catch(()=>{}); await operation; return result; }
