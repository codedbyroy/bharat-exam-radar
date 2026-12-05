import type { ExamCategory, Qualification } from '../types.js';

export interface LlmExtractedJob {
  isNewJob:boolean; title:string; organization:string; level:'national'|'state'; state:string; category:ExamCategory; summary:string; lastDate:string; examDate?:string; qualification:Qualification[]; minAge:number; maxAge:number; vacancies:number; importantDates:{label:string;date:string}[]; vacancyBreakdown:{label:string;value:string}[]; fees:{label:string;value:string}[]; selectionProcess:string[]; officialApplyUrl?:string; officialNotificationPdf?:string; officialSiteUrl?:string;
}
const categories = ['UPSC','SSC','Banking','Railways','Defence','State PSC','Police','Teaching','PSU','Judiciary','Medical','State Govt'];
const qualifications = ['10th','12th','Graduate','Post-Graduate','B.Tech','Diploma'];
function valid(value: unknown): value is LlmExtractedJob {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  const strings = ['title','organization','state','summary','lastDate'];
  const optional = ['examDate','officialApplyUrl','officialNotificationPdf','officialSiteUrl'];
  const pairs = (key:string, field:string) => Array.isArray(v[key]) && (v[key] as unknown[]).every(item => !!item && typeof item === 'object' && typeof (item as Record<string,unknown>).label === 'string' && typeof (item as Record<string,unknown>)[field] === 'string');
  return typeof v.isNewJob === 'boolean' && strings.every(k => typeof v[k] === 'string') && optional.every(k => v[k] === undefined || typeof v[k] === 'string') && (v.level === 'national' || v.level === 'state') && categories.includes(v.category as string) && Array.isArray(v.qualification) && v.qualification.every(q => qualifications.includes(q)) && ['minAge','maxAge','vacancies'].every(k => typeof v[k] === 'number' && Number.isFinite(v[k]) && (v[k] as number) >= 0) && pairs('importantDates','date') && pairs('vacancyBreakdown','value') && pairs('fees','value') && Array.isArray(v.selectionProcess) && v.selectionProcess.every(x => typeof x === 'string');
}
export async function extractWithFreeLlmBridge(snippet:string, context:{title:string;url:string;pdfUrl?:string}):Promise<LlmExtractedJob|null> {
  const prompt = `Extract recruitment facts as JSON only. Use empty strings, arrays or zero for unknown values; never invent facts. Fields: isNewJob, title, organization, level (national or state), state, category (${categories.join(', ')}), summary, lastDate, examDate, qualification (${qualifications.join(', ')}), minAge, maxAge, vacancies, importantDates [{label,date}], vacancyBreakdown [{label,value}], fees [{label,value}], selectionProcess, officialApplyUrl, officialNotificationPdf, officialSiteUrl. Source: ${context.title} ${context.url}\n${snippet}`;
  const providers = [
    {key:process.env.GROQ_API_KEY, url:'https://api.groq.com/openai/v1/chat/completions', model:'llama-3.1-8b-instant'},
    {key:process.env.GEMINI_API_KEY, url:'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent', model:'gemini'},
    {key:process.env.CEREBRAS_API_KEY, url:'https://api.cerebras.ai/v1/chat/completions', model:'llama3.1-8b'},
    {key:process.env.OPENROUTER_API_KEY, url:'https://openrouter.ai/api/v1/chat/completions', model:'meta-llama/llama-3.3-8b-instruct:free'},
  ];
  for (const provider of providers) {
    if (!provider.key) continue;
    try {
      const parts: Record<string,unknown>[] = [{text:prompt}];
      if (provider.model === 'gemini' && context.pdfUrl) {
        try {
          const pdfUrl = new URL(context.pdfUrl);
          if (pdfUrl.protocol === 'https:' && /(?:^|\.)gov\.in$/i.test(pdfUrl.hostname)) {
            const pdf = await fetch(pdfUrl, {signal:AbortSignal.timeout(10000), redirect:'error'});
            const length = Number(pdf.headers.get('content-length') || 0);
            if (pdf.ok && length > 0 && length <= 5_000_000 && /application\/pdf/i.test(pdf.headers.get('content-type') || '')) parts.push({inline_data:{mime_type:'application/pdf',data:Buffer.from(await pdf.arrayBuffer()).toString('base64')}});
          }
        } catch { /* Continue with text. */ }
      }
      const gemini = provider.model === 'gemini';
      const response = await fetch(provider.url, {method:'POST', signal:AbortSignal.timeout(15000), headers:{'Content-Type':'application/json', ...(gemini ? {'x-goog-api-key':provider.key} : {Authorization:`Bearer ${provider.key}`})}, body:JSON.stringify(gemini ? {contents:[{parts}],generationConfig:{responseMimeType:'application/json'}} : {model:provider.model,messages:[{role:'user',content:prompt}],response_format:{type:'json_object'}})});
      if (!response.ok) continue;
      const body = await response.json() as any;
      const content = gemini ? body.candidates?.[0]?.content?.parts?.[0]?.text : body.choices?.[0]?.message?.content;
      if (typeof content !== 'string') continue;
      const result:unknown = JSON.parse(content);
      if (valid(result)) return result;
    } catch { /* Try the next configured provider. */ }
  }
  return null;
}
