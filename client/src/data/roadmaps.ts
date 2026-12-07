import type { Job } from '../types';

export interface RoadmapTopic {
  id?: string;
  weightage?: number;
  difficulty?: 'foundation' | 'moderate' | 'advanced';
  pyqYears?: { year: number; label: string; url: string }[];
  name: string;
  syllabusItems: string[];
  pyqLinks: { label: string; url: string }[];
  youtubePlaylists: { label: string; channel: string; url: string }[];
}
export interface RoadmapSubject { name: string; topics: RoadmapTopic[] }
export interface RoadmapStage { name: string; subjects: RoadmapSubject[]; weeks?: number; focus?: string }
export interface ExamRoadmap { name: string; noticeQuery: string; stages: RoadmapStage[]; id?: string; category?: string; aliases?: string[]; targetHint?: 'exam' | 'deadline' }

export interface SafeUrl {
  href: string;
  host: string;
  hostname: string;
}

const v4 = /^(?:0|10)\.\d{1,3}\.\d{1,3}\.\d{1,3}$|^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$|^169\.254\.\d{1,3}\.\d{1,3}$|^172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$|^192\.168\.\d{1,3}\.\d{1,3}$/;
const v6a = /^\[::1?\]$/;
const v6b = /^\[[fd][0-9a-f]{0,3}:/i;
const v6c = /^\[fe[89ab][0-9a-f]?:/i;
const v6d = /^\[::ffff:(?:7f00|a00|c0a8|a9fe):/i;
const v6e = /^\[::ffff:0:/i;

export function isSafeHttpUrl(raw: string | null | undefined): SafeUrl | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
  if (parsed.username !== '' || parsed.password !== '') return undefined;

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (hostname === 'localhost' || hostname.endsWith('.localhost')) return undefined;
  if (v4.test(hostname) || v6a.test(hostname) || v6b.test(hostname) || v6c.test(hostname) || v6d.test(hostname) || v6e.test(hostname)) return undefined;

  // URL serializes mapped IPv4 addresses as two hexadecimal groups.
  const mapped = /^\[::ffff:([0-9a-f]+):([0-9a-f]+)\]$/.exec(hostname);
  if (mapped) {
    const high = parseInt(mapped[1], 16);
    const low = parseInt(mapped[2], 16);
    if (v4.test([high >> 8, high & 255, low >> 8, low & 255].join('.'))) return undefined;
  }

  return { href: parsed.href, host: parsed.host, hostname };
}

export function safeResourceUrl(value: string): string | undefined {
  return isSafeHttpUrl(value)?.href;
}

export const resources = [
  { prefix: 'SSC CGL', papers: 'https://testbook.com/ssc-cgl/previous-year-papers', channel: 'SSC Adda247', youtube: 'https://www.youtube.com/@SSCAdda247' },
  { prefix: 'UPSC', papers: 'https://upsc.gov.in/examinations/previous-question-papers', channel: 'Sansad TV', youtube: 'https://www.youtube.com/@SansadTV' },
  { prefix: 'IBPS PO', papers: 'https://testbook.com/ibps-po/previous-year-papers', channel: 'BankersAdda', youtube: 'https://www.youtube.com/@BankersAdda' },
  { prefix: 'BPSC', papers: 'https://testbook.com/bpsc-exam/previous-year-papers', channel: 'Drishti PCS', youtube: 'https://www.youtube.com/@DrishtiPCS' },
  { prefix: 'RRB NTPC', papers: 'https://testbook.com/rrb-ntpc/previous-year-papers', channel: 'Railway Adda247', youtube: 'https://www.youtube.com/@RailwayAdda247' },
];

// Search links remain useful across exam cycles and let learners choose a suitable source.
const topic = (
  exam: string, name: string, syllabusItems: string[],
  weightage = 100, difficulty: NonNullable<RoadmapTopic['difficulty']> = 'foundation',
): RoadmapTopic => {
  const resource = resources.find(item => exam.startsWith(item.prefix));
  const papers = resource && safeResourceUrl(resource.papers);
  const youtube = resource && safeResourceUrl(resource.youtube);
  if (resource && papers && youtube) {
    return {
      name, syllabusItems, weightage, difficulty,
      pyqLinks: [{ label: `${resource.prefix} previous papers`, url: papers }],
      youtubePlaylists: [{ label: 'YouTube channel', channel: resource.channel, url: youtube }],
    };
  }
  return {
    name, syllabusItems, weightage, difficulty,
    pyqLinks: [{ label: `Find ${exam} ${name} previous papers`, url: `https://www.google.com/search?q=${encodeURIComponent(`${exam} ${name} previous year questions`)}` }],
    youtubePlaylists: [{ label: `${name} lectures`, channel: 'YouTube search', url: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${exam} ${name} playlist`)}` }],
  };
};
const subject = (name: string, topics: RoadmapTopic[]): RoadmapSubject => ({ name, topics });
const stage = (name: string, subjects: RoadmapSubject[]): RoadmapStage => ({ name, subjects });

export const roadmaps: ExamRoadmap[] = [
  { name: 'SSC CGL', noticeQuery: 'SSC CGL', stages: [
    stage('Tier I', [
      subject('Quantitative Aptitude', [topic('SSC CGL', 'Arithmetic', ['Percentages, ratio and proportion', 'Profit and loss, interest', 'Time, work, speed and distance'], 15, 'foundation'), topic('SSC CGL', 'Advanced mathematics', ['Algebra and geometry', 'Trigonometry and mensuration', 'Charts and data interpretation'], 10, 'moderate')]),
      subject('Reasoning', [topic('SSC CGL', 'General intelligence', ['Analogies and classification', 'Series, coding and decoding', 'Spatial and non-verbal reasoning'], 25, 'moderate')]),
      subject('General Awareness', [topic('SSC CGL', 'General knowledge', ['History, geography and polity', 'Economy and general science', 'Current events'], 25, 'moderate')]),
      subject('English', [topic('SSC CGL', 'English comprehension', ['Grammar and vocabulary', 'Reading comprehension', 'Sentence correction'], 25, 'foundation')]),
    ]),
    stage('Tier II', [subject('Core papers', [topic('SSC CGL Tier 2', 'Mathematical abilities and reasoning', ['Mathematical abilities', 'Reasoning and general intelligence'], 45, 'advanced'), topic('SSC CGL Tier 2', 'English and general awareness', ['English language and comprehension', 'General awareness'], 45, 'moderate'), topic('SSC CGL Tier 2', 'Computer and data entry', ['Computer knowledge', 'Data entry speed test'], 10, 'foundation')]), subject('Statistics', [topic('SSC CGL', 'Statistics paper', ['Data collection and presentation', 'Probability and statistical inference', 'Applicable posts only'], 100, 'advanced')])]),
  ] },
  { name: 'UPSC CSE', noticeQuery: 'UPSC Civil Services', stages: [
    stage('Preliminary examination', [subject('General Studies', [topic('UPSC prelims', 'General Studies I', ['Current events', 'History, geography and polity', 'Economy, environment and science'], 100, 'moderate')]), subject('CSAT', [topic('UPSC CSAT', 'Aptitude', ['Comprehension and reasoning', 'Basic numeracy and data interpretation', 'Decision making'], 100, 'foundation')])]),
    stage('Main examination', [subject('Written papers', [topic('UPSC mains', 'Essay and languages', ['Essay writing', 'Qualifying Indian language', 'Qualifying English'], 20, 'moderate'), topic('UPSC mains', 'General Studies I–IV', ['Heritage, society and geography', 'Governance, constitution and international relations', 'Economy, technology, environment and security', 'Ethics and integrity'], 55, 'advanced'), topic('UPSC mains', 'Optional subject', ['Choose an optional subject', 'Prepare both optional papers'], 25, 'advanced')])]),
    stage('Personality test', [subject('Interview', [topic('UPSC', 'Personality test', ['Application and background', 'Current affairs and informed judgement', 'Communication and mock interviews'], 100, 'advanced')])]),
  ] },
  { name: 'IBPS PO', noticeQuery: 'IBPS PO', stages: [
    stage('Preliminary examination', [subject('Aptitude', [topic('IBPS PO prelims', 'Quantitative aptitude', ['Arithmetic', 'Number series and simplification', 'Data interpretation'], 35, 'foundation'), topic('IBPS PO prelims', 'Reasoning ability', ['Puzzles and seating arrangements', 'Syllogisms and inequalities', 'Coding and logical reasoning'], 35, 'moderate'), topic('IBPS PO prelims', 'English language', ['Reading comprehension', 'Grammar and vocabulary', 'Cloze tests'], 30, 'foundation')])]),
    stage('Main examination', [subject('Main papers', [topic('IBPS PO mains', 'Reasoning and computer aptitude', ['Advanced puzzles and reasoning', 'Computer aptitude'], 30, 'advanced'), topic('IBPS PO mains', 'Data analysis and interpretation', ['Data interpretation and sufficiency', 'Arithmetic and probability'], 25, 'advanced'), topic('IBPS PO mains', 'General and banking awareness', ['Current affairs', 'Banking and financial awareness'], 25, 'moderate'), topic('IBPS PO mains', 'English', ['Reading comprehension and language', 'Descriptive writing'], 20, 'moderate')])]),
    stage('Interview', [subject('Interview preparation', [topic('IBPS PO', 'Interview', ['Banking awareness', 'Personal background', 'Current affairs and communication'], 100, 'advanced')])]),
  ] },
  { name: 'BPSC', noticeQuery: 'BPSC', stages: [
    stage('Preliminary examination', [subject('General Studies', [topic('BPSC prelims', 'General Studies', ['General science and current events', 'History and geography of India and Bihar', 'Polity, economy and reasoning'], 100, 'moderate')])]),
    stage('Main examination', [subject('Written papers', [topic('BPSC mains', 'General Hindi', ['Grammar and comprehension', 'Precis and essay'], 15, 'foundation'), topic('BPSC mains', 'General Studies I and II', ['History, culture and current affairs', 'Polity, economy, geography and science'], 65, 'advanced'), topic('BPSC mains', 'Essay and optional', ['Essay writing', 'Optional subject preparation'], 20, 'advanced')])]),
    stage('Interview', [subject('Personality test', [topic('BPSC', 'Interview', ['Bihar and national current affairs', 'Personal background', 'Communication and judgement'], 100, 'advanced')])]),
  ] },
  { name: 'RRB NTPC', noticeQuery: 'RRB NTPC', stages: [
    stage('CBT 1 and CBT 2', [
      subject('Mathematics', [topic('RRB NTPC', 'Arithmetic and mathematics', ['Number systems, fractions and decimals', 'Percentages, ratio and interest', 'Time and work, speed and distance', 'Algebra, geometry and mensuration'], 30, 'moderate')]),
      subject('Reasoning', [topic('RRB NTPC', 'General intelligence', ['Analogies and number series', 'Coding, decoding and syllogisms', 'Puzzles, directions and data sufficiency'], 30, 'moderate')]),
      subject('General awareness', [topic('RRB NTPC', 'General knowledge', ['Current affairs and Indian history', 'Geography, polity and economy', 'General science and computer basics'], 40, 'foundation')]),
    ]),
    stage('Post-specific tests', [subject('Skills', [topic('RRB NTPC', 'Typing or aptitude', ['Practise typing for clerical posts that require it', 'Practise aptitude batteries for Station Master'], 100, 'moderate')])]),
  ] },
];


export const categorySyllabus: Record<string, string[]> = {
  UPSC: ['Indian polity, history and geography', 'Economy, environment and current affairs', 'Essay and answer writing'],
  SSC: ['Quantitative aptitude and reasoning', 'English comprehension', 'General awareness and computer knowledge'],
  Banking: ['Quantitative aptitude and data interpretation', 'Reasoning and English', 'Banking and financial awareness'],
  Railways: ['Mathematics and reasoning', 'General science', 'General awareness and current affairs'],
  Defence: ['Mathematics and general knowledge', 'English and reasoning', 'Physical fitness and service awareness'],
  'State PSC': ['State history, geography and polity', 'Indian economy and current affairs', 'Essay and answer writing'],
  Police: ['General knowledge and reasoning', 'Numerical ability and language', 'Physical fitness and relevant laws'],
  Teaching: ['Child development and pedagogy', 'Language and subject knowledge', 'Teaching methods and assessment'],
  PSU: ['Discipline-specific technical knowledge', 'Quantitative aptitude and reasoning', 'English and general awareness'],
  Judiciary: ['Constitutional, civil and criminal law', 'Evidence and procedural law', 'Legal writing and current legal developments'],
  Medical: ['Clinical and medical subject knowledge', 'Public health and current guidelines', 'Professional ethics and case practice'],
  'State Govt': ['State general knowledge and current affairs', 'Reasoning and numerical ability', 'Language and post-specific knowledge'],
};

export function buildRoadmapForJob(job: Job): ExamRoadmap {
  const identity = `${job.title} ${job.organization}`;
  const curated = /\bssc\b|staff selection commission/i.test(identity) ? roadmaps[0]
    : /\bupsc\b|union public service commission/i.test(identity) ? roadmaps[1]
    : /\bibps\b|institute of banking personnel selection/i.test(identity) ? roadmaps[2]
    : /\bbpsc\b|bihar public service commission/i.test(identity) ? roadmaps[3]
    : /\bntpc\b/i.test(identity) && /\brrb\b|railway/i.test(identity) ? roadmaps[4] : undefined;
  return curated ?? buildCustomRoadmap(job);
}

function buildCustomRoadmap(job: Job): ExamRoadmap {
  const query = `${job.title} ${job.organization} ${job.category}`;
  const syllabus = categorySyllabus[job.category] ?? ['General awareness and current affairs', 'Reasoning and numerical ability', 'Post-specific knowledge'];
  const stages = job.selectionProcess?.filter(Boolean).length
    ? job.selectionProcess.filter(Boolean)
    : ['Prelims / Written examination', 'Mains / Skill / PET (if applicable)', 'Interview / Document verification (if applicable)'];
  return {
    name: job.title,
    noticeQuery: job.title,
    stages: stages.map(name => stage(name, [subject(job.category, [topic(`${query} ${name}`, name, [
      ...syllabus,
      `Review the official ${job.organization} notification for the ${name} syllabus and requirements`,
    ])])])),
  };
}

const slug = (value: string) => value.normalize('NFKC').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

type FlagshipTopic = RoadmapTopic & Required<Pick<RoadmapTopic, 'weightage' | 'difficulty' | 'pyqYears'>>;
type FlagshipStage = [
  stageName: string, subjectName: string, topicName: string, weightage: number,
  difficulty: FlagshipTopic['difficulty'], syllabusItems: string[],
];

function flagship(name: string, category: string, aliases: string[], entries: FlagshipStage[]): ExamRoadmap {
  return {
    id: slug(name), name, category, aliases, noticeQuery: name,
    stages: entries.map(([stageName, subjectName, topicName, weightage, difficulty, syllabusItems]) => {
      const links = topic(name, topicName, syllabusItems);
      const label = `${name} 2024 previous papers`;
      const entry: FlagshipTopic = {
        ...links, weightage, difficulty,
        pyqYears: [{ year: 2024, label, url: `https://www.google.com/search?q=${encodeURIComponent(label)}` }],
      };
      return stage(stageName, [subject(subjectName, [entry])]);
    }),
  };
}

const flagshipRoadmaps = [
  flagship("SSC CHSL", "SSC", ["Combined Higher Secondary Level","SSC 10+2"], [
    ["Tier I", "Quantitative Aptitude", "Arithmetic", 45, "foundation", ["Percentages","Ratio and proportion","Simple and compound interest","Time and work"]],
    ["Tier II", "Computer and Skills", "Computer literacy and typing", 35, "moderate", ["File management","Spreadsheet formulas","Email attachments","Timed typing practice"]],
  ]),
  flagship("SSC MTS", "SSC", ["Multi Tasking Staff","SSC Havaldar"], [
    ["Session I", "Numerical Ability", "Basic numeracy", 40, "foundation", ["Fractions and decimals","LCM and HCF","Averages","Area and perimeter"]],
    ["Session II", "English", "Reading and grammar", 35, "moderate", ["Subject–verb agreement","Synonyms and antonyms","Sentence correction","Short passage comprehension"]],
  ]),
  flagship("SBI PO", "Banking", ["SBI Probationary Officer","State Bank of India Probationary Officer"], [
    ["Preliminary examination", "Reasoning", "Puzzles and logic", 45, "moderate", ["Linear seating","Circular seating","Floor arrangements","Syllogisms"]],
    ["Main examination", "Data Analysis", "Data interpretation", 50, "advanced", ["Caselet tables","Missing data tables","Mixed graphs","Data sufficiency"]],
  ]),
  flagship("IBPS Clerk", "Banking", ["IBPS CSA","IBPS Customer Service Associate"], [
    ["Preliminary examination", "English", "Language skills", 30, "foundation", ["Reading comprehension","Cloze passages","Error spotting","Sentence rearrangement"]],
    ["Main examination", "Financial Awareness", "Banking fundamentals", 40, "moderate", ["RBI functions","Deposit accounts","Digital payments","Priority sector lending"]],
  ]),
  flagship("RRB Group D", "Railways", ["Railway Group D","RRB Level 1"], [
    ["Computer Based Test", "General Science", "Class 10 science", 45, "moderate", ["Motion and force","Electric circuits","Acids and bases","Human nutrition"]],
    ["Physical Efficiency Test", "Physical Preparation", "Endurance and load carry", 30, "foundation", ["Timed running","Pacing practice","Load-carry technique","Recovery intervals"]],
  ]),
  flagship("UP Police Constable", "Police", ["UPPRPB Constable","Uttar Pradesh Police Constable"], [
    ["Written examination", "General Hindi", "Hindi language", 35, "moderate", ["संधि","समास","पर्यायवाची शब्द","मुहावरे"]],
    ["Physical Efficiency Test", "Physical Preparation", "Running endurance", 30, "foundation", ["Warm-up drills","Timed runs","Pace tracking","Recovery intervals"]],
  ]),
  flagship("CTET", "Teaching", ["Central Teacher Eligibility Test","CBSE Teacher Eligibility Test"], [
    ["Paper I", "Child Development and Pedagogy", "Primary learning", 45, "foundation", ["Piaget’s developmental stages","Inclusive classrooms","Formative assessment","Learning through play"]],
    ["Paper II", "Mathematics and Science", "Upper primary pedagogy", 40, "moderate", ["Fractions and proportional reasoning","Algebraic misconceptions","Inquiry-based science teaching","Assessment of practical work"]],
  ]),
  flagship("MPPSC", "State PSC", ["Madhya Pradesh Public Service Commission","MP State Service Exam"], [
    ["Preliminary examination", "General Studies", "Madhya Pradesh studies", 45, "moderate", ["Narmada river basin","Gond and Bhil communities","State administrative divisions","National parks of Madhya Pradesh"]],
    ["Main examination", "General Studies", "Governance and administration", 40, "advanced", ["Panchayati Raj institutions","State budget process","Right to Information","Social audit and accountability"]],
  ]),
];

export const examCatalog: ExamRoadmap[] = [...roadmaps, ...flagshipRoadmaps];

if (import.meta.env.DEV === true) {
  for (const roadmap of examCatalog) {
    for (const { topic } of roadmapTopics(roadmap)) {
      const { weightage, difficulty } = topic;
      if (typeof weightage !== 'number' || !Number.isFinite(weightage) || weightage < 1 || weightage > 100 ||
          !['foundation', 'moderate', 'advanced'].some(level => level === difficulty)) {
        throw new Error(`Invalid topic metadata for ${roadmap.name}: ${topic.name}`);
      }
    }
  }
}

const catalogId = (roadmap: ExamRoadmap) => roadmap.id ?? slug(roadmap.name);

export function roadmapForExamId(examId: string): ExamRoadmap | undefined {
  return examCatalog.find(roadmap => catalogId(roadmap) === examId);
}

export function examIdFor(job: Job): string {
  // Server-side organization extraction can vary across notices for the same exam.
  const title = slug(job.title);
  let match: { id: string; length: number } | undefined;
  for (const roadmap of examCatalog) {
    for (const alias of [roadmap.name, ...(roadmap.aliases ?? [])]) {
      const key = slug(alias);
      if (key && key.length > (match?.length ?? 0) && `-${title}-`.includes(`-${key}-`)) {
        match = { id: catalogId(roadmap), length: key.length };
      }
    }
  }
  const cleanedTitle = title.replace(/(?:^|-)(?:19|20)\d{2}(?=-|$)/g, '')
    .replace(/(?:^|-)(?:recruitment|notification|notice)(?=-|$)/g, '').replace(/^-|-$/g, '');
  return match?.id ?? `custom:${slug(job.category) || 'general'}:${cleanedTitle || 'general'}`;
}

export interface StudyPlanPhase {
  id: string;
  name: string;
  weeks: number;
  startDate: string;
  endDate: string;
  topicIds: string[];
  stageNames: string[];
}

export interface StudyPlan {
  examId: string;
  mode: 'past' | 'sprint' | 'standard' | 'long';
  targetSource: 'exam' | 'deadline' | 'default' | 'nextCycle';
  daysLeftRaw: number | null;
  totalWeeks: number;
  targetDate: string;
  phases: StudyPlanPhase[];
}

const phaseTemplates = {
  past: [['Revision', 50], ['Mocks', 50]],
  sprint: [['PYQ', 40], ['Mocks', 40], ['Revision', 20]],
  standard: [['Foundation', 35], ['Mastery', 30], ['PYQ', 20], ['Mocks', 15]],
  long: [['Foundation', 40], ['Mastery', 30], ['PYQ', 20], ['Mocks', 10]],
} as const;

const istDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
});
const dayMs = 86_400_000;
const dayKey = (time: number) => {
  const parts = istDate.formatToParts(time);
  return ['year', 'month', 'day'].map(part => parts.find(entry => entry.type === part)?.value).join('-');
};
const dayTime = (key: string) => Date.parse(`${key}T00:00:00Z`);

function targetDay(value?: string): number | undefined {
  if (!value) return undefined;
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value) && dayKey(time) !== value) return undefined;
  return dayTime(dayKey(time));
}

export function itemIdFor(...path: string[]): string {
  return JSON.stringify(path);
}

export interface GraphNode {
  id: string;
  name: string;
  topics: {
    id: string;
    subjectName: string;
    topic: RoadmapTopic;
    items: { id: string; label: string }[];
  }[];
}

export type StepperStep =
  | (GraphNode & { kind: 'stage' })
  | { id: 'practice'; name: 'Practice'; kind: 'practice'; phases: StudyPlanPhase[] };

export function stepperFor(plan: StudyPlan, nodes: GraphNode[]): StepperStep[] {
  const steps: StepperStep[] = nodes.map(node => ({ ...node, kind: 'stage' }));
  const phases = plan.phases.filter(phase =>
    phase.stageNames.length === 0 && ['pyq', 'mocks', 'revision'].includes(phase.id));
  if (phases.length) steps.push({ id: 'practice', name: 'Practice', kind: 'practice', phases });
  return steps;
}

export function graphNodesFor(roadmap: ExamRoadmap, examId: string): GraphNode[] {
  return roadmap.stages.map((stage, index) => ({
    id: itemIdFor(examId, stage.name, String(index)),
    name: stage.name,
    topics: stage.subjects.flatMap(subject => subject.topics.map(topic => {
      const path = [stage.name, subject.name, topic.id ?? topic.name];
      return {
        id: itemIdFor(...path),
        subjectName: subject.name,
        topic,
        items: topic.syllabusItems.map(label => ({ id: itemIdFor(...path, label), label })),
      };
    })),
  }));
}

function roadmapTopics(roadmap: ExamRoadmap) {
  return roadmap.stages.flatMap(({ name: stageName, subjects }) =>
    subjects.flatMap(({ name: subjectName, topics }) =>
      topics.map(topic => ({
        topic, path: [stageName, subjectName, topic.id ?? topic.name],
      })),
    ),
  );
}

export function planForJob(job: Job, now = Date.now()): StudyPlan {
  const today = dayTime(dayKey(now));
  const examTarget = targetDay(job.examDate);
  const rawTarget = examTarget ?? targetDay(job.lastDate);
  const daysLeftRaw = rawTarget === undefined ? null : (rawTarget - today) / dayMs;
  const days = daysLeftRaw ?? 56;
  const mode = days < 0 ? 'past' : days <= 28 ? 'sprint' : days <= 84 ? 'standard' : 'long';
  const targetSource = mode === 'past' ? 'nextCycle'
    : examTarget !== undefined ? 'exam' : rawTarget !== undefined ? 'deadline' : 'default';
  const template = phaseTemplates[mode];
  // Each phase needs at least one full week, even when the notice gives less lead time.
  const totalWeeks = Math.max(template.length, Math.ceil((mode === 'past' ? 28 : days) / 7));
  const weeks = template.map(([, pct]) => Math.max(1, Math.floor(totalWeeks * pct / 100)));
  let assigned = weeks.reduce((sum, count) => sum + count, 0);
  while (assigned > totalWeeks) {
    const longest = weeks.indexOf(Math.max(...weeks));
    weeks[longest]--;
    assigned--;
  }
  weeks[weeks.length - 1] += totalWeeks - assigned;

  let cursor = today;
  const phases = template.map(([name], index): StudyPlanPhase => {
    const startDate = dayKey(cursor);
    cursor += weeks[index] * 7 * dayMs;
    return { id: slug(name), name, weeks: weeks[index], startDate, endDate: dayKey(cursor), topicIds: [], stageNames: [] };
  });
  const examId = examIdFor(job);
  const roadmap = roadmapForExamId(examId) ?? buildCustomRoadmap(job);
  const topics = roadmapTopics(roadmap).sort((a, b) =>
    (b.topic.weightage ?? 0) - (a.topic.weightage ?? 0) || a.topic.name.localeCompare(b.topic.name),
  );
  topics.forEach(({ path }, i) => phases[i % phases.length].topicIds.push(itemIdFor(...path)));
  const selection = job.selectionProcess?.filter(name => name.trim());
  const stageNames = selection?.length ? selection : roadmap.stages.map(stage => stage.name);
  stageNames.forEach((name, i) => phases[i % phases.length].stageNames.push(name));

  return { examId, mode, targetSource, daysLeftRaw, totalWeeks, targetDate: phases[phases.length - 1].endDate, phases };
}

export const STUDY_PROGRESS_KEY = 'bharat-exam-radar:study-progress:v1';
export type ProgressMap = Record<string, Record<string, boolean>>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function loadProgress(): ProgressMap {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STUDY_PROGRESS_KEY) ?? '{}');
    if (!isRecord(stored)) return {};
    return Object.fromEntries(Object.entries(stored).flatMap(([examId, items]) =>
      isRecord(items)
        ? [[examId, Object.fromEntries(Object.entries(items).filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean'))]]
        : [],
    ));
  } catch {
    return {};
  }
}

export function applyProgressToggle(progress: ProgressMap, examId: string, itemId: string, done: boolean): ProgressMap {
  return { ...progress, [examId]: { ...progress[examId], [itemId]: done } };
}

export function saveProgress(progress: ProgressMap): void {
  try {
    localStorage.setItem(STUDY_PROGRESS_KEY, JSON.stringify(progress));
  } catch {
    // Progress can still be used in memory when storage is unavailable.
  }
}

export function readiness(plan: StudyPlan, roadmap: ExamRoadmap, progress: ProgressMap) {
  const itemsByTopic = new Map(roadmapTopics(roadmap).map(({ topic, path }) =>
    [itemIdFor(...path), topic.syllabusItems.map(item => itemIdFor(...path, item))],
  ));
  const completed = progress[plan.examId];
  return plan.phases.map(phase => {
    const items = phase.topicIds.flatMap(id => itemsByTopic.get(id) ?? []);
    const done = items.filter(id => completed?.[id] === true).length;
    return { phaseId: phase.id, done, total: items.length };
  });
}
