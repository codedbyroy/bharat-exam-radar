import { deduplicateDates, parseFallbackDate } from './dateUtils.js';
import type { ExamCategory, Qualification } from '../types.js';

export interface LlmExtractedJob {
  isNewJob:boolean; title:string; organization:string; level:'national'|'state'; state:string; category:ExamCategory; summary:string; lastDate:string; examDate?:string; qualification:Qualification[]; minAge:number; maxAge:number; vacancies:number; importantDates:{label:string;date:string}[]; vacancyBreakdown:{label:string;value:string}[]; fees:{label:string;value:string}[]; selectionProcess:string[]; officialApplyUrl?:string; officialNotificationPdf?:string; officialSiteUrl?:string;
}
const categories = ['UPSC','SSC','Banking','Railways','Defence','State PSC','Police','Teaching','PSU','Judiciary','Medical','State Govt'];
const qualifications = ['10th','12th','Graduate','Post-Graduate','B.Tech','Diploma'];
const cooldowns = new Map<string, number>();
const string = (value:unknown):string => typeof value === 'string' ? value.trim() : '';
const date = (value:unknown):string => {
  const text = string(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return parseFallbackDate(text);
  const parsed = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0,10) === text ? text : '';
};
function normalize(value:unknown):LlmExtractedJob|null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string,unknown>;
  const aliases = (value:unknown):Qualification|undefined => {
    const q=string(value).toLowerCase().replace(/\s+/g,' ').replace(/\./g,'');
    if (/^(b\s*e|b\s*tech)$/.test(q)) return 'B.Tech';
    if (/^(post[- ]?graduate|pg|m\s*sc|m\s*tech|mba|ma)$/.test(q)) return 'Post-Graduate';
    if (/^(any graduate|graduate|degree|ba|b\s*sc|b\s*com|llb|mbbs)$/.test(q)) return 'Graduate';
    if (/^(10th|matric)$/.test(q)) return '10th';
    if (/^(12th|inter|10\+2)$/.test(q)) return '12th';
    if (/^(diploma|iti)$/.test(q)) return 'Diploma';
    return undefined;
  };
  const number = (x:unknown) => { const n=typeof x==='number' ? x : typeof x==='string' && x.trim() ? Number(x) : 0; return Number.isFinite(n) && n>=0 ? n : 0; };
  const pairs = (x:unknown, field:'date'|'value') => Array.isArray(x) ? x.flatMap(item => {
    if (!item || typeof item !== 'object') return [];
    const record=item as Record<string,unknown>; const label=string(record.label); const content=field==='date' ? date(record[field]) : string(record[field]);
    return label && content ? [{label,[field]:content}] : [];
  }) : [];
  const url = (x:unknown) => {
    try {
      const u = new URL(string(x));
      if (!(/^https?:$/.test(u.protocol) && !/(^|\.)(freejobalert\.com|sarkariresult\.com|facebook\.com|instagram\.com|twitter\.com|x\.com|youtube\.com|youtu\.be|t\.me|telegram\.me|whatsapp\.com)(\.|$)/i.test(u.hostname))) return '';
      const { hostname } = u;
      if (u.protocol === 'http:' && (
        hostname === 'gov.in' || hostname.endsWith('.gov.in') ||
        hostname === 'nic.in' || hostname.endsWith('.nic.in')
      )) {
        u.protocol = 'https:';
      }
      return u.toString();
    } catch {
      return '';
    }
  };
  const list=Array.isArray(v.qualification) ? v.qualification : v.qualification ? [v.qualification] : [];
  const result:LlmExtractedJob = {isNewJob:v.isNewJob===true,title:string(v.title),organization:string(v.organization),level:v.level==='state'?'state':'national',state:string(v.state),category:(categories.includes(string(v.category)) ? v.category : 'State Govt') as ExamCategory,summary:string(v.summary),lastDate:date(v.lastDate),qualification:[...new Set(list.map(aliases).filter((q):q is Qualification=>!!q))],minAge:number(v.minAge),maxAge:number(v.maxAge),vacancies:number(v.vacancies),importantDates:deduplicateDates(pairs(v.importantDates,'date') as {label:string;date:string}[]),vacancyBreakdown:pairs(v.vacancyBreakdown,'value') as {label:string;value:string}[],fees:pairs(v.fees,'value') as {label:string;value:string}[],selectionProcess:Array.isArray(v.selectionProcess)?v.selectionProcess.map(string).filter(Boolean):[]};
  if ('examDate' in v) result.examDate=date(v.examDate);
  for (const key of ['officialApplyUrl','officialNotificationPdf','officialSiteUrl'] as const) if (key in v) result[key]=url(v[key]);
  if (!(result.title || result.summary || result.lastDate || result.vacancies || result.importantDates.length || result.officialApplyUrl || result.officialNotificationPdf || result.officialSiteUrl)) return null;
  return result;
}
const strSchema={type:'STRING'};
const pairSchema=(field:string)=>({type:'ARRAY',items:{type:'OBJECT',properties:{label:strSchema,[field]:strSchema},required:['label',field]}});
const responseSchema={type:'OBJECT',properties:{isNewJob:{type:'BOOLEAN'},title:strSchema,organization:strSchema,level:{type:'STRING',enum:['national','state']},state:strSchema,category:{type:'STRING',enum:categories},summary:strSchema,lastDate:strSchema,examDate:strSchema,qualification:{type:'ARRAY',items:{type:'STRING',enum:qualifications}},minAge:{type:'NUMBER'},maxAge:{type:'NUMBER'},vacancies:{type:'NUMBER'},importantDates:pairSchema('date'),vacancyBreakdown:pairSchema('value'),fees:pairSchema('value'),selectionProcess:{type:'ARRAY',items:strSchema},officialApplyUrl:strSchema,officialNotificationPdf:strSchema,officialSiteUrl:strSchema},required:['isNewJob','title','organization','level','state','category','summary','lastDate','qualification','minAge','maxAge','vacancies','importantDates','vacancyBreakdown','fees','selectionProcess']};
export async function extractWithFreeLlmBridge(snippet:string, context:{title:string;url:string;pdfUrl?:string}, signal?:AbortSignal):Promise<LlmExtractedJob|null> {
  const prompt = `Extract recruitment facts as JSON only. Set isNewJob true for open or active recruitment and job notifications; false only for results, admit cards or answer keys. Dates must be YYYY-MM-DD. Write a concise 1-2 sentence summary. Include importantDates, vacancyBreakdown, fees and selectionProcess when available. Use empty strings, arrays or zero for unknown values; never invent facts. Fields: isNewJob, title, organization, level (national or state), state, category (${categories.join(', ')}), summary, lastDate, examDate, qualification (${qualifications.join(', ')}), minAge, maxAge, vacancies, importantDates [{label,date}], vacancyBreakdown [{label,value}], fees [{label,value}], selectionProcess, officialApplyUrl, officialNotificationPdf, officialSiteUrl. Source: ${context.title.slice(0,300)} ${context.url.slice(0,500)}\n${snippet.slice(0,1600)}`;
  const groq={name:'groq',key:process.env.GROQ_API_KEY,url:'https://api.groq.com/openai/v1/chat/completions',models:['openai/gpt-oss-20b','qwen/qwen3.8-27b']};
  const gemini={name:'gemini',key:process.env.GEMINI_API_KEY,url:`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite')}:generateContent`,models:['gemini']};
  const providers=[...(context.pdfUrl && gemini.key ? [gemini,groq] : [groq,gemini]),{name:'cerebras',key:process.env.CEREBRAS_API_KEY,url:'https://api.cerebras.ai/v1/chat/completions',models:['llama3.1-8b']},{name:'openrouter',key:process.env.OPENROUTER_API_KEY,url:'https://openrouter.ai/api/v1/chat/completions',models:['openrouter/free']}];
  for (const provider of providers) {
    if (!provider.key || (cooldowns.get(provider.name) ?? 0)>Date.now()) continue;
    for (const model of provider.models) {
      if (signal?.aborted) return null;
      try {
        const parts:Record<string,unknown>[]=[{text:prompt}];
        if (provider.name==='gemini' && context.pdfUrl) {
          try {
            const pdfUrl=new URL(context.pdfUrl);
            if (pdfUrl.protocol==='https:' && /(?:^|\.)gov\.in$/i.test(pdfUrl.hostname)) {
              const pdfTimeout=AbortSignal.timeout(10000);
              const pdf=await fetch(pdfUrl,{signal:signal ? AbortSignal.any([pdfTimeout,signal]) : pdfTimeout,redirect:'error'});
              const length=Number(pdf.headers.get('content-length') || 0);
              if (pdf.ok && length<=5_000_000 && /application\/pdf/i.test(pdf.headers.get('content-type') || '') && pdf.body) {
                const reader = pdf.body.getReader();
                const chunks: Uint8Array[] = [];
                let size = 0;
                try {
                  while (true) {
                    const {done, value} = await reader.read();
                    if (done) break;
                    size += value.byteLength;
                    if (size > 5_000_000) { await reader.cancel(); break; }
                    chunks.push(value);
                  }
                  if (size <= 5_000_000) parts.push({inline_data:{mime_type:'application/pdf',data:Buffer.concat(chunks).toString('base64')}});
                } finally { reader.releaseLock(); }
              }
            }
          } catch { /* Continue with text. */ }
        }
        const isGemini=provider.name==='gemini';
        if (signal?.aborted) return null;
        const llmTimeout=AbortSignal.timeout(15000);
        const response=await fetch(provider.url,{method:'POST',signal:signal ? AbortSignal.any([llmTimeout,signal]) : llmTimeout,headers:{'Content-Type':'application/json',...(isGemini?{'x-goog-api-key':provider.key}:{Authorization:`Bearer ${provider.key}`})},body:JSON.stringify(isGemini?{contents:[{parts}],generationConfig:{responseMimeType:'application/json',responseSchema}}:{model,messages:[{role:'user',content:prompt}],response_format:{type:'json_object'}})});
        if (!response.ok) {
          console.warn(`LLM provider ${provider.name} returned HTTP ${response.status}`);
          if (response.status===429) { const header=response.headers.get('retry-after'); const seconds=header ? Number(header) : NaN; const until=header && !Number.isFinite(seconds) ? Date.parse(header) : Date.now()+(Number.isFinite(seconds) && seconds>=0 ? seconds*1000 : 60000); cooldowns.set(provider.name,Number.isFinite(until) ? Math.max(Date.now(),until) : Date.now()+60000); break; }
          continue;
        }
        const body=await response.json() as any;
        const content=isGemini?body.candidates?.[0]?.content?.parts?.[0]?.text:body.choices?.[0]?.message?.content;
        if (typeof content==='string') { const result=normalize(JSON.parse(content)); if (result) return result; }
      } catch { /* Try the next model or provider. */ }
    }
  }
  return null;
}
