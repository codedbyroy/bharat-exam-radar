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

function pyqYearsFor(exam: string, topicName: string) {
  return [2023, 2024].map(year => ({
    year,
    label: `Find ${topicName} questions`,
    url: `https://www.google.com/search?q=${encodeURIComponent(`${exam} ${topicName} ${year} previous year questions`)}`,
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


export type CategoryTopic = [
  name: string, weightage: number, difficulty: NonNullable<RoadmapTopic['difficulty']>, items: string[],
];
type CategorySubject = [name: string, topics: CategoryTopic[]];
type CategoryStage = [name: string, subjects: CategorySubject[]];

const arithmetic: CategorySubject = ['Quantitative Aptitude', [
  ['Arithmetic', 80, 'foundation', ['Percentages', 'Ratio and proportion', 'Profit and loss', 'Simple and compound interest']],
  ['Applied numeracy', 70, 'moderate', ['Time and work', 'Speed and distance', 'Mixtures and alligation', 'Weighted averages']],
]];
const reasoning: CategorySubject = ['Reasoning', [
  ['Logical reasoning', 75, 'moderate', ['Syllogisms', 'Statement and conclusion', 'Direction sense', 'Blood relations']],
  ['Patterns and puzzles', 65, 'moderate', ['Number series', 'Coding and decoding', 'Linear seating', 'Floor arrangements']],
]];
const english: CategorySubject = ['English', [
  ['Grammar', 70, 'foundation', ['Subject–verb agreement', 'Tenses', 'Articles and prepositions', 'Active and passive voice']],
  ['Comprehension', 65, 'moderate', ['Main idea', 'Inference', 'Vocabulary in context', 'Paragraph ordering']],
]];
const polity: CategorySubject = ['Indian Polity', [
  ['Constitutional foundations', 85, 'moderate', ['Preamble', 'Fundamental rights', 'Directive principles', 'Constitutional amendments']],
  ['Institutions', 80, 'moderate', ['Parliament', 'Union executive', 'Election Commission', 'Comptroller and Auditor General']],
]];
const dataAnalysis: CategorySubject = ['Data Interpretation', [
  ['Charts and tables', 80, 'moderate', ['Bar charts', 'Pie charts', 'Line graphs', 'Two-way tables']],
  ['Data sufficiency', 70, 'advanced', ['Missing values', 'Comparing growth rates', 'Caselet data', 'Independent and combined statements']],
]];
const computers: CategorySubject = ['Computer Skills', [
  ['Digital literacy', 65, 'foundation', ['File extensions', 'Operating systems', 'Email attachments', 'Phishing recognition']],
  ['Office tools', 60, 'foundation', ['Spreadsheet formulas', 'Cell references', 'Document formatting', 'Timed data entry']],
]];
const science: CategorySubject = ['General Science', [
  ['Physical science', 75, 'foundation', ['Newton’s laws', 'Ohm’s law', 'Acids and bases', 'Metals and non-metals']],
  ['Life science', 65, 'foundation', ['Cell structure', 'Human digestion', 'Photosynthesis', 'Heredity']],
]];
const stateStudies: CategorySubject = ['State Studies', [
  ['State geography and economy', 85, 'moderate', ['River basins', 'Agro-climatic zones', 'Major industries', 'State budget allocations']],
  ['State history and culture', 80, 'moderate', ['Regional dynasties', 'Freedom movement in the state', 'Folk arts', 'Tribal communities']],
]];
const administration: CategorySubject = ['Public Administration', [
  ['Local governance', 80, 'moderate', ['Gram Sabha', 'Municipal functions', 'State Finance Commission', 'District administration']],
  ['Accountability', 75, 'advanced', ['Right to Information', 'Social audits', 'Citizen charters', 'Grievance redressal']],
]];
const writing: CategorySubject = ['Descriptive Writing', [
  ['Essay writing', 80, 'advanced', ['Thesis statements', 'Outline planning', 'Evidence and examples', 'Counterarguments']],
  ['Answer writing', 75, 'advanced', ['Directive verbs', 'Timed introductions', 'Diagrams and tables', 'Concluding recommendations']],
]];
const fitness: CategorySubject = ['Physical Preparation', [
  ['Running practice', 80, 'moderate', ['Dynamic warm-up', 'Timed runs', 'Lap pacing', 'Recovery intervals']],
  ['Movement screening', 55, 'foundation', ['Standing broad jump technique', 'Balance drills', 'Mobility routine', 'Training log']],
]];
const publicHealth: CategorySubject = ['Community Health', [
  ['Epidemiology', 80, 'moderate', ['Incidence and prevalence', 'Sensitivity and specificity', 'Cohort studies', 'Outbreak investigation']],
  ['Preventive care', 75, 'moderate', ['Vaccine cold chain', 'Water sanitation', 'Health education', 'Disease surveillance']],
]];
const pedagogy: CategorySubject = ['Child Development and Pedagogy', [
  ['Development theories', 90, 'moderate', ['Piaget’s stages', 'Vygotsky’s scaffolding', 'Kohlberg’s moral development', 'Individual differences']],
  ['Inclusive learning', 85, 'moderate', ['Universal Design for Learning', 'Formative assessment', 'Differentiated instruction', 'Classroom accommodations']],
]];

const categoryMaps: Record<string, CategoryStage[]> = {
  UPSC: [
    ['Preliminary examination', [polity, arithmetic]],
    ['Main examination', [administration, writing]],
  ],
  SSC: [
    ['Tier I', [arithmetic, reasoning, english]],
    ['Tier II / Skill test', [dataAnalysis, computers, english]],
  ],
  Banking: [
    ['Preliminary examination', [arithmetic, reasoning, english]],
    ['Main examination', [dataAnalysis, ['Banking Awareness', [
      ['Banking operations', 85, 'moderate', ['Demand deposits', 'Priority sector lending', 'Non-performing assets', 'Know Your Customer']],
      ['Monetary policy and payments', 80, 'advanced', ['Repo rate', 'Cash reserve ratio', 'UPI settlement', 'NEFT and RTGS']],
    ]]]],
  ],
  Railways: [
    ['Computer based test', [arithmetic, science]],
    ['Second CBT / Aptitude test', [reasoning, dataAnalysis, computers]],
  ],
  Defence: [
    ['Written examination', [arithmetic, english, science]],
    ['Service selection / Physical test', [fitness, ['Interview and Assessment', [
      ['Group assessment', 75, 'moderate', ['Picture perception', 'Group discussion', 'Group planning', 'Individual narration']],
      ['Interview preparation', 70, 'advanced', ['Personal information questionnaire', 'Service roles', 'Current affairs briefing', 'Situational judgement']],
    ]]]],
  ],
  'State PSC': [
    ['Preliminary examination', [stateStudies, polity]],
    ['Main examination', [administration, writing]],
  ],
  Police: [
    ['Written examination', [stateStudies, reasoning, arithmetic]],
    ['Physical test / Interview', [fitness, ['Police and Public Safety', [
      ['Community policing', 65, 'foundation', ['Beat duties', 'Community liaison', 'Missing-person reporting', 'Public grievance handling']],
      ['Incident response', 70, 'moderate', ['First response priorities', 'Emergency communication', 'Witness identification', 'Incident documentation']],
    ]]]],
  ],
  Teaching: [
    ['Paper I / Primary', [pedagogy, ['Primary Teaching', [
      ['Early literacy', 80, 'moderate', ['Phonemic awareness', 'Decoding', 'Reading fluency', 'Story retelling']],
      ['Early mathematics', 80, 'moderate', ['Place value', 'Number lines', 'Fractions with manipulatives', 'Measurement activities']],
    ]]]],
    ['Paper II / Upper primary', [pedagogy, ['Subject Pedagogy', [
      ['Mathematics instruction', 85, 'moderate', ['Proportional reasoning', 'Algebraic misconceptions', 'Geometric construction', 'Interpreting graphs']],
      ['Science instruction', 80, 'moderate', ['Inquiry questions', 'Fair tests', 'Observation records', 'Assessment rubrics']],
    ]]]],
  ],
  PSU: [
    ['Aptitude screening', [arithmetic, reasoning, dataAnalysis]],
    ['Technical assessment / Interview', [['Engineering Fundamentals', [
      ['Engineering mathematics', 80, 'advanced', ['Matrix rank', 'Eigenvalues', 'Differential equations', 'Probability distributions']],
      ['Measurement and quality', 70, 'moderate', ['Instrument calibration', 'Measurement uncertainty', 'Control charts', 'Root cause analysis']],
    ]], ['Project and Operations', [
      ['Project planning', 65, 'moderate', ['Critical path', 'Resource scheduling', 'Cost variance', 'Risk register']],
      ['Workplace safety', 60, 'foundation', ['Hazard identification', 'Hierarchy of controls', 'Permit-to-work systems', 'Incident reporting']],
    ]]]],
  ],
  Judiciary: [
    ['Preliminary examination', [polity, ['Substantive Law', [
      ['Contracts', 85, 'moderate', ['Offer and acceptance', 'Consideration', 'Free consent', 'Breach and remedies']],
      ['Criminal law', 85, 'advanced', ['Elements of offences', 'General exceptions', 'Abetment', 'Offences against property']],
    ]]]],
    ['Main examination', [['Procedure and Evidence', [
      ['Civil procedure', 90, 'advanced', ['Jurisdiction', 'Pleadings', 'Interim orders', 'Execution of decrees']],
      ['Evidence', 90, 'advanced', ['Relevance', 'Burden of proof', 'Witness examination', 'Electronic records']],
    ]], ['Legal Writing', [
      ['Judgment writing', 85, 'advanced', ['Framing issues', 'Recording findings', 'Evaluating testimony', 'Drafting operative orders']],
      ['Legal language', 70, 'moderate', ['Statutory interpretation', 'Legal vocabulary', 'Precis writing', 'Translation of legal passages']],
    ]]]],
  ],
  Medical: [
    ['Written examination', [publicHealth, ['Clinical Sciences', [
      ['Internal medicine', 85, 'advanced', ['Anaemia classification', 'Diabetes diagnosis', 'Asthma assessment', 'Hypertension evaluation']],
      ['Maternal and child health', 80, 'advanced', ['Antenatal screening', 'Growth monitoring', 'Newborn assessment', 'Childhood nutrition']],
    ]]]],
    ['Clinical assessment / Interview', [['Clinical Skills', [
      ['Patient assessment', 90, 'advanced', ['Presenting complaint', 'Medication history', 'Vital signs', 'Differential diagnosis']],
      ['Clinical communication', 75, 'moderate', ['Structured handover', 'Informed consent', 'Discharge counselling', 'Clinical documentation']],
    ]], ['Professional Practice', [
      ['Medical ethics', 75, 'moderate', ['Confidentiality', 'Capacity', 'Shared decision-making', 'Professional boundaries']],
      ['Patient safety', 80, 'moderate', ['Hand hygiene', 'Patient identification', 'Medication reconciliation', 'Adverse event reporting']],
    ]]]],
  ],
  'State Govt': [
    ['Written examination', [stateStudies, arithmetic, reasoning]],
    ['Skill test / Interview', [computers, administration, english]],
  ],
};

const categoryPaperArchives: Record<string, { label: string; url: string }> = {
  Defence: { label: 'UPSC NDA and CDS paper archive', url: 'https://cms.upsc.gov.in/archived-exam-documents/question-papers/' },
  Teaching: { label: 'CTET paper archive', url: 'https://ctet.nic.in/archive/' },
  PSU: { label: 'GATE engineering paper archive', url: 'https://gate2025.iitr.ac.in/download.html' },
  Medical: { label: 'UPSC Combined Medical Services paper archive', url: 'https://cms.upsc.gov.in/archived-exam-documents/question-papers/' },
};

const verificationSubjects: CategorySubject[] = [
  ['Eligibility', [
    ['Educational records', 65, 'foundation', ['Degree certificates', 'Marksheets', 'Equivalence certificates', 'Professional registration']],
    ['Identity and residency', 60, 'foundation', ['Photo identification', 'Birth date proof', 'Domicile certificate', 'Name discrepancy records']],
  ]],
  ['Application Records', [
    ['Application review', 55, 'foundation', ['Submitted application', 'Admit card', 'Fee receipt', 'Post preference']],
    ['Claim verification', 50, 'foundation', ['Category certificate', 'Disability certificate', 'Experience letters', 'Employer clearance']],
  ]],
];

export function buildRoadmapForJob(job: Job): ExamRoadmap {
  return roadmapForExamId(examIdFor(job)) ?? buildCustomRoadmap(job);
}

function buildCustomRoadmap(job: Job): ExamRoadmap {
  const query = [job.title, job.organization, job.category].filter(Boolean).join(' ');
  const mapped = Object.hasOwn(categoryMaps, job.category) ? categoryMaps[job.category] : categoryMaps['State Govt'];
  const selection = [...new Set(job.selectionProcess?.map(name => name.trim()).filter(Boolean))];
  const archive = Object.hasOwn(categoryPaperArchives, job.category) ? categoryPaperArchives[job.category] : undefined;
  const stages: CategoryStage[] = selection.length === 1
    ? [[selection[0], mapped.flatMap(([, subjects]) => subjects)]]
    : selection.length
      ? selection.map((name, index) => [name, /document verification/i.test(name)
          ? verificationSubjects
          : /(?:physical|\bpet\b|\bpst\b)/i.test(name)
            ? [fitness, ...mapped[Math.min(index, mapped.length - 1)][1].filter(entry => entry !== fitness).slice(0, 2)]
            : mapped[Math.min(index, mapped.length - 1)][1]])
      : mapped;
  return {
    name: job.title,
    noticeQuery: job.title,
    stages: stages.map(([name, subjects]) => stage(name, [...new Set(subjects)].map(([label, topics]) =>
      subject(label, topics.map(([title, weight, difficulty, items]) => {
        const entry = topic(query, title, items, weight, difficulty);
        if (archive) entry.pyqLinks.push(archive);
        return entry;
      })),
    ))),
  };
}

const slug = (value: string) => value.normalize('NFKC').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

type FlagshipStage = [
  stageName: string, subjectName: string, topicName: string, weightage: number,
  difficulty: CategoryTopic[2], syllabusItems: string[],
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
