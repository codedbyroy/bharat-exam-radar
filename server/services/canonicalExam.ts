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

export function buildCanonicalExamKey({ organization, advtNo, title }: Pick<JobPosting, 'organization' | 'advtNo' | 'title'>): string {
  const normalizedTitle = title.toLowerCase().normalize('NFKC');
  const withoutVacancyCount = normalizedTitle.replace(/(?<![\p{L}\p{N}])\d[\d,]*\s*vacanc(?:y|ies)(?![\p{L}\p{N}])/gu, ' ');
  const strippedTitle = normalize(withoutVacancyCount)
    .replace(/(?<!\S)(?:online form|vacancy)\s*20\d{2}(?!\S)/g, ' ')
    .replace(/(?<!\S)(?:admit ?cards?|hall ?tickets?|call letters?|interview letters?|results?|score ?cards?|answer ?keys?|syllabus|cut ?off|merit list|pet|pst|out|extended|revised|recruitment|notifications?|online form)(?!\S)/g, ' ')
    .replace(/\s+/g, ' ').trim();
  const advertisement = normalize(advtNo ?? '');
  const year = normalize(normalizedTitle).match(/(?<!\S)(?:19|20)\d{2}(?!\S)/)?.[0];
  const exam = strippedTitle || `year:${year ?? 'unknown'}`;
  return [normalize(organization), ...(advertisement ? [advertisement] : []), exam].join('\0');
}

export function refreshCanonicalExam(job: JobPosting): void {
  job.examPhase = detectExamPhase(job.title);
  job.canonicalExamKey = buildCanonicalExamKey(job);
}
