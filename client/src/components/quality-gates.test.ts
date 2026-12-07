import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const here = new URL('./', import.meta.url);
const files = readdirSync(fileURLToPath(here))
  .filter(n => n.endsWith('.tsx'))
  .map(name => ({ name, text: readFileSync(new URL(name, here), 'utf8') }));

it('never injects raw HTML', () => {
  for (const { name, text } of files) {
    expect(text, name).not.toMatch(/dangerouslySetInnerHTML/);
  }
});

it('pairs every _blank target with noreferrer', () => {
  for (const { name, text } of files) {
    for (const tag of text.match(/<a\b[^>]*>/g) || []) {
      if (tag.includes('target="_blank"')) {
        expect(tag, name + ': ' + tag).toMatch(/rel="[^"]*noreferrer/);
      }
    }
  }
});

it('never reads secrets from a component', () => {
  for (const { name, text } of files) {
    expect(text, name).not.toMatch(/process\.env/);
    expect(text, name).not.toMatch(/import\.meta\.env\.(?!VITE_CF_DEPLOY)\w*SECRET/);
  }
});

it('keeps a 390px breakpoint in the modal stylesheets', () => {
  for (const name of ['detail-modal.css', 'roadmap.css']) {
    const stylesheet = new URL(name, here);
    if (existsSync(stylesheet)) {
      expect(readFileSync(stylesheet, 'utf8'), name).toMatch(/@media\s*\(max-width:\s*390px\)/);
    }
  }
});
