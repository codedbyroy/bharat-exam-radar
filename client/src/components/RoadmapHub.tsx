import { useState } from 'react';
import { buildRoadmapForJob, isSafeHttpUrl, roadmaps, type RoadmapTopic } from '../data/roadmaps';
import type { Job } from '../types';
import './roadmap.css';

export interface RoadmapHubProps { onViewNotices: (categoryOrQuery: string) => void; activeJob?: Job | null; initialExamId?: string }

export default function RoadmapHub({ onViewNotices, activeJob, initialExamId }: RoadmapHubProps) {
  const [selection, setSelection] = useState<{ job: Job | null | undefined; initialExamId?: string; index: number }>(() => ({ job: activeJob, initialExamId, index: activeJob ? -1 : Math.max(0, roadmaps.findIndex(item => item.name.toLowerCase() === initialExamId?.toLowerCase())) }));
  const changed = selection.job !== activeJob || selection.initialExamId !== initialExamId;
  const examIndex = changed ? (activeJob ? -1 : Math.max(0, roadmaps.findIndex(item => item.name.toLowerCase() === initialExamId?.toLowerCase()))) : selection.index;
  const setExamIndex = (index: number) => setSelection({ job: activeJob, initialExamId, index });
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const exam = examIndex === -1 && activeJob ? buildRoadmapForJob(activeJob) : roadmaps[examIndex];

  const renderTopic = (topic: RoadmapTopic, key: string) => (
    <details className="roadmap-topic" key={key}>
      <summary>{topic.name}</summary>
      <div className="roadmap-topic-content">
        <h5>Syllabus checklist</h5>
        {topic.syllabusItems.map((item, index) => {
          const itemKey = `${key}:${index}`;
          return <label className="roadmap-check" key={itemKey}><input type="checkbox" checked={!!checked[itemKey]} onChange={event => setChecked(previous => ({ ...previous, [itemKey]: event.target.checked }))} /> {item}</label>;
        })}
        <h5>Previous year questions</h5>
        {topic.pyqLinks.map(link => {
          const safe = isSafeHttpUrl(link.url);
          return safe ? <a key={link.url} href={safe.href} target="_blank" rel="noreferrer">{link.label} ↗</a> : null;
        })}
        <h5>YouTube lectures</h5>
        {topic.youtubePlaylists.map(link => {
          const safe = isSafeHttpUrl(link.url);
          return safe ? <a key={link.url} href={safe.href} target="_blank" rel="noreferrer">{link.label} · {link.channel} ↗</a> : null;
        })}
      </div>
    </details>
  );

  return <section className="roadmap-hub" aria-label="Exam roadmaps">
    <header className="roadmap-header"><div><p className="roadmap-eyebrow">YOUR STUDY PATH</p><h2>Exam roadmaps</h2><p>Choose an exam, explore each stage, and track your preparation.</p></div><button type="button" className="roadmap-notices" onClick={() => onViewNotices(exam.noticeQuery)}>View live notices</button></header>
    <div className="roadmap-exams" aria-label="Choose exam">{activeJob && <button type="button" aria-pressed={examIndex === -1} onClick={() => setExamIndex(-1)}>{activeJob.title}</button>}{roadmaps.map((item, index) => <button type="button" key={item.name} aria-pressed={index === examIndex} onClick={() => setExamIndex(index)}>{item.name}</button>)}</div>
    <div className="roadmap-stages">{exam.stages.map((stage, stageIndex) => <section className="roadmap-stage" key={stage.name}>
      <div className="roadmap-stage-heading"><span>{String(stageIndex + 1).padStart(2, '0')}</span><h3>{stage.name}</h3></div>
      <div className="roadmap-subjects">{stage.subjects.map((subject, subjectIndex) => <div className="roadmap-subject" key={subject.name}><h4>{subject.name}</h4>{subject.topics.map((topic, topicIndex) => renderTopic(topic, `${exam.name}:${examIndex}:${stageIndex}:${subjectIndex}:${topicIndex}`))}</div>)}</div>
    </section>)}</div>
  </section>;
}
