import type { Job } from '../types';

export interface RoadmapTopic {
  name: string;
  syllabusItems: string[];
  pyqLinks: { label: string; url: string }[];
  youtubePlaylists: { label: string; channel: string; url: string }[];
}
export interface RoadmapSubject { name: string; topics: RoadmapTopic[] }
export interface RoadmapStage { name: string; subjects: RoadmapSubject[] }
export interface ExamRoadmap { name: string; noticeQuery: string; stages: RoadmapStage[] }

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

const resources = [
  { prefix: 'SSC CGL', papers: 'https://testbook.com/ssc-cgl/previous-year-papers', channel: 'SSC Adda247', youtube: 'https://www.youtube.com/@SSCAdda247' },
  { prefix: 'UPSC', papers: 'https://upsc.gov.in/examinations/previous-question-papers', channel: 'Sansad TV', youtube: 'https://www.youtube.com/@SansadTV' },
  { prefix: 'IBPS PO', papers: 'https://testbook.com/ibps-po/previous-year-papers', channel: 'BankersAdda', youtube: 'https://www.youtube.com/@BankersAdda' },
  { prefix: 'BPSC', papers: 'https://testbook.com/bpsc-exam/previous-year-papers', channel: 'Drishti PCS', youtube: 'https://www.youtube.com/@DrishtiPCS' },
  { prefix: 'RRB NTPC', papers: 'https://testbook.com/rrb-ntpc/previous-year-papers', channel: 'Railway Adda247', youtube: 'https://www.youtube.com/@RailwayAdda247' },
];

// Search links remain useful across exam cycles and let learners choose a suitable source.
const topic = (exam: string, name: string, syllabusItems: string[]): RoadmapTopic => {
  const resource = resources.find(item => exam.startsWith(item.prefix));
  const papers = resource && safeResourceUrl(resource.papers);
  const youtube = resource && safeResourceUrl(resource.youtube);
  if (resource && papers && youtube) {
    return {
      name, syllabusItems,
      pyqLinks: [{ label: `${resource.prefix} previous papers`, url: papers }],
      youtubePlaylists: [{ label: 'YouTube channel', channel: resource.channel, url: youtube }],
    };
  }
  return {
    name, syllabusItems,
    pyqLinks: [{ label: `Find ${exam} ${name} previous papers`, url: `https://www.google.com/search?q=${encodeURIComponent(`${exam} ${name} previous year questions`)}` }],
    youtubePlaylists: [{ label: `${name} lectures`, channel: 'YouTube search', url: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${exam} ${name} playlist`)}` }],
  };
};
const subject = (name: string, topics: RoadmapTopic[]): RoadmapSubject => ({ name, topics });
const stage = (name: string, subjects: RoadmapSubject[]): RoadmapStage => ({ name, subjects });

export const roadmaps: ExamRoadmap[] = [
  { name: 'SSC CGL', noticeQuery: 'SSC CGL', stages: [
    stage('Tier I', [
      subject('Quantitative Aptitude', [topic('SSC CGL', 'Arithmetic', ['Percentages, ratio and proportion', 'Profit and loss, interest', 'Time, work, speed and distance']), topic('SSC CGL', 'Advanced mathematics', ['Algebra and geometry', 'Trigonometry and mensuration', 'Charts and data interpretation'])]),
      subject('Reasoning', [topic('SSC CGL', 'General intelligence', ['Analogies and classification', 'Series, coding and decoding', 'Spatial and non-verbal reasoning'])]),
      subject('General Awareness', [topic('SSC CGL', 'General knowledge', ['History, geography and polity', 'Economy and general science', 'Current events'])]),
      subject('English', [topic('SSC CGL', 'English comprehension', ['Grammar and vocabulary', 'Reading comprehension', 'Sentence correction'])]),
    ]),
    stage('Tier II', [subject('Core papers', [topic('SSC CGL Tier 2', 'Mathematical abilities and reasoning', ['Mathematical abilities', 'Reasoning and general intelligence']), topic('SSC CGL Tier 2', 'English and general awareness', ['English language and comprehension', 'General awareness']), topic('SSC CGL Tier 2', 'Computer and data entry', ['Computer knowledge', 'Data entry speed test'])]), subject('Statistics', [topic('SSC CGL', 'Statistics paper', ['Data collection and presentation', 'Probability and statistical inference', 'Applicable posts only'])])]),
  ] },
  { name: 'UPSC CSE', noticeQuery: 'UPSC Civil Services', stages: [
    stage('Preliminary examination', [subject('General Studies', [topic('UPSC prelims', 'General Studies I', ['Current events', 'History, geography and polity', 'Economy, environment and science'])]), subject('CSAT', [topic('UPSC CSAT', 'Aptitude', ['Comprehension and reasoning', 'Basic numeracy and data interpretation', 'Decision making'])])]),
    stage('Main examination', [subject('Written papers', [topic('UPSC mains', 'Essay and languages', ['Essay writing', 'Qualifying Indian language', 'Qualifying English']), topic('UPSC mains', 'General Studies I–IV', ['Heritage, society and geography', 'Governance, constitution and international relations', 'Economy, technology, environment and security', 'Ethics and integrity']), topic('UPSC mains', 'Optional subject', ['Choose an optional subject', 'Prepare both optional papers'])])]),
    stage('Personality test', [subject('Interview', [topic('UPSC', 'Personality test', ['Application and background', 'Current affairs and informed judgement', 'Communication and mock interviews'])])]),
  ] },
  { name: 'IBPS PO', noticeQuery: 'IBPS PO', stages: [
    stage('Preliminary examination', [subject('Aptitude', [topic('IBPS PO prelims', 'Quantitative aptitude', ['Arithmetic', 'Number series and simplification', 'Data interpretation']), topic('IBPS PO prelims', 'Reasoning ability', ['Puzzles and seating arrangements', 'Syllogisms and inequalities', 'Coding and logical reasoning']), topic('IBPS PO prelims', 'English language', ['Reading comprehension', 'Grammar and vocabulary', 'Cloze tests'])])]),
    stage('Main examination', [subject('Main papers', [topic('IBPS PO mains', 'Reasoning and computer aptitude', ['Advanced puzzles and reasoning', 'Computer aptitude']), topic('IBPS PO mains', 'Data analysis and interpretation', ['Data interpretation and sufficiency', 'Arithmetic and probability']), topic('IBPS PO mains', 'General and banking awareness', ['Current affairs', 'Banking and financial awareness']), topic('IBPS PO mains', 'English', ['Reading comprehension and language', 'Descriptive writing'])])]),
    stage('Interview', [subject('Interview preparation', [topic('IBPS PO', 'Interview', ['Banking awareness', 'Personal background', 'Current affairs and communication'])])]),
  ] },
  { name: 'BPSC', noticeQuery: 'BPSC', stages: [
    stage('Preliminary examination', [subject('General Studies', [topic('BPSC prelims', 'General Studies', ['General science and current events', 'History and geography of India and Bihar', 'Polity, economy and reasoning'])])]),
    stage('Main examination', [subject('Written papers', [topic('BPSC mains', 'General Hindi', ['Grammar and comprehension', 'Precis and essay']), topic('BPSC mains', 'General Studies I and II', ['History, culture and current affairs', 'Polity, economy, geography and science']), topic('BPSC mains', 'Essay and optional', ['Essay writing', 'Optional subject preparation'])])]),
    stage('Interview', [subject('Personality test', [topic('BPSC', 'Interview', ['Bihar and national current affairs', 'Personal background', 'Communication and judgement'])])]),
  ] },
  { name: 'RRB NTPC', noticeQuery: 'RRB NTPC', stages: [
    stage('CBT 1 and CBT 2', [
      subject('Mathematics', [topic('RRB NTPC', 'Arithmetic and mathematics', ['Number systems, fractions and decimals', 'Percentages, ratio and interest', 'Time and work, speed and distance', 'Algebra, geometry and mensuration'])]),
      subject('Reasoning', [topic('RRB NTPC', 'General intelligence', ['Analogies and number series', 'Coding, decoding and syllogisms', 'Puzzles, directions and data sufficiency'])]),
      subject('General awareness', [topic('RRB NTPC', 'General knowledge', ['Current affairs and Indian history', 'Geography, polity and economy', 'General science and computer basics'])]),
    ]),
    stage('Post-specific tests', [subject('Skills', [topic('RRB NTPC', 'Typing or aptitude', ['Practise typing for clerical posts that require it', 'Practise aptitude batteries for Station Master'])])]),
  ] },
];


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

export function buildRoadmapForJob(job: Job): ExamRoadmap {
  const identity = `${job.title} ${job.organization}`;
  const curated = /\bssc\b|staff selection commission/i.test(identity) ? roadmaps[0]
    : /\bupsc\b|union public service commission/i.test(identity) ? roadmaps[1]
    : /\bibps\b|institute of banking personnel selection/i.test(identity) ? roadmaps[2]
    : /\bbpsc\b|bihar public service commission/i.test(identity) ? roadmaps[3]
    : /\bntpc\b/i.test(identity) && /\brrb\b|railway/i.test(identity) ? roadmaps[4] : undefined;
  if (curated) return curated;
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
