import { afterEach, expect, it, vi } from 'vitest';
import { extractWithFreeLlmBridge } from '../services/llmBridge.js';
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
it('falls back when providers return empty or unusable objects', async () => {
  vi.resetModules();
  vi.stubEnv('GROQ_API_KEY','key'); vi.stubEnv('GEMINI_API_KEY',''); vi.stubEnv('CEREBRAS_API_KEY','key'); vi.stubEnv('OPENROUTER_API_KEY','');
  const {extractWithFreeLlmBridge: extract} = await import('../services/llmBridge.js');
  const reply = (content: string) => Response.json({choices:[{message:{content}}]});
  const fetchMock = vi.fn().mockResolvedValueOnce(reply('{}')).mockResolvedValueOnce(reply('{"lastDate":"invalid","vacancies":0}')).mockResolvedValueOnce(reply('{"title":"Valid notice"}'));
  vi.stubGlobal('fetch', fetchMock);
  expect((await extract('', {title:'',url:''}))?.title).toBe('Valid notice');
  expect(fetchMock.mock.calls[2][0]).toContain('cerebras.ai');
});
it('falls back after rate limit and rejects malformed responses', async () => {
  vi.stubEnv('GROQ_API_KEY','groq'); vi.stubEnv('GEMINI_API_KEY',''); vi.stubEnv('CEREBRAS_API_KEY','cerebras'); vi.stubEnv('OPENROUTER_API_KEY','');
  const job = {isNewJob:true,title:'Notice',organization:'SSC',level:'national',state:'All India',category:'SSC',summary:'A notice.',lastDate:'',qualification:[],minAge:0,maxAge:0,vacancies:0,importantDates:[],vacancyBreakdown:[],fees:[],selectionProcess:[]};
  const fetchMock = vi.fn().mockResolvedValueOnce(new Response('',{status:429})).mockResolvedValueOnce(Response.json({choices:[{message:{content:JSON.stringify(job)}}]}));
  vi.stubGlobal('fetch',fetchMock);
  expect(await extractWithFreeLlmBridge('notice',{title:'Notice',url:'https://example.com'})).toEqual(job);
  expect(fetchMock.mock.calls[1][0]).toContain('cerebras.ai');
});
it('returns null with no configured providers', async () => {
  for (const key of ['GROQ_API_KEY','GEMINI_API_KEY','CEREBRAS_API_KEY','OPENROUTER_API_KEY']) vi.stubEnv(key,'');
  expect(await extractWithFreeLlmBridge('',{title:'',url:'https://example.com'})).toBeNull();
});

it.each([
  ['http://mha.gov.in/apply', 'https://mha.gov.in/apply'],
  ['http://nic.in/x', 'https://nic.in/x'],
  ['http://example.com/x', 'http://example.com/x'],
  ['ftp://gov.in/x', ''],
  ['javascript:alert(1)', ''],
  ['https://facebook.com/page', ''],
])('normalizes official apply URL %s to %j', async (input, expected) => {
  vi.resetModules();
  const { extractWithFreeLlmBridge: extract } = await import('../services/llmBridge.js');
  vi.stubEnv('GROQ_API_KEY', 'key');
  for (const key of ['GEMINI_API_KEY', 'CEREBRAS_API_KEY', 'OPENROUTER_API_KEY']) vi.stubEnv(key, '');
  const content = JSON.stringify({ title: 'Notice', officialApplyUrl: input });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ choices: [{ message: { content } }] })));

  const result = await extract('', { title: 'Notice', url: '' });
  expect(result?.officialApplyUrl).toBe(expected);
});

it('routes a government PDF to Gemini with a schema and normalizes partial fields', async () => {
 vi.stubEnv('GEMINI_API_KEY','secret-gemini'); vi.stubEnv('GROQ_API_KEY','secret-groq'); vi.stubEnv('GEMINI_MODEL','custom-model');
 const fetchMock=vi.fn().mockResolvedValueOnce(new Response('pdf',{headers:{'content-type':'application/pdf','content-length':'3'}})).mockResolvedValueOnce(Response.json({candidates:[{content:{parts:[{text:JSON.stringify({title:'Test',qualification:['BE','M.Sc','10+2','ITI','BA'],lastDate:'2025-02-30',officialApplyUrl:'https://facebook.com/page',minAge:null})}]}}]}));
 vi.stubGlobal('fetch',fetchMock);
 const result=await extractWithFreeLlmBridge('text',{title:'Test',url:'https://example.com',pdfUrl:'https://example.gov.in/notice.pdf'});
 expect(result).toMatchObject({title:'Test',qualification:['B.Tech','Post-Graduate','12th','Diploma','Graduate'],lastDate:'',officialApplyUrl:'',minAge:0});
 expect(fetchMock.mock.calls[1][0]).toContain('/custom-model:generateContent');
 const body=JSON.parse(fetchMock.mock.calls[1][1].body);
 expect(body.generationConfig.responseSchema.properties.qualification).toBeDefined();
 expect(body.contents[0].parts[1].inline_data.mime_type).toBe('application/pdf');
});

it('trims HTML, retries Groq models and uses OpenRouter as last resort', async () => {
 vi.stubEnv('GROQ_API_KEY','key'); vi.stubEnv('GEMINI_API_KEY',''); vi.stubEnv('CEREBRAS_API_KEY',''); vi.stubEnv('OPENROUTER_API_KEY','key2');
 vi.resetModules();
 const {extractWithFreeLlmBridge:extract}=await import('../services/llmBridge.js');
 const fetchMock=vi.fn().mockResolvedValueOnce(new Response('key',{status:500})).mockResolvedValueOnce(new Response('key',{status:503})).mockResolvedValueOnce(Response.json({choices:[{message:{content:'{"title":"ok"}'}}]}));
 const warn=vi.spyOn(console,'warn').mockImplementation(()=>{}); vi.stubGlobal('fetch',fetchMock);
 try {
  expect((await extract('z'.repeat(5000),{title:'',url:''}))?.title).toBe('ok');
  const requests=fetchMock.mock.calls.map(call=>JSON.parse(call[1].body));
  expect(requests.map(body=>body.model)).toEqual(['openai/gpt-oss-20b','qwen/qwen3.8-27b','openrouter/free']);
  expect(requests[0].messages[0].content.match(/z+$/)?.[0]).toHaveLength(1600);
  expect(JSON.stringify(warn.mock.calls)).not.toContain('key');
 } finally { warn.mockRestore() }
});

it('skips providers during Retry-After cooldown', async () => {
 vi.resetModules(); vi.useFakeTimers();
 vi.stubEnv('GROQ_API_KEY','key'); vi.stubEnv('GEMINI_API_KEY',''); vi.stubEnv('CEREBRAS_API_KEY',''); vi.stubEnv('OPENROUTER_API_KEY','');
 const {extractWithFreeLlmBridge:extract}=await import('../services/llmBridge.js');
 const fetchMock=vi.fn().mockResolvedValue(new Response('',{status:429,headers:{'retry-after':'10'}})); vi.stubGlobal('fetch',fetchMock);
 try { await extract('',{title:'',url:''}); await extract('',{title:'',url:''}); expect(fetchMock).toHaveBeenCalledTimes(1); vi.advanceTimersByTime(10001); await extract('',{title:'',url:''}); expect(fetchMock).toHaveBeenCalledTimes(2); } finally { vi.useRealTimers() }
});

it('cancels an oversized streamed PDF and sends text only', async () => {
 vi.stubEnv('GEMINI_API_KEY','key'); vi.stubEnv('GROQ_API_KEY','');
 const cancel = vi.fn();
 const stream = new ReadableStream({start(controller) { controller.enqueue(new Uint8Array(5_000_000)); controller.enqueue(new Uint8Array(1)); }, cancel});
 const fetchMock = vi.fn().mockResolvedValueOnce(new Response(stream,{headers:{'content-type':'application/pdf','content-length':'3'}})).mockResolvedValueOnce(Response.json({candidates:[{content:{parts:[{text:'{"title":"Test"}'}]}}]}));
 vi.stubGlobal('fetch',fetchMock);
 await extractWithFreeLlmBridge('text',{title:'Test',url:'https://example.com',pdfUrl:'https://example.gov.in/a.pdf'});
 expect(cancel).toHaveBeenCalledOnce();
 expect(JSON.parse(fetchMock.mock.calls[1][1].body).contents[0].parts).toHaveLength(1);
});
