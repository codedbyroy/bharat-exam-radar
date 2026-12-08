import { parseHTML } from 'linkedom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildRoadmapForJob, examCatalog, genericOutlineCategories, migrateLegacyStudyProgress, roadmaps, STUDY_PROGRESS_KEY } from '../data/roadmaps';
import PrepRoadmap, { PREP_STORAGE_KEY } from './PrepRoadmap';
import RoadmapHub from './RoadmapHub';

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

  it('matches UPSC Civil Services to UPSC CSE and SSC CHSL to SSC CHSL while excluding unrelated exams and handling short timelines', () => {
    const upscCivil = { id: 'seed-1', title: 'UPSC Civil Services', organization: 'UPSC', category: 'UPSC', examDate: '2026-12-10' };
    const nda = { id: 'seed-8', title: 'NDA Examination', organization: 'UPSC', category: 'Defence' };
    const chsl = { id: 'seed-3', title: 'SSC CHSL', organization: 'SSC', category: 'SSC' };

    expect(buildRoadmapForJob(upscCivil).name).toBe('UPSC CSE');
    expect(buildRoadmapForJob(upscCivil).isFallback).toBeUndefined();
    expect(buildRoadmapForJob(nda).isFallback).toBe(true);
    expect(buildRoadmapForJob(chsl).name).toBe('SSC CHSL');
    expect(buildRoadmapForJob(chsl).isFallback).toBeUndefined();
    expect(examCatalog).toHaveLength(13);
    expect(genericOutlineCategories.length).toBeGreaterThanOrEqual(7);

    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-08T10:00:00+05:30'));
    try {
      act(() => root.render(<RoadmapHub activeJob={upscCivil} onViewNotices={() => {}} />));
      expect(container.textContent).toContain('D-2');
      expect(container.textContent).toContain('finishing on 10 Dec 2026');
      expect(container.textContent).toContain('Checklist progress:');
      expect(container.textContent).not.toContain('% ready');
      expect(container.textContent).toContain('matched to UPSC CSE outline');

      const checkbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
      checkbox.checked = true;
      act(() => checkbox.dispatchEvent(new window.Event('click', { bubbles: true })));
      expect(container.textContent).toContain('Checklist progress: 1 of');

      act(() => root.render(<RoadmapHub onViewNotices={() => {}} initialExamId="UPSC CSE" />));
      expect(container.textContent).toContain('Checklist progress: 1 of');
    } finally {
      vi.useRealTimers();
    }
  });

  it('migrates legacy study progress without dropping unmappable entries and surfaces storage write errors', () => {
    const legacyId = JSON.stringify(['SSC CGL', 'Tier I', 'Quantitative Aptitude', 'Arithmetic', 'Percentages, ratio and proportion']);
    const unmappableId = JSON.stringify(['Custom Legacy Exam', 'Stage 1', 'Subject', 'Topic', 'Legacy Item']);
    storage.set(STUDY_PROGRESS_KEY, JSON.stringify({
      'ssc-cgl': { [legacyId]: true },
      'custom-legacy': { [unmappableId]: true },
    }));
    const memoryStorage = {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => { storage.set(key, value); },
      removeItem: (key: string) => { storage.delete(key); },
    };
    const migrated = migrateLegacyStudyProgress([], memoryStorage, [], PREP_STORAGE_KEY);
    expect(migrated.migratedCount).toBe(1);
    expect(migrated.checklist).toHaveLength(1);
    expect(JSON.parse(storage.get(STUDY_PROGRESS_KEY)!)).toEqual({ 'custom-legacy': { [unmappableId]: true } });

    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: () => { throw new Error('QuotaExceededError'); },
      removeItem: (key: string) => { storage.delete(key); },
    });
    act(() => root.render(<RoadmapHub onViewNotices={() => {}} />));
    const checkbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
    checkbox.checked = true;
    act(() => checkbox.dispatchEvent(new window.Event('click', { bubbles: true })));
    expect(container.textContent).toContain('Retry save');
    expect(container.textContent).toContain('Export progress');
  });
});
