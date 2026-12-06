import { describe, expect, it } from 'vitest';
import { extractArticle } from '../services/readability.js';

describe('extractArticle', () => {
  it('keeps article content and removes navigation and related widgets', () => {
    const result = extractArticle('<html><body><nav>Navigation</nav><main><p>Recruitment details and application deadline.</p><aside>Sidebar deadline</aside><div class="related-posts">Related vacancy</div></main></body></html>');
    expect(result.text).toContain('Recruitment details');
    expect(result.text).not.toMatch(/Navigation|Sidebar|Related vacancy/);
    expect(result.html).not.toMatch(/Sidebar|Related vacancy/);
  });
  it('returns short content when Readability cannot find an article', () => {
    expect(extractArticle('<html><body><main>Short notice</main></body></html>').text).toContain('Short notice');
  });
});
