import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useId, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  applyProgressToggle, buildRoadmapForJob, examCatalog, examIdFor, graphNodesFor,
  loadProgress, migrateProgress, planForJob, readiness, safeResourceUrl,
  saveProgress, STUDY_PROGRESS_KEY, stepperFor, type GraphNode, type ProgressMap, type StudyPlanPhase,
} from '../data/roadmaps';
import type { Job } from '../types';
import { formatDate } from './format';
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

function topicsForPhases(phases: StudyPlanPhase[], topicsById: Map<string, GraphNode['topics'][number]>) {
  const seen = new Set<string>();
  return phases.flatMap(phase => phase.topicIds.flatMap(id => {
    const topic = topicsById.get(id);
    if (!topic || seen.has(id)) return [];
    seen.add(id);
    return [{ ...topic, subjectName: phase.name }];
  }));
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
  const [storedProgress, setProgress] = useState<ProgressMap>({});
  const pillRefs = useRef(new Map<string, HTMLButtonElement>());
  const tabRefs = useRef(new Map<number, HTMLButtonElement>());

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
    ? buildRoadmapForJob(selectedJob)
    : entry.exam;
  const schedule = planForJob(selectedJob ?? entry.job, now);
  const stages = graphNodesFor(roadmap, examId);
  const topics = stages.flatMap(stage => stage.topics);
  const graphId = useId();
  const motionPreference = useReducedMotion();
  const reduced = motionPreference ?? (typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true);
  const [selectedStepId, setSelectedStepId] = useState<string>();
  const transition = reduced ? { duration: 0 } : { duration: 0.22 };
  const [openTopicId, setOpenTopicId] = useState<string | null>();
  const [pendingFocus, setPendingFocus] = useState<string | null>(null);
  const topicKey = (id: string) => JSON.stringify([examId, id]);
  const firstTopic = stages[0]?.topics[0];
  const activeTopic = openTopicId === undefined && firstTopic ? topicKey(firstTopic.id) : openTopicId;

  useEffect(() => {
    if (pendingFocus === null) return;
    pillRefs.current.get(pendingFocus)?.focus();
    setPendingFocus(null);
  }, [pendingFocus]);
  const topicsById = new Map(topics.map(topic => [topic.id, topic]));
  const { phases } = schedule;
  const plan = { ...schedule, examName: roadmap.name, stageCount: stages.length };
  const progress = migrateProgress(roadmap, plan.examId, storedProgress);
  useEffect(() => {
    if (progress === storedProgress) return;
    saveProgress(progress);
    setProgress(progress);
  }, [progress, storedProgress]);
  const steps = stepperFor(plan, stages, { includeScheduledPractice: true });
  const selectedIndex = Math.max(0, steps.findIndex(step => step.id === selectedStepId));
  const selectedStep = steps[selectedIndex];
  const phaseCounts = readiness(plan, roadmap, progress);
  const done = phaseCounts.reduce((sum, phase) => sum + phase.done, 0);
  const total = phaseCounts.reduce((sum, phase) => sum + phase.total, 0);
  const pct = total ? Math.round(100 * done / total) : 0;
  const isChecked = (id: string) => progress[plan.examId]?.[id] === true;
  const checkedCount = (items: GraphNode['topics'][number]['items']) =>
    items.filter(item => isChecked(item.id)).length;
  const isTopicComplete = ({ items }: GraphNode['topics'][number]) =>
    items.length > 0 && items.every(item => isChecked(item.id));
  const practice = steps.find(step => step.kind === 'practice');
  const assignedPracticeTopics = practice ? topicsForPhases(practice.phases, topicsById) : [];
  // Short roadmaps can have empty practice phases. Revisit the study topics already scheduled.
  const practiceTopics = practice && !assignedPracticeTopics.length
    ? topicsForPhases(phases, topicsById)
    : assignedPracticeTopics;
  const selectedTopics = selectedStep?.kind === 'stage' ? selectedStep.topics : practiceTopics;
  const totalTopics = selectedTopics.length;
  const doneTopics = selectedTopics.filter(isTopicComplete).length;
  const stepPct = totalTopics ? Math.round(100 * doneTopics / totalTopics) : 0;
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
    const stage = stages.find(node => node.topics.some(topic => topic.items.some(item => item.id === id)));
    const topic = stage?.topics.find(node => node.items.some(item => item.id === id));
    if (!stage || !topic) return;
    setSelectedStepId(stage.id);
    setOpenTopicId(topicKey(topic.id));
    setPendingFocus(id);
  }

  function navigateSteps(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number;
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowRight': next = (index + 1) % steps.length; break;
      case 'ArrowUp':
      case 'ArrowLeft': next = (index + steps.length - 1) % steps.length; break;
      case 'Home': next = 0; break;
      case 'End': next = steps.length - 1; break;
      default: return;
    }
    event.preventDefault();
    setSelectedStepId(steps[next].id);
    tabRefs.current.get(next)?.focus();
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
          <h2>Exam preparation plan</h2>
        </div>
        <button type="button" className="roadmap-notices" onClick={() => onViewNotices(plan.examName)}>
          View live notices
        </button>
      </header>

      <div className="roadmap-chip-row" role="group" aria-label="Choose exam">
        {chips.map(({ examId: id, label }) => id && (
          <button type="button" className="roadmap-chip" key={id} aria-pressed={id === plan.examId}
            onClick={() => setSelection({ activeJob, initialExamId, examId: id })}>{label}</button>
        ))}
      </div>

      <div className="roadmap-stats">
        <div className="roadmap-countdown">
          <strong>{days < 0 ? 'plan ready' : `D-${days}`}</strong>
          <span>{weeksLeft} {weeksLeft === 1 ? 'week' : 'weeks'} left</span>
          <span>{sourceLabels[plan.targetSource]}</span>
          <span>{plan.stageCount} {plan.stageCount === 1 ? 'stage' : 'stages'}</span>
        </div>

        <div className="roadmap-readiness">
          <div className="roadmap-progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0}
            aria-valuemax={100} aria-label={`${plan.examName} readiness`}>
            <motion.div className="roadmap-progress__fill" initial={false}
              animate={{ width: `${pct}%` }} transition={transition} />
          </div>
          <p aria-live="polite">{pct}% ready · {done} of {total} items</p>
          {nextItem && <button type="button" className="roadmap-resume" onClick={() => focusItem(nextItem.id)}>
            Resume: {nextItem.label}
          </button>}
        </div>
      </div>

      {selectedStep && <>
        <div className="roadmap-stepper" role="tablist" aria-label="Study stages">
          {steps.map((step, index) => {
            const selected = index === selectedIndex;
            const stepTopics = step.kind === 'stage' ? step.topics : practiceTopics;
            const complete = stepTopics.length > 0 && stepTopics.every(isTopicComplete);
            return (
              <button key={step.id} type="button" role="tab" id={`${graphId}-tab-${index}`}
                aria-controls={`${graphId}-panel-${selectedIndex}`} aria-selected={selected} tabIndex={selected ? 0 : -1}
                className={`roadmap-step${complete ? ' roadmap-step--done' : ''}`}
                ref={node => {
                  if (node) tabRefs.current.set(index, node);
                  else tabRefs.current.delete(index);
                }}
                onClick={() => setSelectedStepId(step.id)} onKeyDown={event => navigateSteps(event, index)}>
                <span className="roadmap-step__node" aria-hidden="true">{complete ? '✓' : index + 1}</span>
                <span className="roadmap-step__label">{step.name}</span>
              </button>
            );
          })}
        </div>

        <section className="roadmap-panel" role="tabpanel" id={`${graphId}-panel-${selectedIndex}`}
          aria-labelledby={`${graphId}-tab-${selectedIndex}`} tabIndex={0}>
          <AnimatePresence>
            <motion.div key={`${examId}-${selectedStep.id}`}
              initial={reduced ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }} transition={transition}>
              <h3 className="roadmap-panel__head">
                {selectedStep.name}
                <span>{doneTopics}/{totalTopics} topics · {stepPct}%</span>
              </h3>
              {selectedStep.kind === 'practice' && (
                <ul className="roadmap-practice-dates" aria-label="Practice schedule">
                  {selectedStep.phases.map(({ id, name, startDate, endDate }) => (
                    <li key={id}>
                      <strong>{name}</strong>{' '}
                      <time dateTime={startDate}>{formatDate(startDate)}</time>
                      {' – '}
                      <time dateTime={endDate}>{formatDate(endDate)}</time>
                    </li>
                  ))}
                </ul>
              )}
              <div className="roadmap-cards">
                {selectedTopics.map(({ id, topic, subjectName, items }, index) => {
                  const key = topicKey(id);
                  const open = activeTopic === key;
                  const detailId = `${graphId}-card-${selectedIndex}-${index}`;
                  const checkedItems = checkedCount(items);
                  return (
                    <article className="roadmap-card" key={key}>
                      <button type="button" className="roadmap-card__head" aria-expanded={open}
                        aria-controls={open ? detailId : undefined}
                        onClick={() => setOpenTopicId(open ? null : key)}>
                        <span><small>{subjectName}</small>{topic.name}</span>
                        <span className="roadmap-card__count" data-complete={items.length > 0 && checkedItems === items.length}>
                          {checkedItems}/{items.length}
                        </span>
                        <span className="roadmap-card__chevron" aria-hidden="true" />
                      </button>
                      {open && <motion.div id={detailId} className="roadmap-card__panel"
                        initial={reduced ? false : { opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }} transition={transition}>
                        <h5>Syllabus</h5>
                        <div className="roadmap-pill__actions">
                          <button type="button" onClick={() => toggleTopic(items, true)}>Mark all</button>
                          <button type="button" onClick={() => toggleTopic(items, false)}>Clear</button>
                        </div>
                        <div className="roadmap-pills">
                          {items.map(item => {
                            const checked = isChecked(item.id);
                            return (
                              <motion.button type="button" role="checkbox" aria-checked={checked}
                                className="roadmap-pill" key={item.id} whileTap={reduced ? undefined : { scale: 0.97 }}
                                transition={transition} onClick={() => toggle(item.id, !checked)}
                                ref={node => {
                                  if (node) pillRefs.current.set(item.id, node);
                                  else pillRefs.current.delete(item.id);
                                }}>
                                <span className="roadmap-pill__box" aria-hidden="true">{checked ? '✓' : ''}</span>
                                {item.label}
                              </motion.button>
                            );
                          })}
                        </div>
                        <h5>PYQs</h5>
                        {topic.pyqYears?.map(link => resourceLink(link.url, link.label))}
                        {topic.pyqLinks.map(link => resourceLink(link.url, link.label))}
                        <h5>Videos</h5>
                        {topic.youtubePlaylists.map(link => resourceLink(link.url, `${link.label} · ${link.channel}`))}
                      </motion.div>}
                    </article>
                  );
                })}
              </div>
            </motion.div>
          </AnimatePresence>
        </section>
      </>}
    </section>
  );
}
