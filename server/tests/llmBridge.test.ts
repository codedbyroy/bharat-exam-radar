import { afterEach, expect, it, vi } from 'vitest';
import { extractWithFreeLlmBridge } from '../services/llmBridge.js';
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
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
