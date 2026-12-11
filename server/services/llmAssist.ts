/**
 * AI assist for Bharat Exam Radar: grounds visitor queries in active exam jobs/store data,
 * queries LLM providers (Groq -> Gemini -> OpenRouter with load-spreading & failover), and
 * falls back to a deterministic, grounded answer when no provider is configured.
 */
import type { JobPosting } from '../types.js';

type Lang = 'en' | 'hi';
type Provider = 'groq' | 'gemini' | 'openrouter';

export type AssistInput = {
  query: string;
  state?: string;
  category?: string;
  lang?: Lang;
};

type ProviderConfig = { name: Provider; key: string; model: string };

const PRIORITY: Provider[] = ['groq', 'gemini', 'openrouter'];
const activeCalls: Record<Provider, number> = { groq: 0, gemini: 0, openrouter: 0 };
const TIMEOUT_MS = 8_000;
const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'what', 'which', 'who', 'how', 'can', 'are', 'does', 'is', 'need',
  'needed', 'this', 'that', 'from', 'about', 'please', 'help', 'want', 'get', 'you', 'your', 'my',
]);

function configs(): ProviderConfig[] {
  const result: ProviderConfig[] = [];
  const g = process.env.GROq_API_KEY || process.env.GROQ_API_KEY;
  const gm = process.env.GEMINI_API_KEY;
  const o = process.env.OPENROUTER_API_KEY;
  if (g) result.push({ name: 'groq', key: g, model: 'llama-3.3-70b-versatile' });
  if (gm) result.push({ name: 'gemini', key: gm, model: 'gemini-2.0-flash' });
  if (o) result.push({ name: 'openrouter', key: o, model: 'meta-llama/llama-3.3-70b-instruct' });
  return result;
}

function primaryAndFailover(available: ProviderConfig[]): ProviderConfig[] {
  const ranked = [...available].sort((a, b) => activeCalls[a.name] - activeCalls[b.name] || PRIORITY.indexOf(a.name) - PRIORITY.indexOf(b.name));
  const primary = ranked[0];
  return primary ? [primary, ...available.filter((item) => item.name !== primary.name).sort((a, b) => PRIORITY.indexOf(a.name) - PRIORITY.indexOf(b.name))] : [];
}

export function searchTerms(query: string): string[] {
  const words = query.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  return [...new Set(words.filter((word) => word.length >= 3 && !STOP_WORDS.has(word)))].slice(0, 6);
}

export function groundJobs(jobs: JobPosting[], input: AssistInput): JobPosting[] {
  const terms = searchTerms(input.query);
  const filtered = jobs.filter((job) => {
    if (input.state && job.state && job.state !== input.state && job.state !== 'ALL') return false;
    if (input.category && job.category && job.category !== input.category) return false;
    if (!terms.length) return true;
    const text = `${job.title} ${job.organization} ${job.summary ?? ''}`.toLowerCase();
    return terms.some((term) => text.includes(term));
  });
  return filtered.slice(0, 5);
}

export function offlineAnswer(input: AssistInput, matched: JobPosting[]): { answerEn: string; answerHi: string } {
  if (!matched.length) {
    return {
      answerEn: `No specific exam notifications matched your query "${input.query}". Please check the active job listings or verify official portal notifications.`,
      answerHi: `आपके प्रश्न "${input.query}" से मेल खाने वाली कोई परीक्षा सूचना नहीं मिली। कृपया सक्रिय सूचियों या आधिकारिक पोर्टल की जाँच करें।`,
    };
  }
  const titles = matched.map((j) => `- ${j.title} (${j.organization}, Vacancies: ${j.vacancies}, Deadline: ${j.lastDate})`).join('\n');
  return {
    answerEn: `Here are the matching exam opportunities based on your query:\n${titles}\nEnsure you verify eligibility and deadlines on official portals before applying.`,
    answerHi: `आपके प्रश्न के आधार पर परीक्षा अवसर:\n${titles}\nआवेदन करने से पहले आधिकारिक पोर्टल पर पात्रता और अंतिम तिथि अवश्य जाँच लें।`,
  };
}

function promptFor(input: AssistInput, groundingText: string): string {
  return `You are Bharat Exam Radar, a careful Indian government exam and recruitment advisor. Answer the user's query in both English and Hindi. Ground every exam, vacancy, qualification, and deadline claim only in the supplied exam listings JSON. If it does not contain an answer, say so and suggest official verification. Return only a JSON object with string fields answerEn and answerHi.\nUser query: ${input.query}\nPreferred language: ${input.lang ?? 'en'}\nExam Listings JSON: ${groundingText}`;
}

async function providerText(config: ProviderConfig, prompt: string): Promise<string> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let response: Response;
  if (config.name === 'gemini') {
    response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${config.model}:generateContent`, {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': config.key },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
    });
  } else {
    const endpoint = config.name === 'groq' ? 'https://api.groq.com/openai/v1/chat/completions' : 'https://openrouter.ai/api/v1/chat/completions';
    response = await fetch(endpoint, {
      method: 'POST', signal,
      headers: { authorization: `Bearer ${config.key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: config.model, messages: [{ role: 'user', content: prompt }], temperature: 0.2 }),
    });
  }
  if (!response.ok) throw new Error(`Provider request failed with status ${response.status}`);
  const data = await response.json() as Record<string, unknown>;
  if (config.name === 'gemini') {
    const candidates = data.candidates as Array<{ content?: { parts?: Array<{ text?: string }> } }> | undefined;
    return candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('') ?? '';
  }
  const choices = data.choices as Array<{ message?: { content?: string } }> | undefined;
  return choices?.[0]?.message?.content ?? '';
}

function parseAnswer(text: string): { answerEn: string; answerHi: string } | null {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    if (typeof parsed.answerEn === 'string' && typeof parsed.answerHi === 'string') {
      return { answerEn: parsed.answerEn, answerHi: parsed.answerHi };
    }
  } catch {}
  return null;
}

export async function assistJobs(jobs: JobPosting[], input: AssistInput) {
  const matched = groundJobs(jobs, input);
  const groundingText = JSON.stringify(matched.map((j) => ({
    title: j.title,
    organization: j.organization,
    vacancies: j.vacancies,
    deadline: j.lastDate,
    qualification: j.qualification,
    state: j.state,
    category: j.category,
    applyUrl: j.applyUrl,
  })));
  const offline = offlineAnswer(input, matched);
  const available = configs();
  for (const config of primaryAndFailover(available)) {
    activeCalls[config.name] += 1;
    try {
      const raw = await providerText(config, promptFor(input, groundingText));
      const parsed = parseAnswer(raw);
      if (!parsed) continue;
      return { ...parsed, providerUsed: config.name, fallbackUsed: false, matchedJobs: matched.map((j) => j.id) };
    } catch {
    } finally {
      activeCalls[config.name] -= 1;
    }
  }
  return { ...offline, providerUsed: null, fallbackUsed: true, matchedJobs: matched.map((j) => j.id) };
}
