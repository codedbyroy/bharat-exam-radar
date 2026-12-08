import { useEffect, useState } from 'react';
import {
  buildRoadmapForJob,
  isSafeHttpUrl,
  matchCuratedRoadmapIndex,
  roadmaps,
  type ExamRoadmap,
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

function loadChecklist(fallback: string[] = []): string[] {
  try {
    const raw = window.localStorage.getItem(PREP_STORAGE_KEY);
    if (!raw) return fallback;
    const saved: unknown = JSON.parse(raw);
    if (Array.isArray(saved) && saved.every(item => typeof item === 'string')) return saved;
  } catch {
    return fallback;
  }
  return [];
}

function defaultSelectionFor(activeJob?: Job | null, initialExamId?: string): number {
  if (activeJob) {
    const matched = matchCuratedRoadmapIndex(activeJob);
    return matched >= 0 ? matched : -1;
  }
  const byId = roadmaps.findIndex(item => item.name.toLowerCase() === initialExamId?.toLowerCase());
  return Math.max(0, byId);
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
  const [selection, setSelection] = useState<{ job: Job | null | undefined; initialExamId?: string; index: number }>(() => ({
    job: activeJob,
    initialExamId,
    index: defaultSelectionFor(activeJob, initialExamId),
  }));

  const changed = selection.job !== activeJob || selection.initialExamId !== initialExamId;
  const examIndex = changed ? defaultSelectionFor(activeJob, initialExamId) : selection.index;
  const setExamIndex = (index: number) => setSelection({ job: activeJob, initialExamId, index });

  const [checkedIds, setCheckedIds] = useState<string[]>(() => loadChecklist());

  useEffect(() => {
    const syncChecklist = (event: StorageEvent) => {
      if (event.key === PREP_STORAGE_KEY || event.key === null) {
        setCheckedIds(loadChecklist());
      }
    };
    window.addEventListener('storage', syncChecklist);
    return () => window.removeEventListener('storage', syncChecklist);
  }, []);

  const toggleItem = (id: string, complete: boolean) => {
    const update = (items: string[]) =>
      complete ? [...new Set([...items, id])] : items.filter(item => item !== id);
    const next = update(loadChecklist(checkedIds));
    try {
      window.localStorage.setItem(PREP_STORAGE_KEY, JSON.stringify(next));
      setCheckedIds(next);
    } catch {
      setCheckedIds(update);
    }
  };

  const matchedCuratedIndex = activeJob ? matchCuratedRoadmapIndex(activeJob) : -1;
  const showFallbackPill = Boolean(activeJob && matchedCuratedIndex === -1);
  const exam = examIndex === -1 && activeJob ? buildRoadmapForJob(activeJob) : (roadmaps[examIndex] ?? roadmaps[0]);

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

  const isActiveJobTimelineVisible = Boolean(
    activeJob &&
    ((examIndex === -1 && matchedCuratedIndex === -1) || (matchedCuratedIndex >= 0 && examIndex === matchedCuratedIndex)),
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
          <p>Choose an exam, explore each stage, and track your checklist items.</p>
        </div>
        <button type="button" className="roadmap-notices" onClick={() => onViewNotices(exam.noticeQuery, exam)}>
          View live notices
        </button>
      </header>

      <div className="roadmap-exams" aria-label="Choose exam">
        {showFallbackPill && activeJob && (
          <button type="button" aria-pressed={examIndex === -1} onClick={() => setExamIndex(-1)}>
            {activeJob.title} (Generic outline)
          </button>
        )}
        {roadmaps.map((item, index) => (
          <button type="button" key={item.name} aria-pressed={index === examIndex} onClick={() => setExamIndex(index)}>
            {item.name}
          </button>
        ))}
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

      <div className="roadmap-progress">
        <div className="roadmap-progress-row">
          <strong>Checklist progress: {completedCount} of {totalCount} listed topics ({progressPct}%)</strong>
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
