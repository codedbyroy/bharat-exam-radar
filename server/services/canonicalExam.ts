import type { ExamPhase, JobPosting } from '../types.js';

export function detectExamPhase(title: string): ExamPhase {
  if (/\bsyllabus\b/i.test(title)) return 'syllabus';
  if (/\banswer[\s_-]*keys?\b/i.test(title)) return 'answer_key';
  if (/\b(?:results?|score[\s_-]*cards?|merit list|eligible list|cut[\s_-]*off|final result)\b/i.test(title)) return 'result';
  if (/\b(?:admit[\s_-]*cards?|hall[\s_-]*tickets?|call letter|interview letter|pet|pst)\b/i.test(title)) return 'admit_card';
  return /\b(?:recruitment|vacanc(?:y|ies)|notifications?|online form|examinations?|jobs?)\b/i.test(title) ? 'notification' : 'other';
}

function normalize(part: string): string {
  return part.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function buildCanonicalExamKey({ organization, title, advtNo }: Pick<JobPosting, 'organization' | 'advtNo' | 'title'>): string {
  const normalizedTitle = title.toLowerCase().normalize('NFKC');
  const year = normalizedTitle.match(/(?<!\d)20\d{2}(?!\d)/)?.[0] ?? 'unknown';
  const withoutVacancyCount = normalizedTitle.replace(/(?<![\p{L}\p{N}])\d[\d,]*\s*vacanc(?:y|ies)(?![\p{L}\p{N}])/gu, ' ');
  const strippedTitle = normalize(withoutVacancyCount)
    .replace(/(?<!\S)(?:online form|vacancy)\s*20\d{2}(?!\S)/g, ' ')
    .replace(/(?<!\S)(?:admit ?cards?|hall ?tickets?|call letters?|interview letters?|results?|score ?cards?|answer ?keys?|syllabus|cut ?off|merit list|pet|pst|out|extended|revised|recruitment|notifications?|online form)(?!\S)/g, ' ')
    .replace(/(?<!\S)(?:prelims|mains|(?:tier|phase|stage) (?:i|ii|1|2|v)|provisional|final)(?!\S)/g, ' ')
    .replace(/\s+/g, ' ').trim();
  const employer = normalize(organization);
  const identity = strippedTitle
    .replace(/(?<!\S)(?:\d+|vacanc(?:y|ies)|jobs?|examinations?|exams?|posts?|apply online)(?!\S)/g, ' ')
    .replace(/\s+/g, ' ').trim();
  const advertisement = advtNo ? normalize(advtNo) : '';
  const disambiguator = advertisement && (!identity || identity === employer) ? ['advt ' + advertisement] : [];
  return [employer, year, strippedTitle, ...disambiguator].join('\0');
}

export function refreshCanonicalExam(job: JobPosting): void {
  job.examPhase = detectExamPhase(job.title);
  job.canonicalExamKey = buildCanonicalExamKey(job);
}
