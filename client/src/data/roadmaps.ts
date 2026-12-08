import type { Job } from '../types';
import { isSafeHttpUrl, safeResourceUrl, type SafeUrl } from './safeUrl';

export { isSafeHttpUrl, safeResourceUrl, type SafeUrl };

export const STUDY_PROGRESS_KEY = 'bharat-exam-radar:study-progress:v1';
export type ProgressMap = Record<string, Record<string, boolean>>;

export interface RoadmapTopic {
  name: string;
  syllabusItems: string[];
  pyqLinks: { label: string; url: string }[];
  youtubePlaylists: { label: string; channel: string; url: string }[];
}
export interface RoadmapSubject { name: string; topics: RoadmapTopic[] }
export interface RoadmapStage { name: string; subjects: RoadmapSubject[] }
export interface ExamRoadmap {
  id?: string;
  name: string;
  noticeQuery: string;
  noticeAliases?: string[];
  category?: string;
  isFallback?: boolean;
  stages: RoadmapStage[];
}

const resources = [
  {
    prefix: 'SSC CGL',
    paperLabel: 'Third-party paper archive (Testbook — SSC CGL)',
    papers: 'https://testbook.com/ssc-cgl/previous-year-papers',
    channel: 'SSC Adda247',
    videoLabel: 'Browse YouTube channel (not a specific playlist)',
    youtube: 'https://www.youtube.com/@SSCAdda247',
  },
  {
    prefix: 'UPSC',
    paperLabel: 'Official UPSC previous question papers (upsc.gov.in)',
    papers: 'https://upsc.gov.in/examinations/previous-question-papers',
    channel: 'Sansad TV',
    videoLabel: 'Browse YouTube channel (not a specific playlist)',
    youtube: 'https://www.youtube.com/@SansadTV',
  },
  {
    prefix: 'IBPS PO',
    paperLabel: 'Third-party paper archive (Testbook — IBPS PO)',
    papers: 'https://testbook.com/ibps-po/previous-year-papers',
    channel: 'BankersAdda',
    videoLabel: 'Browse YouTube channel (not a specific playlist)',
    youtube: 'https://www.youtube.com/@BankersAdda',
  },
  {
    prefix: 'BPSC',
    paperLabel: 'Third-party paper archive (Testbook — BPSC)',
    papers: 'https://testbook.com/bpsc-exam/previous-year-papers',
    channel: 'Drishti PCS',
    videoLabel: 'Browse YouTube channel (not a specific playlist)',
    youtube: 'https://www.youtube.com/@DrishtiPCS',
  },
  {
    prefix: 'RRB NTPC',
    paperLabel: 'Third-party paper archive (Testbook — RRB NTPC)',
    papers: 'https://testbook.com/rrb-ntpc/previous-year-papers',
    channel: 'Railway Adda247',
    videoLabel: 'Browse YouTube channel (not a specific playlist)',
    youtube: 'https://www.youtube.com/@RailwayAdda247',
  },
];

// Search links are explicitly labelled as searches; channel links are labelled as channel homepages.
const topic = (exam: string, name: string, syllabusItems: string[]): RoadmapTopic => {
  const resource = resources.find(item => exam.startsWith(item.prefix));
  const papers = resource && safeResourceUrl(resource.papers);
  const youtube = resource && safeResourceUrl(resource.youtube);
  if (resource && papers && youtube) {
    return {
      name,
      syllabusItems,
      pyqLinks: [{ label: resource.paperLabel, url: papers }],
      youtubePlaylists: [{ label: resource.videoLabel, channel: resource.channel, url: youtube }],
    };
  }
  return {
    name,
    syllabusItems,
    pyqLinks: [{
      label: `Search Google for ${exam} ${name} papers`,
      url: `https://www.google.com/search?q=${encodeURIComponent(`${exam} ${name} previous year questions`)}`,
    }],
    youtubePlaylists: [{
      label: `Search YouTube for ${name} lectures`,
      channel: 'YouTube search',
      url: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${exam} ${name} playlist`)}`,
    }],
  };
};
const subject = (name: string, topics: RoadmapTopic[]): RoadmapSubject => ({ name, topics });
const stage = (name: string, subjects: RoadmapSubject[]): RoadmapStage => ({ name, subjects });

export const slug = (value: string) => value.normalize('NFKC').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

export const roadmaps: ExamRoadmap[] = [
  {
    id: 'ssc-cgl',
    name: 'SSC CGL',
    noticeQuery: 'SSC CGL',
    noticeAliases: ['SSC CGL', 'Combined Graduate Level'],
    category: 'SSC',
    stages: [
      stage('Tier I', [
        subject('Quantitative Aptitude', [topic('SSC CGL', 'Arithmetic', ['Percentages, ratio and proportion', 'Profit and loss, interest', 'Time, work, speed and distance']), topic('SSC CGL', 'Advanced mathematics', ['Algebra and geometry', 'Trigonometry and mensuration', 'Charts and data interpretation'])]),
        subject('Reasoning', [topic('SSC CGL', 'General intelligence', ['Analogies and classification', 'Series, coding and decoding', 'Spatial and non-verbal reasoning'])]),
        subject('General Awareness', [topic('SSC CGL', 'General knowledge', ['History, geography and polity', 'Economy and general science', 'Current events'])]),
        subject('English', [topic('SSC CGL', 'English comprehension', ['Grammar and vocabulary', 'Reading comprehension', 'Sentence correction'])]),
      ]),
      stage('Tier II', [subject('Core papers', [topic('SSC CGL Tier 2', 'Mathematical abilities and reasoning', ['Mathematical abilities', 'Reasoning and general intelligence']), topic('SSC CGL Tier 2', 'English and general awareness', ['English language and comprehension', 'General awareness']), topic('SSC CGL Tier 2', 'Computer and data entry', ['Computer knowledge', 'Data entry speed test'])]), subject('Statistics', [topic('SSC CGL', 'Statistics paper', ['Data collection and presentation', 'Probability and statistical inference', 'Applicable posts only'])])]),
    ],
  },
  {
    id: 'upsc-cse',
    name: 'UPSC CSE',
    noticeQuery: 'UPSC Civil Services',
    noticeAliases: ['UPSC Civil Services', 'UPSC CSE'],
    category: 'UPSC',
    stages: [
      stage('Preliminary examination', [subject('General Studies', [topic('UPSC prelims', 'General Studies I', ['Current events', 'History, geography and polity', 'Economy, environment and science'])]), subject('CSAT', [topic('UPSC CSAT', 'Aptitude', ['Comprehension and reasoning', 'Basic numeracy and data interpretation', 'Decision making'])])]),
      stage('Main examination', [subject('Written papers', [topic('UPSC mains', 'Essay and languages', ['Essay writing', 'Qualifying Indian language', 'Qualifying English']), topic('UPSC mains', 'General Studies I–IV', ['Heritage, society and geography', 'Governance, constitution and international relations', 'Economy, technology, environment and security', 'Ethics and integrity']), topic('UPSC mains', 'Optional subject', ['Choose an optional subject', 'Prepare both optional papers'])])]),
      stage('Personality test', [subject('Interview', [topic('UPSC', 'Personality test', ['Application and background', 'Current affairs and informed judgement', 'Communication and mock interviews'])])]),
    ],
  },
  {
    id: 'ibps-po',
    name: 'IBPS PO',
    noticeQuery: 'IBPS PO',
    noticeAliases: ['IBPS PO', 'IBPS Probationary Officer'],
    category: 'Banking',
    stages: [
      stage('Preliminary examination', [subject('Aptitude', [topic('IBPS PO prelims', 'Quantitative aptitude', ['Arithmetic', 'Number series and simplification', 'Data interpretation']), topic('IBPS PO prelims', 'Reasoning ability', ['Puzzles and seating arrangements', 'Syllogisms and inequalities', 'Coding and logical reasoning']), topic('IBPS PO prelims', 'English language', ['Reading comprehension', 'Grammar and vocabulary', 'Cloze tests'])])]),
      stage('Main examination', [subject('Main papers', [topic('IBPS PO mains', 'Reasoning and computer aptitude', ['Advanced puzzles and reasoning', 'Computer aptitude']), topic('IBPS PO mains', 'Data analysis and interpretation', ['Data interpretation and sufficiency', 'Arithmetic and probability']), topic('IBPS PO mains', 'General and banking awareness', ['Current affairs', 'Banking and financial awareness']), topic('IBPS PO mains', 'English', ['Reading comprehension and language', 'Descriptive writing'])])]),
      stage('Interview', [subject('Interview preparation', [topic('IBPS PO', 'Interview', ['Banking awareness', 'Personal background', 'Current affairs and communication'])])]),
    ],
  },
  {
    id: 'bpsc',
    name: 'BPSC',
    noticeQuery: 'BPSC',
    noticeAliases: ['BPSC', 'BPSC Combined Competitive Exam', 'Bihar Public Service Commission'],
    category: 'State PSC',
    stages: [
      stage('Preliminary examination', [subject('General Studies', [topic('BPSC prelims', 'General Studies', ['General science and current events', 'History and geography of India and Bihar', 'Polity, economy and reasoning'])])]),
      stage('Main examination', [subject('Written papers', [topic('BPSC mains', 'General Hindi', ['Grammar and comprehension', 'Precis and essay']), topic('BPSC mains', 'General Studies I and II', ['History, culture and current affairs', 'Polity, economy, geography and science']), topic('BPSC mains', 'Essay and optional', ['Essay writing', 'Optional subject preparation'])])]),
      stage('Interview', [subject('Personality test', [topic('BPSC', 'Interview', ['Bihar and national current affairs', 'Personal background', 'Communication and judgement'])])]),
    ],
  },
  {
    id: 'rrb-ntpc',
    name: 'RRB NTPC',
    noticeQuery: 'RRB NTPC',
    noticeAliases: ['RRB NTPC', 'Railway NTPC'],
    category: 'Railways',
    stages: [
      stage('CBT 1 and CBT 2', [
        subject('Mathematics', [topic('RRB NTPC', 'Arithmetic and mathematics', ['Number systems, fractions and decimals', 'Percentages, ratio and interest', 'Time and work, speed and distance', 'Algebra, geometry and mensuration'])]),
        subject('Reasoning', [topic('RRB NTPC', 'General intelligence', ['Analogies and number series', 'Coding, decoding and syllogisms', 'Puzzles, directions and data sufficiency'])]),
        subject('General awareness', [topic('RRB NTPC', 'General knowledge', ['Current affairs and Indian history', 'Geography, polity and economy', 'General science and computer basics'])]),
      ]),
      stage('Post-specific tests', [subject('Skills', [topic('RRB NTPC', 'Typing or aptitude', ['Practise typing for clerical posts that require it', 'Practise aptitude batteries for Station Master'])])]),
    ],
  },
];

type FlagshipEntry = [stageName: string, subjectName: string, topicName: string, syllabusItems: string[]];

function flagship(name: string, category: string, noticeAliases: string[], entries: FlagshipEntry[]): ExamRoadmap {
  const groupedStages = new Map<string, Map<string, RoadmapTopic[]>>();
  for (const [stageName, subjectName, topicName, syllabusItems] of entries) {
    let subjectsMap = groupedStages.get(stageName);
    if (!subjectsMap) {
      subjectsMap = new Map();
      groupedStages.set(stageName, subjectsMap);
    }
    const topicsList = subjectsMap.get(subjectName) ?? [];
    topicsList.push(topic(name, topicName, syllabusItems));
    subjectsMap.set(subjectName, topicsList);
  }
  return {
    id: slug(name),
    name,
    category,
    noticeQuery: name,
    noticeAliases,
    stages: [...groupedStages.entries()].map(([stageName, subjectsMap]) =>
      stage(stageName, [...subjectsMap.entries()].map(([subjectName, topics]) => subject(subjectName, topics))),
    ),
  };
}

export const flagshipRoadmaps: ExamRoadmap[] = [
  flagship('SSC CHSL', 'SSC', ['SSC CHSL', 'Combined Higher Secondary Level', 'SSC 10+2'], [
    ['Tier I', 'Quantitative Aptitude', 'Arithmetic', ['Percentages', 'Ratio and proportion', 'Simple and compound interest', 'Time and work']],
    ['Tier I', 'Reasoning & General Awareness', 'General intelligence and awareness', ['Analogies and classification', 'Coding and decoding', 'Polity, history and current events']],
    ['Tier II', 'Computer and Skills', 'Computer literacy and typing', ['File management', 'Spreadsheet formulas', 'Email attachments', 'Timed typing practice']],
  ]),
  flagship('SSC MTS', 'SSC', ['SSC MTS', 'Multi Tasking Staff', 'SSC Havaldar'], [
    ['Session I', 'Numerical Ability', 'Basic numeracy', ['Fractions and decimals', 'LCM and HCF', 'Averages', 'Area and perimeter']],
    ['Session II', 'English', 'Reading and grammar', ['Subject–verb agreement', 'Synonyms and antonyms', 'Sentence correction', 'Short passage comprehension']],
  ]),
  flagship('SBI PO', 'Banking', ['SBI PO', 'SBI Probationary Officer', 'State Bank of India Probationary Officer'], [
    ['Preliminary examination', 'Reasoning', 'Puzzles and logic', ['Linear seating', 'Circular seating', 'Floor arrangements', 'Syllogisms']],
    ['Main examination', 'Data Analysis', 'Data interpretation', ['Caselet tables', 'Missing data tables', 'Mixed graphs', 'Data sufficiency']],
  ]),
  flagship('IBPS Clerk', 'Banking', ['IBPS Clerk', 'IBPS CSA', 'IBPS Customer Service Associate'], [
    ['Preliminary examination', 'English', 'Language skills', ['Reading comprehension', 'Cloze passages', 'Error spotting', 'Sentence rearrangement']],
    ['Main examination', 'Financial Awareness', 'Banking fundamentals', ['RBI functions', 'Deposit accounts', 'Digital payments', 'Priority sector lending']],
  ]),
  flagship('RRB Group D', 'Railways', ['RRB Group D', 'Railway Group D', 'RRB Level 1'], [
    ['Computer Based Test', 'General Science', 'Class 10 science', ['Motion and force', 'Electric circuits', 'Acids and bases', 'Human nutrition']],
    ['Computer Based Test', 'Mathematics & Reasoning', 'Core aptitude', ['Number systems and percentages', 'Analogies and coding', 'Current affairs and railway zones']],
    ['Physical Efficiency Test', 'Physical Preparation', 'Endurance and load carry', ['Timed running', 'Pacing practice', 'Load-carry technique', 'Recovery intervals']],
  ]),
  flagship('UP Police Constable', 'Police', ['UP Police Constable', 'UPPRPB Constable', 'Uttar Pradesh Police Constable'], [
    ['Written examination', 'General Hindi', 'Hindi language', ['संधि', 'समास', 'पर्यायवाची शब्द', 'मुहावरे']],
    ['Physical Efficiency Test', 'Physical Preparation', 'Running endurance', ['Warm-up drills', 'Timed runs', 'Pace tracking', 'Recovery intervals']],
  ]),
  flagship('CTET', 'Teaching', ['CTET', 'Central Teacher Eligibility Test', 'CBSE Teacher Eligibility Test'], [
    ['Paper I', 'Child Development and Pedagogy', 'Primary learning', ['Piaget’s developmental stages', 'Inclusive classrooms', 'Formative assessment', 'Learning through play']],
    ['Paper II', 'Mathematics and Science', 'Upper primary pedagogy', ['Fractions and proportional reasoning', 'Algebraic misconceptions', 'Inquiry-based science teaching', 'Assessment of practical work']],
  ]),
  flagship('MPPSC', 'State PSC', ['MPPSC', 'Madhya Pradesh Public Service Commission', 'MP State Service Exam'], [
    ['Preliminary examination', 'General Studies', 'Madhya Pradesh studies', ['Narmada river basin', 'Gond and Bhil communities', 'State administrative divisions', 'National parks of Madhya Pradesh']],
    ['Main examination', 'General Studies', 'Governance and administration', ['Panchayati Raj institutions', 'State budget process', 'Right to Information', 'Social audit and accountability']],
  ]),
];

export const examCatalog: ExamRoadmap[] = [...roadmaps, ...flagshipRoadmaps];

const categorySyllabus: Record<string, string[]> = {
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

const categoryDefaultStages: Record<string, string[]> = {
  Defence: ['Written examination', 'SSB / Physical fitness & medical', 'Document verification'],
  PSU: ['Computer Based Test / GATE score', 'Group Discussion / Skill Test', 'Interview & document verification'],
  Judiciary: ['Preliminary examination', 'Main written examination', 'Viva-voce / Interview'],
  Medical: ['Written examination', 'Clinical assessment / Interview', 'Document verification'],
  Police: ['Written examination', 'PET & PST', 'Medical & document verification'],
  Teaching: ['Paper I / Subject written exam', 'Demo / Skill assessment (if applicable)', 'Document verification'],
  'State Govt': ['Written examination', 'Skill / Typing test (if applicable)', 'Document verification'],
};

export const genericOutlineCategories = [
  'Defence',
  'PSU',
  'Judiciary',
  'Medical',
  'Police',
  'Teaching',
  'State Govt',
] as const;

export function buildCategoryRoadmap(category: string): ExamRoadmap {
  const syllabus = categorySyllabus[category] ?? ['General awareness and current affairs', 'Reasoning and numerical ability', 'Post-specific knowledge'];
  const stages = categoryDefaultStages[category] ?? ['Preliminary / Written examination', 'Mains / Skill / PET (if applicable)', 'Interview / Document verification (if applicable)'];
  return {
    id: `category:${slug(category)}`,
    name: `${category} Exams (Generic outline)`,
    noticeQuery: category,
    category,
    isFallback: true,
    stages: stages.map(name => stage(name, [subject(category, [topic(`${category} ${name}`, name, [
      ...syllabus,
      `Verify exact ${category} notification syllabus and selection stages`,
    ])])])),
  };
}

export function matchCuratedRoadmapIndex(
  job: Pick<Job, 'title' | 'organization' | 'category'>,
  catalog: readonly ExamRoadmap[] = examCatalog,
): number {
  const title = job.title || '';
  const org = job.organization || '';
  const identity = `${title} ${org}`.trim();

  let matchedName = '';

  // SSC CGL: require CGL / Combined Graduate Level; exclude CHSL, JE, MTS, GD, Stenographer, CPO.
  if (/(?:\bssc\s*cgl\b|\bcombined graduate level\b)/i.test(identity) && !/\b(?:chsl|mts|je|junior engineer|cpo|gd|stenographer)\b/i.test(title)) {
    matchedName = 'SSC CGL';
  } else if (
    !/\b(?:nda|cds|capf|ese|engineering services|cms|geologist|combined defence)\b/i.test(title) &&
    (
      /\bupsc\s*(?:cse|civil services)\b/i.test(identity) ||
      (/\bcivil services\b/i.test(title) && (/\bupsc\b|\bunion public service\b/i.test(org) || job.category === 'UPSC')) ||
      /\b(?:ias|ips|ifs)\b.*\b(?:prelims|mains|civil services|exam)\b/i.test(title)
    )
  ) {
    matchedName = 'UPSC CSE';
  } else if (/\bibps\b/i.test(identity) && /\b(?:po|probationary officer)\b/i.test(title) && !/\b(?:clerk|specialist officer|\bso\b)\b/i.test(title)) {
    matchedName = 'IBPS PO';
  } else if ((/\bbpsc\b|bihar public service commission/i.test(identity)) && !/\b(?:tre|teacher|stet)\b/i.test(title) && /\b(?:cce|combined competitive|civil services|\d+(?:st|nd|rd|th))\b/i.test(title)) {
    matchedName = 'BPSC';
  } else if (/\bntpc\b/i.test(title) && /\b(?:rrb|railway)\b/i.test(identity)) {
    matchedName = 'RRB NTPC';
  } else if (/\bssc\s*chsl\b|\bcombined higher secondary\b/i.test(identity)) {
    matchedName = 'SSC CHSL';
  } else if (/\bssc\s*mts\b|\bmulti\s*tasking staff\b/i.test(identity) && /\bssc\b/i.test(identity)) {
    matchedName = 'SSC MTS';
  } else if (/\bsbi\b|state bank of india/i.test(identity) && /\b(?:po|probationary officer)\b/i.test(title)) {
    matchedName = 'SBI PO';
  } else if (/\bibps\b/i.test(identity) && /\b(?:clerk|csa|customer service associate)\b/i.test(title)) {
    matchedName = 'IBPS Clerk';
  } else if (/\bgroup[\s-]*d\b|\blevel[\s-]*1\b/i.test(title) && /\b(?:rrb|railway)\b/i.test(identity)) {
    matchedName = 'RRB Group D';
  } else if (/\bconstable\b/i.test(title) && /\b(?:up\s*police|upprpb|uttar pradesh police)\b/i.test(identity)) {
    matchedName = 'UP Police Constable';
  } else if (/\bctet\b|\bcentral teacher eligibility\b/i.test(identity)) {
    matchedName = 'CTET';
  } else if (/\bmppsc\b|madhya pradesh public service/i.test(identity) && !/\b(?:teacher|medical|ae|assistant professor)\b/i.test(title)) {
    matchedName = 'MPPSC';
  }

  if (!matchedName) return -1;
  return catalog.findIndex(item => item.name === matchedName);
}

export function buildRoadmapForJob(job: Job): ExamRoadmap {
  const matchedIndex = matchCuratedRoadmapIndex(job, examCatalog);
  if (matchedIndex >= 0) return examCatalog[matchedIndex];

  const query = `${job.title} ${job.organization} ${job.category}`;
  const syllabus = categorySyllabus[job.category] ?? ['General awareness and current affairs', 'Reasoning and numerical ability', 'Post-specific knowledge'];
  const stages = job.selectionProcess?.filter(Boolean).length
    ? job.selectionProcess.filter(Boolean)
    : ['Prelims / Written examination', 'Mains / Skill / PET (if applicable)', 'Interview / Document verification (if applicable)'];

  return {
    name: job.title,
    noticeQuery: job.title,
    category: job.category,
    isFallback: true,
    stages: stages.map(name => stage(name, [subject(job.category, [topic(`${query} ${name}`, name, [
      ...syllabus,
      `Review the official ${job.organization} notification for the ${name} syllabus and requirements`,
    ])])])),
  };
}

const stageIdHints: Record<string, string[]> = {
  'tier-1': ['tier i', 'tier 1', 'tier i / written'],
  'tier-2': ['tier ii', 'tier 2', 'tier ii / skill test'],
  prelim: ['preliminary examination', 'preliminary', 'prelims'],
  main: ['main examination', 'main', 'mains', 'written papers'],
  interview: ['personality test', 'interview', 'interview preparation'],
  'cbt-1': ['cbt 1', 'cbt 1 and cbt 2'],
  'cbt-2': ['cbt 2', 'cbt 1 and cbt 2'],
  'paper-1': ['paper i', 'paper 1'],
  'paper-2': ['paper ii', 'paper 2'],
  written: ['written examination', 'written', 'computer based test'],
  physical: ['physical efficiency test', 'ssb & physical', 'pet & pst', 'physical preparation'],
  skill: ['post-specific tests', 'skill or typing test'],
};

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function findMatchingExamForLegacyId(examId: string, candidates: readonly ExamRoadmap[]): ExamRoadmap | undefined {
  const norm = slug(examId);
  return candidates.find(exam =>
    (exam.id && slug(exam.id) === norm) ||
    slug(exam.name) === norm ||
    `custom-${slug(exam.category ?? 'general')}-${slug(exam.name)}` === norm ||
    norm.endsWith(`-${slug(exam.name)}`),
  );
}

function mapLegacyTupleToActiveId(exam: ExamRoadmap, tuple: string[]): string | undefined {
  if (tuple.length === 5 && slug(tuple[0]) === slug(exam.name)) {
    const [, stageName, subjectName, topicName, label] = tuple;
    for (const s of exam.stages) {
      if (slug(s.name) !== slug(stageName)) continue;
      for (const sub of s.subjects) {
        if (slug(sub.name) !== slug(subjectName)) continue;
        for (const t of sub.topics) {
          if (slug(t.name) !== slug(topicName)) continue;
          const exactLabel = t.syllabusItems.find(item => slug(item) === slug(label));
          if (exactLabel) return JSON.stringify([exam.name, s.name, sub.name, t.name, exactLabel]);
        }
      }
    }
    return undefined;
  }
  if (tuple.length !== 4) return undefined;
  const [stageKey, subjectKey, topicKey, label] = tuple;
  const labelNorm = slug(label);
  const stageNorm = slug(stageKey);
  const subjectNorm = slug(subjectKey);
  const topicNorm = slug(topicKey);
  const stageAliases = stageIdHints[stageNorm] ?? [stageKey.toLowerCase()];

  const matches: { id: string; score: number }[] = [];
  for (const s of exam.stages) {
    const sNorm = slug(s.name);
    const stageMatched = sNorm === stageNorm || stageAliases.some(alias => slug(alias) === sNorm);
    for (const sub of s.subjects) {
      const subMatched = slug(sub.name) === subjectNorm;
      for (const t of sub.topics) {
        const topicMatched = slug(t.name) === topicNorm;
        for (const item of t.syllabusItems) {
          if (slug(item) !== labelNorm) continue;
          const score = (stageMatched ? 4 : 0) + (subMatched ? 2 : 0) + (topicMatched ? 1 : 0);
          matches.push({ id: JSON.stringify([exam.name, s.name, sub.name, t.name, item]), score });
        }
      }
    }
  }
  if (!matches.length) return undefined;
  matches.sort((a, b) => b.score - a.score);
  if (matches[0].score > 0 || matches.length === 1) return matches[0].id;
  return undefined;
}

export function migrateLegacyStudyProgress(
  existingChecklist: string[],
  storage: Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>>,
  extraRoadmaps: readonly ExamRoadmap[] = [],
  targetChecklistKey?: string,
): {
  checklist: string[];
  migratedCount: number;
  unmappableEntries: ProgressMap;
  persistenceFailed: boolean;
} {
  let rawLegacy: string | null = null;
  try {
    rawLegacy = storage.getItem(STUDY_PROGRESS_KEY);
  } catch {
    return { checklist: existingChecklist, migratedCount: 0, unmappableEntries: {}, persistenceFailed: true };
  }
  if (!rawLegacy) {
    return { checklist: existingChecklist, migratedCount: 0, unmappableEntries: {}, persistenceFailed: false };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawLegacy);
  } catch {
    return { checklist: existingChecklist, migratedCount: 0, unmappableEntries: {}, persistenceFailed: false };
  }
  if (!isPlainRecord(parsed)) {
    return { checklist: existingChecklist, migratedCount: 0, unmappableEntries: {}, persistenceFailed: false };
  }

  const allCandidates = [...examCatalog, ...extraRoadmaps];
  const merged = new Set(existingChecklist);
  const unmappable: ProgressMap = {};
  let migratedCount = 0;
  let hadAnyChange = false;

  for (const [examId, items] of Object.entries(parsed)) {
    if (!isPlainRecord(items)) continue;
    const matchedExam = findMatchingExamForLegacyId(examId, allCandidates);
    for (const [itemKey, checked] of Object.entries(items)) {
      if (checked !== true) {
        hadAnyChange = true;
        continue;
      }
      let mappedId: string | undefined;
      try {
        const tuple: unknown = JSON.parse(itemKey);
        if (Array.isArray(tuple) && tuple.every(part => typeof part === 'string')) {
          if (matchedExam) {
            mappedId = mapLegacyTupleToActiveId(matchedExam, tuple);
          } else {
            for (const candidate of allCandidates) {
              mappedId = mapLegacyTupleToActiveId(candidate, tuple);
              if (mappedId) break;
            }
          }
        }
      } catch {
        mappedId = undefined;
      }

      if (mappedId) {
        if (!merged.has(mappedId)) {
          merged.add(mappedId);
        }
        migratedCount++;
        hadAnyChange = true;
      } else {
        unmappable[examId] ??= {};
        unmappable[examId][itemKey] = true;
      }
    }
  }

  const nextChecklist = [...merged];
  let persistenceFailed = false;
  if (hadAnyChange) {
    try {
      if (targetChecklistKey && migratedCount > 0) {
        storage.setItem(targetChecklistKey, JSON.stringify(nextChecklist));
      }
      const hasUnmappable = Object.keys(unmappable).length > 0;
      if (hasUnmappable) {
        storage.setItem(STUDY_PROGRESS_KEY, JSON.stringify(unmappable));
      } else if (typeof storage.removeItem === 'function') {
        storage.removeItem(STUDY_PROGRESS_KEY);
      } else {
        storage.setItem(STUDY_PROGRESS_KEY, JSON.stringify({}));
      }
    } catch {
      persistenceFailed = true;
    }
  }

  return {
    checklist: nextChecklist,
    migratedCount,
    unmappableEntries: unmappable,
    persistenceFailed,
  };
}
