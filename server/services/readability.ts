import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';

export function extractArticle(html: string): { html: string; text: string } {
  const { document } = parseHTML(html);
  document.querySelectorAll('nav, aside, header, footer, script, style, [role="navigation"], [class*="sidebar" i], [id*="sidebar" i], [class*="related" i], [id*="related" i]').forEach(node => node.remove());
  const fallback = document.querySelector('article, main, [role="main"]') || document.body || document.documentElement;
  const fallbackHtml = fallback?.innerHTML || '';
  const fallbackText = fallback?.textContent || '';
  try {
    const article = new Readability(document as unknown as Document).parse();
    if (article?.content && article.textContent?.trim()) return { html: article.content, text: article.textContent.trim() };
  } catch { /* Some malformed documents cannot be parsed by Readability. */ }
  return { html: fallbackHtml, text: fallbackText.trim() };
}
