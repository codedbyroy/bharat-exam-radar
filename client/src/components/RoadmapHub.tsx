import { useEffect, useRef, useState } from 'react';
import {
  applyProgressToggle, buildRoadmapForJob, examCatalog, examIdFor, itemIdFor,
  loadProgress, planForJob, readiness, roadmapForExamId, safeResourceUrl,
  saveProgress, STUDY_PROGRESS_KEY, type ProgressMap, type RoadmapTopic,
} from '../data/roadmaps';
import type { Job } from '../types';
import './roadmap.css';

export interface RoadmapHubProps {
  onViewNotices: (categoryOrQuery: string) => void;
  activeJob?: Job | null;
  initialExamId?: string;
  now?: number;
}

const catalog = examCatalog.map(exam => {
  const job: Job = {
    id: exam.name, title: exam.name, category: exam.category ?? '', organization: '',
    qualification: [], minAge: 0, maxAge: 0, state: 'All India', notificationUrl: '', applyUrl: '',
  };
  return { exam, job, examId: examIdFor(job) };
});

const sourceLabels = {
  exam: 'Exam date',
  deadline: 'Application deadline',
  default: 'Default study schedule',
  nextCycle: 'Next exam cycle',
};

function topicTags(topic: RoadmapTopic) {
  return <>
    <span className="roadmap-tag">{topic.weightage === undefined ? 'Weightage unavailable' : `${topic.weightage}% weightage`}</span>
    <span className="roadmap-tag">{topic.difficulty ?? 'Difficulty unavailable'}</span>
  </>;
}

export default function RoadmapHub({ onViewNotices, activeJob, initialExamId, now = Date.now() }: RoadmapHubProps) {
  const jobExamId = activeJob ? examIdFor(activeJob) : undefined;
  const initialSelection = catalog.find(({ exam, examId }) =>
    examId === initialExamId || exam.name.toLowerCase() === initialExamId?.toLowerCase()
  ) ?? catalog[0];
  const defaultExamId = jobExamId ?? initialSelection.examId;
  const [selection, setSelection] = useState({ activeJob, initialExamId, examId: defaultExamId });
  const examId = selection.activeJob === activeJob && selection.initialExamId === initialExamId
    ? selection.examId
    : defaultExamId;
  const [progress, setProgress] = useState<ProgressMap>({});
  const checkboxRefs = useRef(new Map<string, HTMLInputElement>());

  useEffect(() => {
    setProgress(loadProgress());
    const onStorage = (event: StorageEvent) => {
      if (event.key === STUDY_PROGRESS_KEY || event.key === null) setProgress(loadProgress());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const selectedJob = activeJob && examId === jobExamId ? activeJob : null;
  const entry = catalog.find(item => item.examId === examId) ?? initialSelection;
  const roadmap = selectedJob
    ? roadmapForExamId(examId) ?? buildRoadmapForJob(selectedJob)
    : entry.exam;
  const schedule = planForJob(selectedJob ?? entry.job, now);
  const stages = roadmap.stages.map(stage => ({
    ...stage,
    subjects: stage.subjects.map(subject => ({
      ...subject,
      topics: subject.topics.map(topic => {
        const path = [stage.name, subject.name, topic.id ?? topic.name];
        return {
          topic, id: itemIdFor(...path),
          items: topic.syllabusItems.map(label => ({ label, id: itemIdFor(...path, label) })),
        };
      }),
    })),
  }));
  const topics = stages.flatMap(stage => stage.subjects.flatMap(subject => subject.topics));
  const topicsById = new Map(topics.map(topic => [topic.id, topic]));
  // The legacy job builder can return a curated syllabus for a custom exam ID.
  const syllabusDiffers = schedule.phases.some(phase => phase.topicIds.some(id => !topicsById.has(id)));
  const phases = schedule.phases.map((phase, index) => ({
    ...phase,
    topicIds: syllabusDiffers ? topics.filter((_, i) => i % schedule.phases.length === index).map(({ id }) => id) : phase.topicIds,
  }));
  const plan = { ...schedule, phases, examName: roadmap.name, stageCount: stages.length };
  const phaseCounts = readiness(plan, roadmap, progress);
  const done = phaseCounts.reduce((sum, phase) => sum + phase.done, 0);
  const total = phaseCounts.reduce((sum, phase) => sum + phase.total, 0);
  const pct = total ? Math.round(100 * done / total) : 0;
  const isChecked = (id: string) => progress[plan.examId]?.[id] === true;
  const nextItem = phases.flatMap(phase => phase.topicIds.flatMap(id => topicsById.get(id)?.items ?? []))
    .find(item => !isChecked(item.id));
  const days = plan.daysLeftRaw ?? (plan.targetSource === 'default' ? plan.totalWeeks * 7 : 0);
  const weeksLeft = days < 0 ? plan.totalWeeks : Math.ceil(days / 7);

  function toggle(itemId: string, checked: boolean) {
    const next = applyProgressToggle(progress, plan.examId, itemId, checked);
    saveProgress(next);
    setProgress(next);
  }

  function toggleTopic(items: { id: string }[], checked: boolean) {
    const next = items.reduce((current, { id }) =>
      applyProgressToggle(current, plan.examId, id, checked), progress);
    saveProgress(next);
    setProgress(next);
  }

  function focusItem(id: string) {
    const checkbox = checkboxRefs.current.get(id);
    const accordion = checkbox?.closest('details');
    if (accordion) accordion.open = true;
    checkbox?.focus();
  }

  function resourceLink(url: string, label: string) {
    const href = safeResourceUrl(url);
    return href ? <a key={label + url} href={href} target="_blank" rel="noopener noreferrer">{label}</a> : null;
  }

  const chips = activeJob ? [
    { examId: jobExamId, label: activeJob.title },
    ...catalog.filter(item => item.examId !== jobExamId).map(item => ({ examId: item.examId, label: item.exam.name })),
  ] : catalog.map(item => ({ examId: item.examId, label: item.exam.name }));

  return (
    <section className="roadmap-hub" aria-label="Exam preparation plan">
      <header className="roadmap-header">
        <div>
          <p className="roadmap-eyebrow">YOUR STUDY PATH</p>
          <h2>Exam preparation plan</h2>
          <p>Choose an exam, plan your study weeks, and track your preparation.</p>
        </div>
        <button type="button" className="roadmap-notices prep-cta" onClick={() => onViewNotices(plan.examName)}>
          View live notices
        </button>
      </header>

      <div className="roadmap-chip-row roadmap-exams" role="group" aria-label="Choose exam">
        {chips.map(({ examId: id, label }) => id && (
          <button type="button" className="roadmap-chip" key={id} aria-pressed={id === plan.examId}
            onClick={() => setSelection({ activeJob, initialExamId, examId: id })}>{label}</button>
        ))}
      </div>

      <div className="roadmap-countdown">
        <strong>{days < 0 ? 'plan ready' : `D-${days}`}</strong>
        <span>{weeksLeft} {weeksLeft === 1 ? 'week' : 'weeks'} left</span>
        <span>{sourceLabels[plan.targetSource]}</span>
        <span>{plan.stageCount} {plan.stageCount === 1 ? 'stage' : 'stages'}</span>
      </div>

      <div className="roadmap-readiness">
        <progress className="roadmap-progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0}
          aria-valuemax={100} aria-label={`${plan.examName} readiness`} value={pct} max={100} />
        <p aria-live="polite">{pct}% ready · {done} of {total} items</p>
        {nextItem && <button type="button" className="roadmap-resume" onClick={() => focusItem(nextItem.id)}>
          Resume: {nextItem.label}
        </button>}
      </div>

      <div className="roadmap-phases">
        {phases.map((phase, index) => (
          <article className="roadmap-phase" data-phase={phase.id} key={phase.id}>
            <h3>{phase.name}</h3>
            <p><time dateTime={phase.startDate}>{phase.startDate}</time> – <time dateTime={phase.endDate}>{phase.endDate}</time></p>
            <p>Focus: {phase.stageNames.join(', ') || phase.name}</p>
            <p>{phaseCounts[index].done}/{phaseCounts[index].total} done</p>
            {!!phase.topicIds.length && <ul>
              {phase.topicIds.map(id => {
                const entry = topicsById.get(id);
                return entry && <li key={id}>{entry.topic.name} {topicTags(entry.topic)}</li>;
              })}
            </ul>}
          </article>
        ))}
      </div>

      <div className="roadmap-stages">
        {stages.map(stage => (
          <section className="roadmap-stage" key={stage.name}>
            <div className="roadmap-stage-heading"><h3>{stage.name}</h3></div>
            <div className="roadmap-subjects">
              {stage.subjects.map(subject => (
                <div className="roadmap-subject" key={subject.name}>
                  <h4>{subject.name}</h4>
                  {subject.topics.map(({ topic, id, items }) => (
                    <details className="roadmap-topic" key={itemIdFor(plan.examId, id)}>
                      <summary>
                        {topic.name} {topicTags(topic)}{' '}
                        <span className="roadmap-topic__counter">{items.filter(item => isChecked(item.id)).length}/{items.length}</span>
                      </summary>
                      <div className="roadmap-topic-content">
                        <h5>Syllabus checklist</h5>
                        <div className="roadmap-topic-actions">
                          <button type="button" onClick={() => toggleTopic(items, true)}>Mark all</button>
                          <button type="button" onClick={() => toggleTopic(items, false)}>Clear</button>
                        </div>
                        {items.map(item => (
                          <label className="roadmap-check" key={item.id}>
                            <input type="checkbox" ref={node => {
                              if (node) checkboxRefs.current.set(item.id, node);
                              else checkboxRefs.current.delete(item.id);
                            }} checked={isChecked(item.id)} onChange={event => toggle(item.id, event.target.checked)} />
                            {' '}{item.label}
                          </label>
                        ))}
                        <h5>Previous year questions</h5>
                        {topic.pyqYears?.map(link => resourceLink(link.url, `${link.year} · ${link.label}`))}
                        {topic.pyqLinks.map(link => resourceLink(link.url, link.label))}
                        <h5>YouTube lectures</h5>
                        {topic.youtubePlaylists.map(link => resourceLink(link.url, `${link.label} · ${link.channel}`))}
                      </div>
                    </details>
                  ))}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </section>
  );
}
