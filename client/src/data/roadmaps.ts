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
export interface RoadmapStage { id?: string; name: string; subjects: RoadmapSubject[]; weeks?: number; focus?: string }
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

function pyqYearsFor(exam: string, topicName: string) {
  return [2023, 2024].map(year => ({
    year,
    label: `${year} paper`,
    url: `https://www.google.com/search?q=${encodeURIComponent(`${exam} ${topicName} ${year} question paper pdf`)}`,
  }));
}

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
      name, syllabusItems, weightage, difficulty, pyqYears: pyqYearsFor(exam, name),
      pyqLinks: [{ label: `${resource.prefix} previous papers`, url: papers }],
      youtubePlaylists: [{ label: 'YouTube channel', channel: resource.channel, url: youtube }],
    };
  }
  return {
    name, syllabusItems, weightage, difficulty, pyqYears: pyqYearsFor(exam, name),
    pyqLinks: [{ label: `Find ${exam} ${name} previous papers`, url: `https://www.google.com/search?q=${encodeURIComponent(`${exam} ${name} previous year questions`)}` }],
    youtubePlaylists: [{ label: `${name} lectures`, channel: 'YouTube search', url: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${exam} ${name} playlist`)}` }],
  };
};
const subject = (name: string, topics: RoadmapTopic[]): RoadmapSubject => ({ name, topics });
const stage = (name: string, subjects: RoadmapSubject[]): RoadmapStage => ({ name, subjects });

export const roadmaps: ExamRoadmap[] = [
  { name: 'SSC CGL', noticeQuery: 'SSC CGL', stages: [
    stage('Tier I', [
      subject('Quantitative Aptitude', [topic('SSC CGL', 'Arithmetic', ['Percentages, ratio and proportion', 'Profit and loss, interest', 'Time, work, speed and distance', 'Mixtures and alligation'], 15, 'foundation'), topic('SSC CGL', 'Advanced mathematics', ['Algebra and geometry', 'Trigonometry and mensuration', 'Charts and data interpretation', 'Linear equations and identities'], 10, 'moderate')]),
      subject('Reasoning', [topic('SSC CGL', 'General intelligence', ['Analogies and classification', 'Series, coding and decoding', 'Spatial and non-verbal reasoning', 'Syllogisms and Venn diagrams'], 25, 'moderate')]),
      subject('General Awareness', [topic('SSC CGL', 'General knowledge', ['History, geography and polity', 'Economy and general science', 'Current events', 'Government schemes and institutions'], 25, 'moderate')]),
      subject('English', [topic('SSC CGL', 'English comprehension', ['Grammar and vocabulary', 'Reading comprehension', 'Sentence correction', 'Cloze passages'], 25, 'foundation')]),
    ]),
    stage('Tier II', [subject('Core papers', [topic('SSC CGL Tier 2', 'Mathematical abilities and reasoning', ['Mathematical abilities', 'Reasoning and general intelligence', 'Data sufficiency', 'Number and letter series'], 45, 'advanced'), topic('SSC CGL Tier 2', 'English and general awareness', ['English language and comprehension', 'General awareness', 'Vocabulary in context', 'Current affairs'], 45, 'moderate'), topic('SSC CGL Tier 2', 'Computer and data entry', ['Computer knowledge', 'Data entry speed test', 'Spreadsheet functions', 'Email and internet fundamentals'], 10, 'foundation')]), subject('Statistics', [topic('SSC CGL', 'Statistics paper', ['Data collection and presentation', 'Probability and statistical inference', 'Applicable posts only', 'Sampling methods'], 100, 'advanced')])]),
  ] },
  { name: 'UPSC CSE', noticeQuery: 'UPSC Civil Services', stages: [
    stage('Preliminary examination', [subject('General Studies', [topic('UPSC prelims', 'General Studies I', ['Current events', 'History, geography and polity', 'Economy, environment and science', 'Recent government policies and reports'], 100, 'moderate')]), subject('CSAT', [topic('UPSC CSAT', 'Aptitude', ['Comprehension and reasoning', 'Basic numeracy and data interpretation', 'Decision making', 'Percentages and ratios'], 100, 'foundation')])]),
    stage('Main examination', [subject('Written papers', [topic('UPSC mains', 'Essay and languages', ['Essay writing', 'Qualifying Indian language', 'Qualifying English', 'Precis and comprehension'], 20, 'moderate'), topic('UPSC mains', 'General Studies I–IV', ['Heritage, society and geography', 'Governance, constitution and international relations', 'Economy, technology, environment and security', 'Ethics and integrity'], 55, 'advanced'), topic('UPSC mains', 'Optional subject', ['Choose an optional subject', 'Prepare both optional papers', 'Map past questions to the optional syllabus', 'Practise timed optional answers'], 25, 'advanced')])]),
    stage('Personality test', [subject('Interview', [topic('UPSC', 'Personality test', ['Application and background', 'Current affairs and informed judgement', 'Communication and mock interviews', 'Home district and state profile'], 100, 'advanced')])]),
  ] },
  { name: 'IBPS PO', noticeQuery: 'IBPS PO', stages: [
    stage('Preliminary examination', [subject('Aptitude', [topic('IBPS PO prelims', 'Quantitative aptitude', ['Arithmetic', 'Number series and simplification', 'Data interpretation', 'Time and work'], 35, 'foundation'), topic('IBPS PO prelims', 'Reasoning ability', ['Puzzles and seating arrangements', 'Syllogisms and inequalities', 'Coding and logical reasoning', 'Direction sense and blood relations'], 35, 'moderate'), topic('IBPS PO prelims', 'English language', ['Reading comprehension', 'Grammar and vocabulary', 'Cloze tests', 'Sentence rearrangement'], 30, 'foundation')])]),
    stage('Main examination', [subject('Main papers', [topic('IBPS PO mains', 'Reasoning and computer aptitude', ['Advanced puzzles and reasoning', 'Computer aptitude', 'Input and output devices', 'Networking fundamentals'], 30, 'advanced'), topic('IBPS PO mains', 'Data analysis and interpretation', ['Data interpretation and sufficiency', 'Arithmetic and probability', 'Caselet data interpretation', 'Percentage change from tables'], 25, 'advanced'), topic('IBPS PO mains', 'General and banking awareness', ['Current affairs', 'Banking and financial awareness', 'Monetary policy instruments', 'Digital payment systems'], 25, 'moderate'), topic('IBPS PO mains', 'English', ['Reading comprehension and language', 'Descriptive writing', 'Formal letter structure', 'Reading inference questions'], 20, 'moderate')])]),
    stage('Interview', [subject('Interview preparation', [topic('IBPS PO', 'Interview', ['Banking awareness', 'Personal background', 'Current affairs and communication', 'Banking customer scenarios'], 100, 'advanced')])]),
  ] },
  { name: 'BPSC', noticeQuery: 'BPSC', stages: [
    stage('Preliminary examination', [subject('General Studies', [topic('BPSC prelims', 'General Studies', ['General science and current events', 'History and geography of India and Bihar', 'Polity, economy and reasoning', 'Bihar rivers and agriculture'], 100, 'moderate')])]),
    stage('Main examination', [subject('Written papers', [topic('BPSC mains', 'General Hindi', ['Grammar and comprehension', 'Precis and essay', 'Sentence correction', 'Hindi idioms and usage'], 15, 'foundation'), topic('BPSC mains', 'General Studies I and II', ['History, culture and current affairs', 'Polity, economy, geography and science', 'Bihar development indicators', 'Interpret statistical tables'], 65, 'advanced'), topic('BPSC mains', 'Essay and optional', ['Essay writing', 'Optional subject preparation', 'Plan arguments and evidence', 'Practise past essay prompts'], 20, 'advanced')])]),
    stage('Interview', [subject('Personality test', [topic('BPSC', 'Interview', ['Bihar and national current affairs', 'Personal background', 'Communication and judgement', 'District administration scenarios'], 100, 'advanced')])]),
  ] },
  { name: 'RRB NTPC', noticeQuery: 'RRB NTPC', stages: [
    stage('CBT 1 and CBT 2', [
      subject('Mathematics', [topic('RRB NTPC', 'Arithmetic and mathematics', ['Number systems, fractions and decimals', 'Percentages, ratio and interest', 'Time and work, speed and distance', 'Algebra, geometry and mensuration'], 30, 'moderate')]),
      subject('Reasoning', [topic('RRB NTPC', 'General intelligence', ['Analogies and number series', 'Coding, decoding and syllogisms', 'Puzzles, directions and data sufficiency', 'Statement and conclusion'], 30, 'moderate')]),
      subject('General awareness', [topic('RRB NTPC', 'General knowledge', ['Current affairs and Indian history', 'Geography, polity and economy', 'General science and computer basics', 'Indian transport networks and institutions'], 40, 'foundation')]),
    ]),
    stage('Post-specific tests', [subject('Skills', [topic('RRB NTPC', 'Typing or aptitude', ['Practise typing for clerical posts that require it', 'Practise aptitude batteries for Station Master', 'Timed passages with accuracy tracking', 'Practise spatial visualisation for aptitude batteries'], 100, 'moderate')])]),
  ] },
];


export interface CategoryTopic {
  name: string;
  weightage: number;
  difficulty: NonNullable<RoadmapTopic['difficulty']>;
  items: string[];
}

type CategorySubject = { name: string; topics: CategoryTopic[] };

export interface CategoryStage {
  id: string;
  name: string;
  subjects: CategorySubject[];
}

const syllabus = (
  name: string, weightage: number, difficulty: CategoryTopic['difficulty'], ...items: string[]
): CategoryTopic => ({ name, weightage, difficulty, items });

const categorySubject = (name: string, ...topics: CategoryTopic[]): CategorySubject => ({ name, topics });
const categoryStage = (id: string, name: string, ...subjects: CategorySubject[]): CategoryStage => ({ id, name, subjects });

const arithmetic = categorySubject('Quantitative Aptitude',
  syllabus('Arithmetic', 20, 'foundation', 'Percentages', 'Ratio and proportion', 'Profit and loss', 'Simple and compound interest'),
  syllabus('Applied numeracy', 15, 'moderate', 'Time and work', 'Speed and distance', 'Mixtures and alligation', 'Weighted averages'),
);
const reasoning = categorySubject('Reasoning',
  syllabus('Logical reasoning', 20, 'moderate', 'Syllogisms', 'Statement and conclusion', 'Direction sense', 'Blood relations'),
  syllabus('Patterns and puzzles', 15, 'moderate', 'Number series', 'Coding and decoding', 'Linear seating', 'Floor arrangements'),
);
const english = categorySubject('English',
  syllabus('Grammar', 15, 'foundation', 'Subject–verb agreement', 'Tenses', 'Articles and prepositions', 'Active and passive voice'),
  syllabus('Comprehension', 15, 'moderate', 'Main idea', 'Inference', 'Vocabulary in context', 'Paragraph ordering'),
);
const polity = categorySubject('Indian Polity',
  syllabus('Constitutional foundations', 25, 'moderate', 'Preamble', 'Fundamental rights', 'Directive principles', 'Constitutional amendments'),
  syllabus('Institutions', 25, 'moderate', 'Parliament', 'Union executive', 'Election Commission', 'Comptroller and Auditor General'),
);
const dataAnalysis = categorySubject('Data Interpretation',
  syllabus('Charts and tables', 25, 'moderate', 'Bar charts', 'Pie charts', 'Line graphs', 'Two-way tables'),
  syllabus('Data sufficiency', 25, 'advanced', 'Missing values', 'Comparing growth rates', 'Caselet data', 'Independent and combined statements'),
);
const computers = categorySubject('Computer Skills',
  syllabus('Digital literacy', 25, 'foundation', 'File extensions', 'Operating systems', 'Email attachments', 'Phishing recognition'),
  syllabus('Office tools', 25, 'foundation', 'Spreadsheet formulas', 'Cell references', 'Document formatting', 'Timed data entry'),
);
const science = categorySubject('General Science',
  syllabus('Physical science', 20, 'foundation', 'Newton’s laws', 'Ohm’s law', 'Acids and bases', 'Metals and non-metals'),
  syllabus('Life science', 15, 'foundation', 'Cell structure', 'Human digestion', 'Photosynthesis', 'Heredity'),
);
const stateStudies = categorySubject('State Studies',
  syllabus('State geography and economy', 25, 'moderate', 'River basins', 'Agro-climatic zones', 'Major industries', 'State budget allocations'),
  syllabus('State history and culture', 25, 'moderate', 'Regional dynasties', 'Freedom movement in the state', 'Folk arts', 'Tribal communities'),
);
const administration = categorySubject('Public Administration',
  syllabus('Local governance', 25, 'moderate', 'Gram Sabha', 'Municipal functions', 'State Finance Commission', 'District administration'),
  syllabus('Accountability', 25, 'advanced', 'Right to Information', 'Social audits', 'Citizen charters', 'Grievance redressal'),
);
const writing = categorySubject('Descriptive Writing',
  syllabus('Essay writing', 25, 'advanced', 'Thesis statements', 'Outline planning', 'Evidence and examples', 'Counterarguments'),
  syllabus('Answer writing', 25, 'advanced', 'Directive verbs', 'Timed introductions', 'Diagrams and tables', 'Concluding recommendations'),
);
const fitness = categorySubject('Physical Preparation',
  syllabus('Running practice', 30, 'moderate', 'Dynamic warm-up', 'Timed runs', 'Lap pacing', 'Recovery intervals'),
  syllabus('Physical test drills', 20, 'foundation', 'Standing broad jump technique', 'Balance drills', 'Mobility routine', 'Training log'),
);
const pedagogy = categorySubject('Child Development and Pedagogy',
  syllabus('Development theories', 25, 'moderate', 'Piaget’s stages', 'Vygotsky’s scaffolding', 'Kohlberg’s moral development', 'Individual differences'),
  syllabus('Inclusive learning', 25, 'moderate', 'Universal Design for Learning', 'Formative assessment', 'Differentiated instruction', 'Classroom accommodations'),
);
const interviewProfile = categorySubject('Candidate Profile',
  syllabus('Personal background', 25, 'foundation', 'Education and experience', 'Motivation for the post', 'Home district profile', 'Achievements and setbacks'),
  syllabus('Interview practice', 25, 'moderate', 'Concise opening response', 'Evidence from past experience', 'Follow-up questions', 'Mock panel feedback'),
);
const eligibility = categorySubject('Eligibility',
  syllabus('Educational records', 25, 'foundation', 'Degree certificates', 'Marksheets', 'Equivalence certificates', 'Professional registration'),
  syllabus('Identity and residency', 25, 'foundation', 'Photo identification', 'Birth date proof', 'Domicile certificate', 'Name discrepancy records'),
);

const verificationStage = categoryStage('verification', 'Document Verification', eligibility, categorySubject('Application Records',
  syllabus('Application review', 25, 'foundation', 'Submitted application', 'Admit card', 'Fee receipt', 'Post preference'),
  syllabus('Claim verification', 25, 'foundation', 'Category certificate', 'Disability certificate', 'Experience letters', 'Employer clearance'),
));

export const categoryMaps: Record<string, CategoryStage[]> = {
  UPSC: [
    categoryStage('prelim', 'Preliminary', polity, categorySubject('General Studies',
      syllabus('History and geography', 25, 'moderate', 'National movement', 'Buddhist and Jain traditions', 'Monsoon circulation', 'Indian river systems'),
      syllabus('Economy and ecology', 25, 'moderate', 'Inflation indices', 'Fiscal deficit', 'Biodiversity hotspots', 'Food webs and biomes'),
    )),
    categoryStage('main', 'Main', writing, categorySubject('General Studies Papers',
      syllabus('Governance and international relations', 25, 'advanced', 'Federal disputes', 'Welfare delivery', 'India’s neighbourhood', 'Multilateral institutions'),
      syllabus('Economy, security and ethics', 25, 'advanced', 'Inclusive growth', 'Disaster risk reduction', 'Probity in public service', 'Ethical case studies'),
    )),
    categoryStage('interview', 'Interview', interviewProfile, categorySubject('Public Affairs',
      syllabus('Policy discussion', 25, 'advanced', 'Recent bills', 'Union budget priorities', 'India’s foreign relations', 'Implementation trade-offs'),
      syllabus('Administrative judgement', 25, 'advanced', 'Conflict of interest', 'Citizen grievances', 'Emergency coordination', 'Evidence-based decisions'),
    )),
  ],
  SSC: [
    categoryStage('tier-1', 'Tier I / Written', arithmetic, reasoning, categorySubject('General Awareness and Language',
      syllabus('General awareness', 15, 'foundation', 'Freedom movement milestones', 'Constitutional bodies', 'Basic physics in daily life', 'National current affairs'),
      syllabus('Language comprehension', 15, 'foundation', 'Synonyms and antonyms', 'Sentence correction', 'Cloze passages', 'Short passage inference'),
    )),
    categoryStage('tier-2', 'Tier II / Skill test', computers, categorySubject('Post-specific Aptitude',
      syllabus('Applied mathematics', 25, 'moderate', 'Algebraic identities', 'Mensuration', 'Trigonometric ratios', 'Tabular data interpretation'),
      syllabus('Skill test preparation', 25, 'moderate', 'Typing accuracy', 'Timed transcription', 'Numeric key entry', 'Review of post-specific standards'),
    )),
  ],
  Banking: [
    categoryStage('prelim', 'Preliminary', arithmetic, reasoning, english),
    categoryStage('main', 'Main', dataAnalysis, categorySubject('Banking Awareness',
      syllabus('Banking operations', 25, 'moderate', 'Demand deposits', 'Priority sector lending', 'Non-performing assets', 'Know Your Customer'),
      syllabus('Monetary policy and payments', 25, 'advanced', 'Repo rate', 'Cash reserve ratio', 'UPI settlement', 'NEFT and RTGS'),
    )),
    categoryStage('interview', 'Interview', interviewProfile, categorySubject('Branch Banking',
      syllabus('Customer scenarios', 25, 'moderate', 'Resolving disputed debits', 'Escalating complaints', 'Explaining deposit products', 'Assisting first-time digital users'),
      syllabus('Credit and inclusion', 25, 'advanced', 'Borrower cash flow', 'Collateral appraisal', 'Jan Dhan accounts', 'Business correspondents'),
    )),
  ],
  Railways: [
    categoryStage('cbt-1', 'CBT 1', arithmetic, reasoning, categorySubject('General Awareness',
      syllabus('India and its institutions', 15, 'foundation', 'Modern Indian history', 'Major rivers and ports', 'Constitutional offices', 'Indian railway zones'),
      syllabus('Everyday science', 15, 'foundation', 'Units and measurements', 'Human nutrition', 'Metals and corrosion', 'Electric circuits'),
    )),
    categoryStage('cbt-2', 'CBT 2', dataAnalysis, categorySubject('Mathematics and Reasoning',
      syllabus('Advanced numeracy', 25, 'moderate', 'Linear equations', 'Area and volume', 'Train crossing problems', 'Compound growth'),
      syllabus('Applied reasoning', 25, 'moderate', 'Venn diagrams', 'Calendar problems', 'Decision tables', 'Critical reasoning'),
    )),
    verificationStage,
  ],
  Defence: [
    categoryStage('written', 'Written', arithmetic, english, science),
    categoryStage('physical', 'SSB & Physical', fitness, categorySubject('Interview and Assessment',
      syllabus('Group assessment', 25, 'moderate', 'Picture perception', 'Group discussion', 'Group planning', 'Individual narration'),
      syllabus('Interview preparation', 25, 'advanced', 'Personal information questionnaire', 'Service roles', 'Current affairs briefing', 'Situational judgement'),
    )),
  ],
  'State PSC': [
    categoryStage('prelim', 'Prelims', stateStudies, polity),
    categoryStage('main', 'Mains', administration, writing),
    categoryStage('interview', 'Interview', interviewProfile, categorySubject('State Governance',
      syllabus('District profile', 25, 'moderate', 'District demographics', 'Agriculture and irrigation', 'Local employment patterns', 'District-level institutions'),
      syllabus('State policy scenarios', 25, 'advanced', 'Flood response', 'Public distribution delivery', 'Urban waste management', 'Monitoring welfare outcomes'),
    )),
  ],
  Police: [
    categoryStage('written', 'Written', reasoning, arithmetic, categorySubject('General Knowledge and Civics',
      syllabus('Indian and state affairs', 15, 'foundation', 'Major state events', 'State legislature', 'National awards and sports', 'Local geography'),
      syllabus('Public institutions', 15, 'moderate', 'District administration', 'Police hierarchy', 'Emergency helplines', 'Public grievance channels'),
    )),
    categoryStage('physical', 'PET & PST', fitness, categorySubject('Test Standards and Readiness',
      syllabus('Physical standards review', 25, 'foundation', 'Height measurement', 'Chest measurement where applicable', 'Category relaxations', 'Post-specific test events'),
      syllabus('Trial preparation', 25, 'moderate', 'Record timed trial results', 'Review scoring criteria', 'Prepare required identification', 'Check reporting and venue instructions'),
    )),
  ],
  Teaching: [
    categoryStage('paper-1', 'Paper I', pedagogy, categorySubject('Primary Teaching',
      syllabus('Early literacy', 25, 'moderate', 'Phonemic awareness', 'Decoding', 'Reading fluency', 'Story retelling'),
      syllabus('Early mathematics', 25, 'moderate', 'Place value', 'Number lines', 'Fractions with manipulatives', 'Measurement activities'),
    )),
    categoryStage('paper-2', 'Paper II', pedagogy, categorySubject('Subject Pedagogy',
      syllabus('Mathematics instruction', 25, 'moderate', 'Proportional reasoning', 'Algebraic misconceptions', 'Geometric construction', 'Interpreting graphs'),
      syllabus('Science instruction', 25, 'moderate', 'Inquiry questions', 'Fair tests', 'Observation records', 'Assessment rubrics'),
    )),
  ],
  PSU: [
    categoryStage('written', 'Computer Based Test', arithmetic, reasoning, categorySubject('Engineering Fundamentals',
      syllabus('Engineering mathematics', 15, 'advanced', 'Matrix rank', 'Eigenvalues', 'Differential equations', 'Probability distributions'),
      syllabus('Measurement and quality', 15, 'moderate', 'Instrument calibration', 'Measurement uncertainty', 'Control charts', 'Root cause analysis'),
    )),
    categoryStage('discussion', 'Group Discussion', categorySubject('Discussion Practice',
      syllabus('Argument structure', 25, 'moderate', 'Define the motion', 'Present supporting evidence', 'Address counterarguments', 'Summarise points of agreement'),
      syllabus('Group communication', 25, 'moderate', 'Active listening', 'Constructive disagreement', 'Invite quieter participants', 'Coordinate time limits'),
    ), categorySubject('Public Sector Issues',
      syllabus('Infrastructure and energy', 25, 'moderate', 'Grid reliability', 'Renewable integration', 'Capital project delays', 'Public transport access'),
      syllabus('Business and society', 25, 'moderate', 'Corporate social responsibility', 'Public procurement', 'Environmental impact', 'Service quality metrics'),
    )),
    categoryStage('interview', 'Interview', interviewProfile, categorySubject('Project and Operations',
      syllabus('Project planning', 25, 'moderate', 'Critical path', 'Resource scheduling', 'Cost variance', 'Risk register'),
      syllabus('Workplace safety', 25, 'foundation', 'Hazard identification', 'Hierarchy of controls', 'Permit-to-work systems', 'Incident reporting'),
    )),
  ],
  Judiciary: [
    categoryStage('prelim', 'Preliminary', polity, categorySubject('Substantive Law',
      syllabus('Contracts', 25, 'moderate', 'Offer and acceptance', 'Consideration', 'Free consent', 'Breach and remedies'),
      syllabus('Criminal law', 25, 'advanced', 'Elements of offences', 'General exceptions', 'Abetment', 'Offences against property'),
    )),
    categoryStage('main', 'Mains', categorySubject('Procedure and Evidence',
      syllabus('Civil procedure', 25, 'advanced', 'Jurisdiction', 'Pleadings', 'Interim orders', 'Execution of decrees'),
      syllabus('Evidence', 25, 'advanced', 'Relevance', 'Burden of proof', 'Witness examination', 'Electronic records'),
    ), categorySubject('Legal Writing',
      syllabus('Judgment writing', 25, 'advanced', 'Framing issues', 'Recording findings', 'Evaluating testimony', 'Drafting operative orders'),
      syllabus('Legal language', 25, 'moderate', 'Statutory interpretation', 'Legal vocabulary', 'Precis writing', 'Translation of legal passages'),
    )),
    categoryStage('interview', 'Interview', interviewProfile, categorySubject('Judicial Aptitude',
      syllabus('Judicial conduct', 25, 'advanced', 'Impartiality', 'Recusal', 'Courtroom decorum', 'Confidentiality'),
      syllabus('Case discussion', 25, 'advanced', 'Identify material facts', 'Distinguish precedent', 'Explain the applicable remedy', 'Address procedural fairness'),
    )),
  ],
  Medical: [
    categoryStage('written', 'Written examination', categorySubject('Community Health',
      syllabus('Epidemiology', 80, 'moderate', 'Incidence and prevalence', 'Sensitivity and specificity', 'Cohort studies', 'Outbreak investigation'),
      syllabus('Preventive care', 75, 'moderate', 'Vaccine cold chain', 'Water sanitation', 'Health education', 'Disease surveillance'),
    ), categorySubject('Clinical Sciences',
      syllabus('Internal medicine', 85, 'advanced', 'Anaemia classification', 'Diabetes diagnosis', 'Asthma assessment', 'Hypertension evaluation'),
      syllabus('Maternal and child health', 80, 'advanced', 'Antenatal screening', 'Growth monitoring', 'Newborn assessment', 'Childhood nutrition'),
    )),
    categoryStage('interview', 'Clinical assessment / Interview', categorySubject('Clinical Skills',
      syllabus('Patient assessment', 90, 'advanced', 'Presenting complaint', 'Medication history', 'Vital signs', 'Differential diagnosis'),
      syllabus('Clinical communication', 75, 'moderate', 'Structured handover', 'Informed consent', 'Discharge counselling', 'Clinical documentation'),
    ), categorySubject('Professional Practice',
      syllabus('Medical ethics', 75, 'moderate', 'Confidentiality', 'Capacity', 'Shared decision-making', 'Professional boundaries'),
      syllabus('Patient safety', 80, 'moderate', 'Hand hygiene', 'Patient identification', 'Medication reconciliation', 'Adverse event reporting'),
    )),
  ],
  'State Govt': [
    categoryStage('written', 'Written', stateStudies, arithmetic, categorySubject('Public Institutions',
      syllabus('Local administration', 8, 'foundation', 'Panchayat functions', 'Municipal services', 'District departments', 'Service delivery centres'),
      syllabus('Citizen services', 7, 'foundation', 'Right to Information requests', 'Public grievance filing', 'District welfare offices', 'Online certificates'),
    )),
    categoryStage('skill', 'Skill or Typing Test', computers, categorySubject('Clerical Practice',
      syllabus('Timed typing', 25, 'moderate', 'English passage transcription', 'Regional-language keyboard layout', 'Error-rate tracking', 'Timed numeric entry'),
      syllabus('Office records', 25, 'moderate', 'File indexing', 'Drafting official letters', 'Register maintenance', 'Spreadsheet sorting and filtering'),
    )),
  ],
};

const neetStages = [
  categoryStage('entrance', 'NEET', categorySubject('Physics',
    syllabus('Mechanics and heat', 15, 'moderate', 'Newton’s laws', 'Rotational motion', 'Gravitation', 'Thermodynamics'),
    syllabus('Electricity and optics', 15, 'moderate', 'Electrostatics', 'Current electricity', 'Ray optics', 'Wave optics'),
  ), categorySubject('Chemistry',
    syllabus('Physical and inorganic chemistry', 15, 'moderate', 'Chemical equilibrium', 'Electrochemistry', 'Chemical bonding', 'Coordination compounds'),
    syllabus('Organic chemistry', 15, 'advanced', 'Isomerism', 'Hydrocarbons', 'Carbonyl compounds', 'Amines'),
  ), categorySubject('Biology',
    syllabus('Plant biology and genetics', 20, 'moderate', 'Photosynthesis', 'Plant growth regulators', 'Mendelian inheritance', 'Molecular basis of inheritance'),
    syllabus('Human biology and ecology', 20, 'moderate', 'Neural control', 'Endocrine regulation', 'Human reproduction', 'Ecosystem energy flow'),
  )),
  categoryStage('admission', 'Counselling & Admission', categorySubject('Seat Allocation',
    syllabus('Counselling registration', 25, 'foundation', 'NEET scorecard', 'All India and state quota portals', 'Registration windows', 'Security deposit'),
    syllabus('Preference and allotment', 25, 'moderate', 'Seat matrix', 'College choice order', 'Choice locking', 'Allotment and upgrade options'),
  ), categorySubject('Admission Records',
    syllabus('Document checklist', 25, 'foundation', 'Class 10 birth date proof', 'Class 12 marksheet', 'Medical fitness certificate', 'Category or domicile proof'),
    syllabus('Reporting and enrolment', 25, 'foundation', 'Allotment letter', 'Original document verification', 'Admission fee receipt', 'Reporting deadline'),
  )),
];

export const categorySyllabus: Record<string, string[]> = Object.fromEntries(
  Object.entries(categoryMaps).map(([category, stages]) => [
    category, [...new Set(stages.flatMap(({ subjects }) =>
      subjects.flatMap(({ topics }) => topics.flatMap(({ items }) => items))))],
  ]),
);

const categoryPaperArchives: Record<string, { label: string; url: string }> = {
  Defence: { label: 'UPSC NDA and CDS paper archive', url: 'https://cms.upsc.gov.in/archived-exam-documents/question-papers/' },
  Teaching: { label: 'CTET paper archive', url: 'https://ctet.nic.in/archive/' },
  PSU: { label: 'GATE engineering paper archive', url: 'https://gate2025.iitr.ac.in/download.html' },
};

const genericItems = [
  'Current affairs and government schemes', 'Logical reasoning and numerical ability',
  'Post-specific subject knowledge', 'Official notification syllabus and selection requirements',
];

export function buildRoadmapForJob(job: Job): ExamRoadmap {
  return roadmapForExamId(examIdFor(job)) ?? buildCustomRoadmap(job);
}

const stageAliases: [id: string, pattern: RegExp][] = [
  ['verification', /\b(?:verification|document(?:s)? check|dv)\b/i],
  ['physical', /\b(?:physical|pet|pst|pmt)\b/i],
  ['admission', /\b(?:counsell?ing|admission|seat allotment)\b/i],
  ['entrance', /\bneet\b/i],
  ['prelim', /\bprelim(?:s|inary|inaries)?\b/i],
  ['main', /\bmains?\b/i],
  ['tier-2', /\btier[\s-]*(?:ii|2)\b/i],
  ['tier-1', /\btier[\s-]*(?:i|1)\b/i],
  ['cbt-2', /\b(?:cbt[\s-]*(?:stage[\s-]*)?2|second cbt)\b/i],
  ['cbt-1', /\b(?:cbt[\s-]*(?:stage[\s-]*)?1|first cbt)\b/i],
  ['paper-2', /\bpaper[\s-]*(?:ii|2)\b/i],
  ['paper-1', /\bpaper[\s-]*(?:i|1)\b/i],
  ['interview', /\b(?:interview|personality test|clinical assessment|ssb)\b/i],
  ['discussion', /\b(?:group discussion|gd)\b/i],
  ['skill', /\b(?:skill|typing|aptitude test|cbat|trade test)\b/i],
  ['written', /\b(?:written|cbt|computer[\s-]+based|online|exam(?:ination)?|test)\b/i],
];

const academicStages = new Set(['written', 'prelim', 'main', 'tier-1', 'tier-2', 'cbt-1', 'cbt-2', 'paper-1', 'paper-2', 'entrance']);

function buildCustomRoadmap(job: Job): ExamRoadmap {
  const title = slug(job.title);
  const isNeet = /(?:^|-)neet(?:-|$)/.test(title) && !/(?:^|-)neet-(?:pg|mds|ss)(?:-|$)/.test(title);
  const map = isNeet ? neetStages : Object.hasOwn(categoryMaps, job.category) ? categoryMaps[job.category] : [];
  const academic = map.filter(({ id }) => academicStages.has(id));
  const archive = Object.hasOwn(categoryPaperArchives, job.category) ? categoryPaperArchives[job.category] : undefined;
  const selection = [...new Set(job.selectionProcess?.map(name => name.trim()).filter(Boolean))];
  const sources = selection.length ? selection.map(name => {
    const kind = stageAliases.find(([, pattern]) => pattern.test(name))?.[0];
    const match = map.find(entry => slug(entry.name) === slug(name)) ?? map.find(entry => entry.id === kind);
    if (kind === 'verification') return { ...verificationStage, name };
    if (kind === 'physical' && !match) return categoryStage('physical', name, fitness);
    if (selection.length === 1 && (!kind || kind === 'written') && academic.length > 1) {
      return categoryStage(academic[0].id, name, ...new Set(academic.flatMap(entry => entry.subjects)));
    }
    const source = match ?? ((!kind || kind === 'written') ? academic[0] : undefined);
    return source ? { ...source, name } : categoryStage(kind ?? 'selection', name);
  }) : map.length ? map : [
    categoryStage('prelim', 'Preliminary'), categoryStage('main', 'Main'), categoryStage('interview', 'Interview'),
  ];
  const stageCounts = new Map<string, number>();

  return {
    name: job.title,
    noticeQuery: job.title,
    stages: sources.map(({ id, name, subjects }) => {
      const occurrence = (stageCounts.get(id) ?? 0) + 1;
      stageCounts.set(id, occurrence);
      const stageId = `fallback:${id}:${occurrence}`;
      if (!subjects.length) {
        const entry = { ...topic(`${job.title} ${name}`, name, genericItems), id: 'general' };
        return { id: stageId, name, subjects: [subject(job.category || 'General', [entry])] };
      }
      return { id: stageId, name, subjects: subjects.map(({ name: subjectName, topics }) =>
        subject(subjectName, topics.map(({ name: topicName, items, weightage, difficulty }) => {
          const entry = topic(`${job.title} ${name} ${subjectName}`, topicName, items, weightage, difficulty);
          if (archive) entry.pyqLinks.push(archive);
          return entry;
        })),
      ) };
    }),
  };
}

const slug = (value: string) => value.normalize('NFKC').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

type FlagshipStage = [
  stageName: string, subjectName: string, topicName: string, weightage: number,
  difficulty: CategoryTopic['difficulty'], syllabusItems: string[],
];

function flagship(name: string, category: string, aliases: string[], entries: FlagshipStage[]): ExamRoadmap {
  return {
    id: slug(name), name, category, aliases, noticeQuery: name,
    stages: entries.map(([stageName, subjectName, topicName, weightage, difficulty, syllabusItems]) =>
      stage(stageName, [subject(subjectName, [topic(name, topicName, syllabusItems, weightage, difficulty)])]),
    ),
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

export function stepperFor(plan: StudyPlan, nodes: GraphNode[], { includeScheduledPractice = false } = {}): StepperStep[] {
  const steps: StepperStep[] = nodes.map(node => ({ ...node, kind: 'stage' }));
  const phases = plan.phases.filter(phase =>
    (includeScheduledPractice || phase.stageNames.length === 0) && ['pyq', 'mocks', 'revision'].includes(phase.id));
  if (phases.length) steps.push({ id: 'practice', name: 'Practice', kind: 'practice', phases });
  return steps;
}

export function graphNodesFor(roadmap: ExamRoadmap, examId: string): GraphNode[] {
  return roadmap.stages.map((stage, index) => ({
    id: stage.id ? itemIdFor(examId, stage.id) : itemIdFor(examId, stage.name, String(index)),
    name: stage.name,
    topics: stage.subjects.flatMap(subject => subject.topics.map(topic => {
      const path = [stage.id ?? stage.name, subject.name, topic.id ?? topic.name];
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
  return roadmap.stages.flatMap(({ id, name: stageName, subjects }) =>
    subjects.flatMap(({ name: subjectName, topics }) =>
      topics.map(topic => ({
        topic, stageName, path: [id ?? stageName, subjectName, topic.id ?? topic.name],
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
  const roadmap = buildRoadmapForJob(job);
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

export function migrateProgress(roadmap: ExamRoadmap, examId: string, progress: ProgressMap): ProgressMap {
  const saved = progress[examId];
  if (!saved || !roadmap.stages.some(stage => stage.id)) return progress;

  const candidates = new Map<string, { id: string; stageName: string }[]>();
  const currentIds = new Set<string>();
  for (const { topic, stageName, path } of roadmapTopics(roadmap)) {
    for (const label of topic.syllabusItems) {
      const id = itemIdFor(...path, label);
      const key = itemIdFor(path[1], path[2], label);
      currentIds.add(id);
      const matches = candidates.get(key) ?? [];
      matches.push({ id, stageName });
      candidates.set(key, matches);
    }
  }

  let migrated: Record<string, boolean> | undefined;
  for (const [oldId, checked] of Object.entries(saved)) {
    if (currentIds.has(oldId)) continue;
    let oldPath: unknown;
    try {
      oldPath = JSON.parse(oldId);
    } catch {
      continue;
    }
    if (!Array.isArray(oldPath) || oldPath.length !== 4 || !oldPath.every(part => typeof part === 'string')) continue;
    const [stageName, subjectName, topicName, label] = oldPath;
    const matches = candidates.get(itemIdFor(subjectName, topicName, label))
      ?? (topicName === stageName ? candidates.get(itemIdFor(subjectName, 'general', label)) : undefined);
    const target = matches?.find(match => match.stageName === stageName)
      ?? (matches?.length === 1 ? matches[0] : undefined);
    if (!target) continue;

    migrated ??= { ...saved };
    delete migrated[oldId];
    if (!Object.hasOwn(saved, target.id)) migrated[target.id] = checked || migrated[target.id] === true;
  }
  return migrated ? { ...progress, [examId]: migrated } : progress;
}

export function readiness(plan: StudyPlan, roadmap: ExamRoadmap, progress: ProgressMap) {
  const itemsByTopic = new Map(roadmapTopics(roadmap).map(({ topic, path }) =>
    [itemIdFor(...path), topic.syllabusItems.map(item => itemIdFor(...path, item))],
  ));
  const completed = migrateProgress(roadmap, plan.examId, progress)[plan.examId];
  return plan.phases.map(phase => {
    const items = phase.topicIds.flatMap(id => itemsByTopic.get(id) ?? []);
    const done = items.filter(id => completed?.[id] === true).length;
    return { phaseId: phase.id, done, total: items.length };
  });
}
