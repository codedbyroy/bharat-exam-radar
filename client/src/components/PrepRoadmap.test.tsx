import { parseHTML } from 'linkedom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { roadmaps } from '../data/roadmaps';
import PrepRoadmap, { PREP_STORAGE_KEY } from './PrepRoadmap';

describe('PrepRoadmap', () => {
  let container: HTMLElement;
  let root: Root;
  let storage: Map<string, string>;

  beforeEach(() => {
    const { window, document } = parseHTML('<html><body><main></main></body></html>');
    storage = new Map();
    vi.stubGlobal('window', window);
    vi.stubGlobal('document', document);
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    });
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    container = document.querySelector('main')!;
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  });

  it('restores checked items and progress after remounting', () => {
    act(() => root.render(<PrepRoadmap />));
    const checkbox = container.querySelector('input')!;
    // linkedom does not implement the native checkbox activation behavior.
    checkbox.checked = true;
    act(() => checkbox.dispatchEvent(new window.Event('click', { bubbles: true })));
    expect(container.querySelector('progress')?.getAttribute('value')).toBe('1');
    expect(JSON.parse(storage.get(PREP_STORAGE_KEY)!)).toHaveLength(1);

    act(() => root.unmount());
    root = createRoot(container);
    act(() => root.render(<PrepRoadmap />));

    expect(container.querySelector('input')?.checked).toBe(true);
    expect(container.querySelector('progress')?.getAttribute('value')).toBe('1');
  });

  it.each(['', '{broken', 'null', '{}', '[42]'])('starts unchecked with invalid storage %j', value => {
    storage.set(PREP_STORAGE_KEY, value);
    act(() => root.render(<PrepRoadmap />));
    expect(container.querySelector('input')?.checked).toBe(false);
    expect(container.querySelector('progress')?.getAttribute('value')).toBe('0');
  });

  it('syncs checklist changes from another tab', () => {
    act(() => root.render(<PrepRoadmap />));
    const checkbox = container.querySelector('input')!;
    const exam = roadmaps[0];
    const stage = exam.stages[0];
    const subject = stage.subjects[0];
    const topic = subject.topics[0];
    const id = JSON.stringify([exam.name, stage.name, subject.name, topic.name, topic.syllabusItems[0]]);
    const saved = JSON.stringify([id]);
    storage.set(PREP_STORAGE_KEY, saved);

    act(() => window.dispatchEvent(Object.assign(new window.Event('storage'), {
      key: PREP_STORAGE_KEY, newValue: saved,
    })));
    expect(checkbox.checked).toBe(true);
    expect(container.querySelector('progress')?.getAttribute('value')).toBe('1');

    storage.clear();
    act(() => window.dispatchEvent(Object.assign(new window.Event('storage'), {
      key: null, newValue: null,
    })));
    expect(checkbox.checked).toBe(false);
    expect(container.querySelector('progress')?.getAttribute('value')).toBe('0');
    expect(storage.has(PREP_STORAGE_KEY)).toBe(false);
  });

  it('preserves another tab’s change when toggling before its storage event arrives', () => {
    act(() => root.render(<PrepRoadmap />));
    const first = container.querySelector('input')!;
    first.checked = true;
    act(() => first.dispatchEvent(new window.Event('click', { bubbles: true })));
    const saved = storage.get(PREP_STORAGE_KEY)!;

    act(() => root.unmount());
    storage.clear();
    root = createRoot(container);
    act(() => root.render(<PrepRoadmap />));
    storage.set(PREP_STORAGE_KEY, saved);

    const currentSecond = container.querySelectorAll('input')[1];
    currentSecond.checked = true;
    act(() => currentSecond.dispatchEvent(new window.Event('click', { bubbles: true })));
    expect(JSON.parse(storage.get(PREP_STORAGE_KEY)!)).toEqual([
      JSON.parse(saved)[0], expect.any(String),
    ]);
    expect(container.querySelector('progress')?.getAttribute('value')).toBe('2');
  });

  it('renders only absolute HTTP(S) resource links', () => {
    const urls = ['https://example.org/papers', 'http://example.org/video', 'javascript:alert(1)', 'data:text/html,test', '//example.org', '/relative', 'bad url'];
    act(() => root.render(<PrepRoadmap exams={[{
      name: 'Test exam', noticeQuery: 'Test exam', stages: [{
        name: 'Prelims', subjects: [{ name: 'General studies', topics: [{
          name: 'History', syllabusItems: ['History'],
          pyqLinks: urls.map(url => ({ label: url, url })),
          youtubePlaylists: [],
        }] }],
      }],
    }]} />));
    expect(Array.from(container.querySelectorAll('a'), link => link.getAttribute('href'))).toEqual(urls.slice(0, 2));
  });

  it('includes syllabus, paper archives and channel links for every curated exam', () => {
    expect(roadmaps.map(exam => exam.name)).toEqual(['SSC CGL', 'UPSC CSE', 'IBPS PO', 'BPSC', 'RRB NTPC']);
    for (const exam of roadmaps) {
      act(() => root.render(<PrepRoadmap exams={[exam]} />));
      expect(container.querySelector('input')).not.toBeNull();
      const links = Array.from(container.querySelectorAll('a'), link => new URL(link.href));
      expect(links.some(link => link.hostname === 'www.youtube.com')).toBe(true);
      expect(links.some(link => link.hostname !== 'www.youtube.com')).toBe(true);
      expect(links.every(link => ['http:', 'https:'].includes(link.protocol))).toBe(true);
    }
  });
});
