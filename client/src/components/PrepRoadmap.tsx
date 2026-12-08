import { useEffect, useState, type CSSProperties } from 'react';
import {
  migrateLegacyStudyProgress,
  roadmaps,
  safeResourceUrl,
  STUDY_PROGRESS_KEY,
  type ExamRoadmap,
} from '../data/roadmaps';

export const PREP_STORAGE_KEY = 'bharat-exam-radar:prep-roadmap:v1';

function readStorageState(fallback: string[] = [], extraRoadmaps: readonly ExamRoadmap[] = []): {
  items: string[];
  persistenceError: boolean;
} {
  let base: string[] = [];
  let readFailed = false;
  try {
    const raw = window.localStorage.getItem(PREP_STORAGE_KEY);
    if (raw) {
      const saved: unknown = JSON.parse(raw);
      if (Array.isArray(saved) && saved.every(item => typeof item === 'string')) {
        base = saved;
      }
    }
  } catch {
    readFailed = true;
    base = fallback;
  }

  try {
    const migrated = migrateLegacyStudyProgress(base, window.localStorage, extraRoadmaps, PREP_STORAGE_KEY);
    return {
      items: migrated.checklist,
      persistenceError: readFailed || migrated.persistenceFailed,
    };
  } catch {
    return { items: base, persistenceError: true };
  }
}

function loadChecklist(fallback: string[] = [], extraRoadmaps: readonly ExamRoadmap[] = []): string[] {
  return readStorageState(fallback, extraRoadmaps).items;
}

const tapTarget: CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 8, minHeight: 44,
  minWidth: 44, maxWidth: '100%', boxSizing: 'border-box',
};

function ResourceLinks({ links }: { links: { label: string; url: string }[] }) {
  const rendered = new Set<string>();
  return links.map(link => {
    const href = safeResourceUrl(link.url);
    if (!href || rendered.has(href)) return null;
    rendered.add(href);
    return <a key={href} href={href} target="_blank" rel="noopener noreferrer" style={tapTarget}>{link.label}</a>;
  });
}

/**
 * Not mounted in the app. App.tsx renders RoadmapHub; this component is an alternate
 * rendering of the same roadmaps data. Kept for reuse and covered by PrepRoadmap.test.tsx.
 */
export default function PrepRoadmap({ exams = roadmaps }: { exams?: readonly ExamRoadmap[] } = {}) {
  const [selected, setSelected] = useState(0);
  const [initialState] = useState(() => readStorageState([], exams));
  const [checked, setChecked] = useState<string[]>(initialState.items);
  const [saveError, setSaveError] = useState(initialState.persistenceError);

  useEffect(() => {
    function syncChecklist(event: StorageEvent) {
      if (event.key === PREP_STORAGE_KEY || event.key === STUDY_PROGRESS_KEY || event.key === null) {
        const next = readStorageState([], exams);
        setChecked(next.items);
        setSaveError(next.persistenceError);
      }
    }

    window.addEventListener('storage', syncChecklist);
    return () => window.removeEventListener('storage', syncChecklist);
  }, [exams]);

  function toggleItem(id: string, complete: boolean) {
    const updateItem = (items: string[]) =>
      complete ? [...new Set([...items, id])] : items.filter(item => item !== id);

    const next = updateItem(loadChecklist(checked, exams));
    try {
      window.localStorage.setItem(PREP_STORAGE_KEY, JSON.stringify(next));
      setChecked(next);
      setSaveError(false);
    } catch {
      setChecked(updateItem);
      setSaveError(true);
    }
  }

  function retrySave() {
    try {
      window.localStorage.setItem(PREP_STORAGE_KEY, JSON.stringify(checked));
      setSaveError(false);
    } catch {
      setSaveError(true);
    }
  }

  const exam = exams[selected] ?? exams[0];
  if (!exam) return null;

  const stages = exam.stages.map(stage => ({
    name: stage.name,
    topics: stage.subjects.flatMap(subject => subject.topics.map(topic => ({
      ...topic,
      items: topic.syllabusItems.map(label => ({
        label, id: JSON.stringify([exam.name, stage.name, subject.name, topic.name, label]),
      })),
    }))),
  }));
  const topics = stages.flatMap(stage => stage.topics);
  const items = topics.flatMap(topic => topic.items);
  const completed = items.filter(item => checked.includes(item.id)).length;

  return (
    <section aria-label="Prep roadmap" style={{ minWidth: 0, maxWidth: '100%', overflowWrap: 'anywhere' }}>
      <h2>Prep roadmap</h2>
      <label>
        <span style={{ display: 'block' }}>Choose an exam</span>
        <select style={{ ...tapTarget, width: '100%' }} value={exams.indexOf(exam)} onChange={event => setSelected(Number(event.currentTarget.value))}>
          {exams.map((entry, index) => <option key={entry.name} value={index}>{entry.name}</option>)}
        </select>
      </label>
      {saveError && (
        <div role="alert">
          Could not save checklist progress to browser storage. Changes apply to this session only.{' '}
          <button type="button" onClick={retrySave}>Retry save</button>
        </div>
      )}
      <p role="status">{completed} of {items.length} syllabus items complete</p>
      <progress aria-label="Syllabus progress" value={completed} max={items.length || 1} style={{ width: '100%' }} />
      {stages.map(stage => (
        <section key={stage.name}>
          <h3>{stage.name}</h3>
          {stage.topics.map(topic => (
            <div key={topic.items[0]?.id ?? topic.name}>
              <h4>{topic.name}</h4>
              {topic.items.map(({ id, label }) => (
                <label key={id} style={tapTarget}>
                  <input
                    type="checkbox"
                    checked={checked.includes(id)}
                    onChange={event => toggleItem(id, event.currentTarget.checked)}
                  />
                  <span style={{ minWidth: 0 }}>{label}</span>
                </label>
              ))}
            </div>
          ))}
        </section>
      ))}
      <h3>Previous year questions</h3>
      <ResourceLinks links={topics.flatMap(topic => topic.pyqLinks)} />
      <h3>YouTube resources</h3>
      <ResourceLinks links={topics.flatMap(topic => topic.youtubePlaylists.map(link => ({ ...link, label: link.channel + ' · ' + link.label })))} />
    </section>
  );
}
