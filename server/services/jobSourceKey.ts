import type { JobPosting } from '../types.js';

export function canonicalSourceUrl(sourceUrl: string): string {
  try {
    const url = new URL(sourceUrl);
    if (/^https?:$/.test(url.protocol)) url.protocol = 'https:';
    url.hash = '';
    url.pathname = url.pathname.replace(/\/+$/, '') || '/';
    return url.href.replace(/\/$/, '');
  } catch { return sourceUrl?.replace(/#.*$/, '').replace(/\/+$/, '') ?? ''; }
}

export const isEmploymentNewsDigestRow = (job: JobPosting) => job.officialSourceId === 'official-employment-news' &&
  (job.officialSiteUrl ? canonicalSourceUrl(job.sourceUrl) === canonicalSourceUrl(job.officialSiteUrl) : !job.notificationUrl);

export const jobSourceKey = (job: JobPosting) => isEmploymentNewsDigestRow(job)
  ? `employment-news-row:${job.id}` : canonicalSourceUrl(job.sourceUrl);
