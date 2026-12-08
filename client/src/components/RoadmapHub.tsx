import { useEffect, useMemo, useState } from 'react';
import {
  buildCategoryRoadmap,
  buildRoadmapForJob,
  examCatalog,
  genericOutlineCategories,
  isSafeHttpUrl,
  matchCuratedRoadmapIndex,
  migrateLegacyStudyProgress,
  STUDY_PROGRESS_KEY,
  type ExamRoadmap,
  type ProgressMap,
  type RoadmapTopic,
} from '../data/roadmaps';
import type { Job } from '../types';
import { isDeadlinePast, istToday, parseNoticeDate } from './format';
import { PREP_STORAGE_KEY } from './PrepRoadmap';
import './roadmap.css';

export interface RoadmapHubProps {
  onViewNotices: (categoryOrQuery: string, roadmap?: ExamRoadmap) => void;
  activeJob?: Job | null;
  initialExamId?: string;
}

type SelectionState =
  | { kind: 'curated'; index: number }
  | { kind: 'job' }
  | { kind: 'category'; category: string };

function countProgressEntries(map: ProgressMap): number {
  return Object.values(map).reduce(
    (sum, items) => sum + Object.values(items).filter(Boolean).length,
    0,
  );
}

function readChecklistState(fallback: string[] = [], activeJob?: Job | null): {
  items: string[];
  unmappable: ProgressMap;
  persistenceFailed: boolean;
  migratedCount: number;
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
    const extraRoadmaps = activeJob ? [buildRoadmapForJob(activeJob)] : [];
    const migrated = migrateLegacyStudyProgress(base, window.localStorage, extraRoadmaps, PREP_STORAGE_KEY);
    return {
      items: migrated.checklist,
      unmappable: migrated.unmappableEntries,
      persistenceFailed: readFailed || migrated.persistenceFailed,
      migratedCount: migrated.migratedCount,
    };
  } catch {
    return {
      items: base,
      unmappable: {},
      persistenceFailed: true,
      migratedCount: 0,
    };
  }
}

function defaultSelectionFor(activeJob?: Job | null, initialExamId?: string): SelectionState {
  if (activeJob) {
    const matched = matchCuratedRoadmapIndex(activeJob, examCatalog);
    return matched >= 0 ? { kind: 'curated', index: matched } : { kind: 'job' };
  }
  if (initialExamId) {
    const needle = initialExamId.trim().toLowerCase();
    const byId = examCatalog.findIndex(
      item => item.name.toLowerCase() === needle || item.id?.toLowerCase() === needle,
    );
    if (byId >= 0) return { kind: 'curated', index: byId };
    const cat = genericOutlineCategories.find(c => c.toLowerCase() === needle);
    if (cat) return { kind: 'category', category: cat };
  }
  return { kind: 'curated', index: 0 };
}

function examTimelineSummary(activeJob: Job, now = Date.now()) {
  const parsed = parseNoticeDate(activeJob.examDate);
  if (!parsed) return null;
  const todayDay = Date.parse(`${istToday(now)}T00:00:00Z`);
  const days = Math.round((parsed.dayMs - todayDay) / 86_400_000);
  const past = isDeadlinePast(parsed, now);
  if (past || days < 0) {
    return {
      tone: 'past' as const,
      badge: 'Exam passed',
      text: `Exam date (${parsed.formatted}) has already passed — pre-exam pacing is no longer active.`,
    };
  }
  if (days === 0) {
    return {
      tone: 'urgent' as const,
      badge: 'Exam today',
      text: `Exam is today (${parsed.formatted}) — focus on revision notes and exam-day essentials only.`,
    };
  }
  if (days < 21) {
    return {
      tone: 'urgent' as const,
      badge: `D-${days}`,
      text: `Only ${days} ${days === 1 ? 'day' : 'days'} left until ${parsed.formatted}. A multi-week schedule exceeds remaining time — focus on high-yield revision and previous papers finishing on ${parsed.formatted}.`,
    };
  }
  const weeks = Math.floor(days / 7);
  return {
    tone: 'normal' as const,
    badge: `D-${days}`,
    text: `${days} days (${weeks} ${weeks === 1 ? 'week' : 'weeks'}) until exam on ${parsed.formatted}. Pacing should finish on or before ${parsed.formatted}.`,
  };
}

export default function RoadmapHub({ onViewNotices, activeJob, initialExamId }: RoadmapHubProps) {
  const [selectionState, setSelectionState] = useState<{
    job: Job | null | undefined;
    initialExamId?: string;
    value: SelectionState;
  }>(() => ({
    job: activeJob,
    initialExamId,
    value: defaultSelectionFor(activeJob, initialExamId),
  }));

  const changed = selectionState.job !== activeJob || selectionState.initialExamId !== initialExamId;
  const currentSelection = changed ? defaultSelectionFor(activeJob, initialExamId) : selectionState.value;
  const setSelection = (value: SelectionState) => setSelectionState({ job: activeJob, initialExamId, value });

  const [initialStorage] = useState(() => readChecklistState([], activeJob));
  const [checkedIds, setCheckedIds] = useState<string[]>(initialStorage.items);
  const [unmappable, setUnmappable] = useState<ProgressMap>(initialStorage.unmappable);
  const [storageError, setStorageError] = useState<boolean>(initialStorage.persistenceFailed);
  const [saveRecovered, setSaveRecovered] = useState(false);
  const [exportPayload, setExportPayload] = useState<string | null>(null);
  const [copiedExport, setCopiedExport] = useState(false);

  useEffect(() => {
    const syncChecklist = (event: StorageEvent) => {
      if (event.key === PREP_STORAGE_KEY || event.key === STUDY_PROGRESS_KEY || event.key === null) {
        const next = readChecklistState([], activeJob);
        setCheckedIds(next.items);
        setUnmappable(next.unmappable);
        setStorageError(next.persistenceFailed);
      }
    };
    window.addEventListener('storage', syncChecklist);
    return () => window.removeEventListener('storage', syncChecklist);
  }, [activeJob]);

  useEffect(() => {
    if (!activeJob) return;
    const next = readChecklistState(checkedIds, activeJob);
    if (next.migratedCount > 0) {
      setCheckedIds(next.items);
      setUnmappable(next.unmappable);
    }
    if (next.persistenceFailed) {
      setStorageError(true);
    }
  }, [activeJob]);

  const toggleItem = (id: string, complete: boolean) => {
   const update = (items: string[]) =>
    complete ? [...new Set([...items, id])] : items.filter(item => item !== id);
   // Base the toggle on the in-memory draft, not a fresh storage read: when storage
   // writes fail, re-reading the last persisted checklist would silently discard
   // unsaved session changes on the next toggle.
   const next = update(checkedIds);
   setSaveRecovered(false);
    try {
      window.localStorage.setItem(PREP_STORAGE_KEY, JSON.stringify(next));
      setCheckedIds(next);
      setStorageError(false);
    } catch {
      setCheckedIds(next);
      setStorageError(true);
    }
  };

  const retryPersist = () => {
    try {
      window.localStorage.setItem(PREP_STORAGE_KEY, JSON.stringify(checkedIds));
      if (Object.keys(unmappable).length > 0) {
        window.localStorage.setItem(STUDY_PROGRESS_KEY, JSON.stringify(unmappable));
      }
      setStorageError(false);
      setSaveRecovered(true);
    } catch {
      setStorageError(true);
      setSaveRecovered(false);
    }
  };

  const exportProgress = () => {
    const payload = JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        checklist: checkedIds,
        ...(Object.keys(unmappable).length > 0 ? { legacyUnmappable: unmappable } : {}),
      },
      null,
      2,
    );
    setExportPayload(payload);
    setCopiedExport(false);
    try {
      if (typeof Blob !== 'undefined' && typeof URL.createObjectURL === 'function') {
        const blob = new Blob([payload], { type: 'application/json' });
        const href = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = href;
        anchor.download = 'bharat-exam-radar-roadmap-progress.json';
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
        URL.revokeObjectURL(href);
      }
    } catch {
      // Inline export preview stays visible even when programmatic download fails.
    }
  };

  const copyExport = async () => {
    if (!exportPayload) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(exportPayload);
        setCopiedExport(true);
      }
    } catch {
      setCopiedExport(false);
    }
  };

  const matchedCuratedIndex = activeJob ? matchCuratedRoadmapIndex(activeJob, examCatalog) : -1;
  const showFallbackPill = Boolean(activeJob && matchedCuratedIndex === -1);

  const exam: ExamRoadmap = useMemo(() => {
    if (currentSelection.kind === 'job' && activeJob) {
      return buildRoadmapForJob(activeJob);
    }
    if (currentSelection.kind === 'category') {
      return buildCategoryRoadmap(currentSelection.category);
    }
    return examCatalog[currentSelection.kind === 'curated' ? currentSelection.index : 0] ?? examCatalog[0];
  }, [currentSelection, activeJob]);

  const allItemIds = exam.stages.flatMap(stage =>
    stage.subjects.flatMap(subject =>
      subject.topics.flatMap(topic =>
        topic.syllabusItems.map(label => JSON.stringify([exam.name, stage.name, subject.name, topic.name, label])),
      ),
    ),
  );
  const completedCount = allItemIds.filter(id => checkedIds.includes(id)).length;
  const totalCount = allItemIds.length;
  const progressPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  const unmappableCount = countProgressEntries(unmappable);

  const isActiveJobTimelineVisible = Boolean(
    activeJob &&
    ((currentSelection.kind === 'job' && matchedCuratedIndex === -1) ||
      (matchedCuratedIndex >= 0 && currentSelection.kind === 'curated' && currentSelection.index === matchedCuratedIndex)),
  );
  const timeline = isActiveJobTimelineVisible && activeJob ? examTimelineSummary(activeJob) : null;

  const renderTopic = (stageName: string, subjectName: string, topic: RoadmapTopic, key: string) => (
    <details className="roadmap-topic" key={key}>
      <summary>{topic.name}</summary>
      <div className="roadmap-topic-content">
        <h5>Syllabus checklist</h5>
        {topic.syllabusItems.map(item => {
          const itemId = JSON.stringify([exam.name, stageName, subjectName, topic.name, item]);
          return (
            <label className="roadmap-check" key={itemId}>
              <input
                type="checkbox"
                checked={checkedIds.includes(itemId)}
                onChange={event => toggleItem(itemId, event.currentTarget.checked)}
              />{' '}
              {item}
            </label>
          );
        })}
        <h5>Previous year questions</h5>
        {topic.pyqLinks.map(link => {
          const safe = isSafeHttpUrl(link.url);
          return safe ? (
            <a key={link.url} href={safe.href} target="_blank" rel="noreferrer">
              {link.label} ↗
            </a>
          ) : null;
        })}
        <h5>Video resources</h5>
        {topic.youtubePlaylists.map(link => {
          const safe = isSafeHttpUrl(link.url);
          return safe ? (
            <a key={link.url} href={safe.href} target="_blank" rel="noreferrer">
              {link.label} · {link.channel} ↗
            </a>
          ) : null;
        })}
      </div>
    </details>
  );

  return (
    <section className="roadmap-hub" aria-label="Exam roadmaps">
      <header className="roadmap-header">
        <div>
          <p className="roadmap-eyebrow">YOUR STUDY PATH</p>
          <h2>Exam roadmaps</h2>
          <p>Choose an exam or category outline, explore each stage, and track your checklist items.</p>
        </div>
        <button type="button" className="roadmap-notices" onClick={() => onViewNotices(exam.noticeQuery, exam)}>
          View live notices
        </button>
      </header>

      <div className="roadmap-exams" aria-label="Choose exam">
        {showFallbackPill && activeJob && (
          <button
            type="button"
            aria-pressed={currentSelection.kind === 'job'}
            onClick={() => setSelection({ kind: 'job' })}
          >
            {activeJob.title} (Generic outline)
          </button>
        )}
        {examCatalog.map((item, index) => (
          <button
            type="button"
            key={item.name}
            aria-pressed={currentSelection.kind === 'curated' && currentSelection.index === index}
            onClick={() => setSelection({ kind: 'curated', index })}
          >
            {item.name}
          </button>
        ))}
      </div>

      <div className="roadmap-category-outlines" aria-label="Category study outlines">
        <span className="roadmap-outline-label">Generic category outlines:</span>
        <div className="roadmap-exams roadmap-exams--secondary">
          {genericOutlineCategories.map(category => (
            <button
              type="button"
              key={category}
              aria-pressed={currentSelection.kind === 'category' && currentSelection.category === category}
              onClick={() => setSelection({ kind: 'category', category })}
            >
              {category}
            </button>
          ))}
        </div>
      </div>

      {isActiveJobTimelineVisible && activeJob && (
        <div className="roadmap-banner" role="status">
          <strong>Linked notice:</strong> {activeJob.title} ({activeJob.organization})
          {matchedCuratedIndex >= 0 ? ` — matched to ${exam.name} outline.` : ''}
        </div>
      )}

      {exam.isFallback && (
        <div className="roadmap-banner roadmap-banner--warning" role="status">
          <strong>Generic outline (unverified):</strong> Built from notice category and selection stages. Verify the exact official syllabus and exam pattern in the notification.
        </div>
      )}

      {timeline && (
        <div className={`roadmap-banner roadmap-banner--${timeline.tone}`} role="status">
          <span className="roadmap-d-badge">{timeline.badge}</span> {timeline.text}
        </div>
      )}

      {storageError && (
        <div className="roadmap-banner roadmap-banner--warning" role="alert">
          <p className="roadmap-alert-text">
            <strong>Storage warning:</strong> Could not save your checklist progress to browser storage. Your changes are kept in memory for this session only.
          </p>
          <div className="roadmap-alert-actions">
            <button type="button" className="roadmap-inline-btn" onClick={retryPersist}>
              Retry save
            </button>
            <button type="button" className="roadmap-inline-btn" onClick={exportProgress}>
              Export progress
            </button>
          </div>
        </div>
      )}

      {saveRecovered && !storageError && (
        <div className="roadmap-banner" role="status">
          Checklist progress saved to browser storage.
        </div>
      )}

      {unmappableCount > 0 && (
        <div className="roadmap-banner" role="status">
          <span>
            Kept {unmappableCount} earlier custom study {unmappableCount === 1 ? 'item' : 'items'} that could not be mapped to a built-in exam outline.
          </span>{' '}
          <button type="button" className="roadmap-inline-btn" onClick={exportProgress}>
            Export progress
          </button>
        </div>
      )}

      {exportPayload !== null && (
        <div className="roadmap-export-box" role="region" aria-label="Exported checklist progress">
          <div className="roadmap-export-head">
            <strong>Checklist progress backup (JSON)</strong>
            <div className="roadmap-alert-actions">
              <button type="button" className="roadmap-inline-btn" onClick={() => void copyExport()}>
                {copiedExport ? 'Copied' : 'Copy JSON'}
              </button>
              <button type="button" className="roadmap-inline-btn" onClick={() => setExportPayload(null)}>
                Close
              </button>
            </div>
          </div>
          <textarea
            readOnly
            aria-label="Exported checklist JSON"
            rows={4}
            value={exportPayload}
          />
        </div>
      )}

      <div className="roadmap-progress">
        <div className="roadmap-progress-row">
          <strong>Checklist progress: {completedCount} of {totalCount} listed topics ({progressPct}%)</strong>
          <button type="button" className="roadmap-inline-btn" onClick={exportProgress}>
            Export progress
          </button>
        </div>
        <progress aria-label="Listed topic checklist progress" value={completedCount} max={totalCount || 1} />
        <p className="roadmap-progress-note">
          Tracks listed study topics only — not full exam readiness or complete syllabus coverage.
        </p>
      </div>

      <div className="roadmap-stages">
        {exam.stages.map((stage, stageIndex) => (
          <section className="roadmap-stage" key={stage.name}>
            <div className="roadmap-stage-heading">
              <span>{String(stageIndex + 1).padStart(2, '0')}</span>
              <h3>{stage.name}</h3>
            </div>
            <div className="roadmap-subjects">
              {stage.subjects.map((subject, subjectIndex) => (
                <div className="roadmap-subject" key={subject.name}>
                  <h4>{subject.name}</h4>
                  {subject.topics.map((topic, topicIndex) =>
                    renderTopic(
                      stage.name,
                      subject.name,
                      topic,
                      `${exam.name}:${stageIndex}:${subjectIndex}:${topicIndex}`,
                    ),
                  )}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </section>
  );
}
