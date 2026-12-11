import React, { useState } from 'react';
import { Bot, Send, Loader2, Sparkles, Globe } from 'lucide-react';

type AssistResponse = {
  answerEn: string;
  answerHi: string;
  providerUsed: string | null;
  fallbackUsed: boolean;
  matchedJobs: string[];
};

export const AiAssistantModal: React.FC<{ isOpen: boolean; onClose: () => void; currentState?: string; currentCategory?: string }> = ({ isOpen, onClose, currentState, currentCategory }) => {
  const [query, setQuery] = useState('');
  const [lang, setLang] = useState<'en' | 'hi'>('en');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AssistResponse | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim() || loading) return;
    setLoading(true);
    setResult(null);
    try {
      const res = await fetch('/api/assist', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query, state: currentState, category: currentCategory, lang }),
      });
      if (!res.ok) throw new Error('Assist failed');
      const data = await res.json() as AssistResponse;
      setResult(data);
    } catch {
      setResult({
        answerEn: 'Unable to reach the assistant right now. Please try again later.',
        answerHi: 'सहायक से संपर्क करने में असमर्थ। कृपया बाद में पुनः प्रयास करें।',
        providerUsed: null,
        fallbackUsed: true,
        matchedJobs: [],
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-xl rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl text-slate-100">
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/20 text-amber-400">
              <Bot className="h-6 w-6" />
            </div>
            <div>
              <h3 className="text-lg font-bold flex items-center gap-2">
                Exam Radar AI Advisor <Sparkles className="h-4 w-4 text-amber-400" />
              </h3>
              <p className="text-xs text-slate-400">Ask eligibility, vacancies, and deadline questions in English or Hindi.</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1 text-xs font-medium text-slate-300 hover:bg-slate-700 transition"
            >
              <Globe className="h-3.5 w-3.5" />
              {lang === 'en' ? 'हिंदी (HI)' : 'English (EN)'}
            </button>
            <button
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200 transition"
            >
              ✕
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <textarea
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={lang === 'en' ? 'e.g. Which banking exams have vacancies in Uttar Pradesh this month?' : 'e.g. इस महीने उत्तर प्रदेश में किन बैंकिंग परीक्षाओं में रिक्तियां हैं?'}
              rows={3}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-sm text-slate-100 placeholder-slate-500 focus:border-amber-500 focus:outline-none focus:ring-1 focus:ring-amber-500"
            />
          </div>
          <div className="flex items-center justify-between">
            <div className="text-xs text-slate-400">
              {currentState ? `Context State: ${currentState}` : 'Context: All States'} {currentCategory ? `| Category: ${currentCategory}` : ''}
            </div>
            <button
              type="submit"
              disabled={loading || !query.trim()}
              className="flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50 transition shadow-lg shadow-amber-500/20"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {lang === 'en' ? 'Ask Advisor' : 'सलाह लें'}
            </button>
          </div>
        </form>

        {result && (
          <div className="mt-6 rounded-xl border border-slate-800 bg-slate-950/80 p-4 space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-400 border-b border-slate-800/60 pb-2">
              <span className="font-semibold text-amber-400">AI Response</span>
              <span>{result.providerUsed ? `Powered by ${result.providerUsed}` : 'Offline Grounded Fallback'}</span>
            </div>
            <div className="text-sm leading-relaxed text-slate-200 whitespace-pre-wrap">
              {lang === 'en' ? result.answerEn : result.answerHi}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
