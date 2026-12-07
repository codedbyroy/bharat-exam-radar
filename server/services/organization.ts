const organizations: [organization: string, shortName: string, aliases: RegExp][] = [
  ['Institute of Banking Personnel Selection', 'IBPS', /\b(?:ibps|institute of banking personnel selection)\b/i],
  ['State Bank of India', 'SBI', /\b(?:sbi|state bank of india)\b/i],
  ['Reserve Bank of India', 'RBI', /\b(?:rbi|reserve bank of india)\b/i],
  ['National Bank for Agriculture and Rural Development', 'NABARD', /\b(?:nabard|national bank for agriculture and rural development)\b/i],
  ['Small Industries Development Bank of India', 'SIDBI', /\b(?:sidbi|small industries development bank of india)\b/i],
  ['Securities and Exchange Board of India', 'SEBI', /\b(?:sebi|securities and exchange board of india)\b/i],
  ['Insurance Regulatory and Development Authority of India', 'IRDAI', /\b(?:irdai|insurance regulatory and development authority of india)\b/i],
  ['Life Insurance Corporation of India', 'LIC', /\b(?:lic|life insurance corporation(?: of india)?)\b/i],
  ['National Insurance Company Limited', 'NICL', /\b(?:nicl|national insurance company(?: limited)?)\b/i],
  ['New India Assurance Company Limited', 'NIACL', /\b(?:niacl|new india assurance(?: company)?(?: limited)?)\b/i],
  ['United India Insurance Company Limited', 'UIIC', /\b(?:uiic|united india insurance(?: company)?(?: limited)?)\b/i],
  ['Oriental Insurance Company Limited', 'OICL', /\b(?:oicl|oriental insurance company(?: limited)?)\b/i],
  ['India Post Payments Bank', 'IPPB', /\b(?:ippb|india post payments bank)\b/i],
  ['National Bank for Financing Infrastructure and Development', 'NaBFID', /\b(?:nabfid|national bank for financing infrastructure and development)\b/i],
  ['Punjab National Bank', 'PNB', /\b(?:pnb|punjab national bank)\b/i],
  ['Canara Bank', 'Canara Bank', /\b(?:canara(?: bank)?)\b/i],
  ['Bank of Baroda', 'BOB', /\b(?:bob|bank of baroda)\b/i],
  ['Indian Bank', 'Indian Bank', /\bindian bank\b/i],
  ['Central Bank of India', 'Central Bank', /\bcentral bank(?: of india)?\b/i],
  ['Union Public Service Commission', 'UPSC', /\b(?:upsc|union public service commission|nda|national defence academy|cds|combined defence services|ias)\b/i],
  ['Staff Selection Commission', 'SSC', /\b(?:ssc|staff selection commission)\b/i],
  ['Bihar Staff Selection Commission', 'BSSC', /\b(?:bssc|bihar staff selection commission)\b/i],
  ['Railway Recruitment Board', 'RRB', /\b(?:rrb|railway recruitment boards?)\b/i],
  ['Railway Recruitment Cell', 'RRC', /\b(?:rrc|railway recruitment cells?)\b/i],
  ['Indian Railways', 'Indian Railways', /\b(?:indian railways?|railways?)\b/i],
  ['Border Security Force', 'BSF', /\b(?:bsf|border security force)\b/i],
  ['Central Reserve Police Force', 'CRPF', /\b(?:crpf|central reserve police force)\b/i],
  ['Central Industrial Security Force', 'CISF', /\b(?:cisf|central industrial security force)\b/i],
  ['Indo-Tibetan Border Police', 'ITBP', /\b(?:itbp|indo[- ]tibetan border police)\b/i],
  ['Sashastra Seema Bal', 'SSB', /\b(?:ssb|sashastra seema bal)\b/i],
  ['Assam Rifles', 'Assam Rifles', /\bassam rifles\b/i],
  ['Indian Coast Guard', 'ICG', /\b(?:icg|(?:indian )?coast guard)\b/i],
  ['Indian Army', 'Indian Army', /\b(?:indian )?army\b/i],
  ['Indian Navy', 'Indian Navy', /\b(?:indian )?navy\b/i],
  ['Indian Air Force', 'IAF', /\b(?:iaf|(?:indian )?air force|afcat|agniveervayu)\b/i],
  ['Indian Armed Forces', 'Agniveer', /\bagniveer\b/i],
  ['Intelligence Bureau', 'IB', /\b(?:ib|intelligence bureau)\b/i],
  ['Central Bureau of Investigation', 'CBI', /\b(?:cbi|central bureau of investigation)\b/i],
  ['National Investigation Agency', 'NIA', /\b(?:nia|national investigation agency)\b/i],
  ['Central Selection Board of Constable', 'CSBC', /\b(?:csbc|central selection board of constable)\b/i],
  ['Bihar Police Subordinate Services Commission', 'BPSSC', /\b(?:bpssc|bihar police subordinate services commission)\b/i],
  ['State Level Police Recruitment Board', 'SLPRB', /\b(?:slprb|state level police recruitment board)\b/i],
  ['Supreme Court of India', 'Supreme Court', /\bsupreme court(?: of india)?\b/i],
  ['District Legal Services Authority', 'DLSA', /\b(?:dlsa|district legal services authority)\b/i],
  ['Kendriya Vidyalaya Sangathan', 'KVS', /\b(?:kvs|kendriya vidyalaya sangathan)\b/i],
  ['Navodaya Vidyalaya Samiti', 'NVS', /\b(?:nvs|navodaya vidyalaya samiti)\b/i],
  ['Delhi Subordinate Services Selection Board', 'DSSSB', /\b(?:dsssb|delhi subordinate services selection board)\b/i],
  ['National Testing Agency', 'NTA', /\b(?:nta|national testing agency)\b/i],
  ['University Grants Commission', 'UGC', /\b(?:ugc|university grants commission)\b/i],
  ['Eklavya Model Residential Schools', 'EMRS', /\b(?:emrs|eklavya model residential schools?)\b/i],
  ['Central University of Rajasthan', 'CURAJ', /\b(?:curaj|central university of rajasthan)\b/i],
  ['Central University', 'Central University', /\bcentral universit(?:y|ies)\b/i],
  ['Bihar Public Service Commission', 'BPSC', /\b(?:bpsc|bihar public service commission)\b/i],
  ['Uttar Pradesh Public Service Commission', 'UPPSC', /\b(?:uppsc|uttar pradesh public service commission)\b/i],
  ['Uttar Pradesh Education Service Selection Commission', 'UPESSC', /\b(?:upessc|uttar pradesh education services? selection commission)\b/i],
  ['Madhya Pradesh Public Service Commission', 'MPPSC', /\b(?:mppsc|madhya pradesh public service commission)\b/i],
  ['Rajasthan Public Service Commission', 'RPSC', /\b(?:rpsc|rajasthan public service commission)\b/i],
  ['Maharashtra Public Service Commission', 'MPSC', /\b(?:mpsc|maharashtra public service commission)\b/i],
  ['Tamil Nadu Public Service Commission', 'TNPSC', /\b(?:tnpsc|tamil nadu public service commission)\b/i],
  ['Karnataka Public Service Commission', 'KPSC', /\b(?:kpsc|karnataka public service commission)\b/i],
  ['West Bengal Public Service Commission', 'WBPSC', /\b(?:wbpsc|west bengal public service commission)\b/i],
  ['Odisha Public Service Commission', 'OPSC', /\b(?:opsc|odisha public service commission)\b/i],
  ['Gujarat Public Service Commission', 'GPSC', /\b(?:gpsc|gujarat public service commission)\b/i],
  ['Jharkhand Public Service Commission', 'JPSC', /\b(?:jpsc|jharkhand public service commission)\b/i],
  ['Haryana Public Service Commission', 'HPSC', /\b(?:hpsc|haryana public service commission)\b/i],
  ['Punjab Public Service Commission', 'PPSC', /\b(?:ppsc|punjab public service commission)\b/i],
  ['Telangana Public Service Commission', 'TSPSC', /\b(?:tspsc|tgspsc|tgpsc|telangana(?: state)? public service commission)\b/i],
  ['Andhra Pradesh Public Service Commission', 'APPSC', /\b(?:appsc|andhra pradesh public service commission)\b/i],
  ['Assam Public Service Commission', 'APSC', /\b(?:apsc|assam public service commission)\b/i],
  ['All India Institute of Medical Sciences', 'AIIMS', /\b(?:aiims|all india institute of medical sciences)\b/i],
  ['Jawaharlal Institute of Postgraduate Medical Education and Research', 'JIPMER', /\b(?:jipmer|jawaharlal institute of postgraduate medical education and research)\b/i],
  ['Postgraduate Institute of Medical Education and Research', 'PGIMER', /\b(?:pgimer|postgraduate institute of medical education and research)\b/i],
  ['Employees’ State Insurance Corporation', 'ESIC', /\b(?:esic|employees[’']? state insurance corporation)\b/i],
  ['State Health Society Bihar', 'SHSB', /\b(?:shsb|state health society bihar)\b/i],
  ['National Board of Examinations in Medical Sciences', 'NBEMS', /\b(?:nbems|national board of examinations in medical sciences)\b/i],
  ['National Health Mission', 'NHM', /\b(?:nhm|national health mission)\b/i],
  ['Government Medical College and Hospital', 'GMCH', /\b(?:gmch|government medical college and hospital)\b/i],
  ['Homi Bhabha Cancer Hospital', 'HBCH', /\b(?:hbch|homi bhabha cancer hospital)\b/i],
  ['Indian Space Research Organisation', 'ISRO', /\b(?:isro|indian space research organi[sz]ation)\b/i],
  ['Defence Research and Development Organisation', 'DRDO', /\b(?:drdo|defen[cs]e research and development organi[sz]ation)\b/i],
  ['Bhabha Atomic Research Centre', 'BARC', /\b(?:barc|bhabha atomic research cent(?:re|er))\b/i],
  ['Council of Scientific and Industrial Research', 'CSIR', /\b(?:csir|council of scientific and industrial research)\b/i],
  ['NTPC Limited', 'NTPC', /\b(?:ntpc|national thermal power corporation)\b/i],
  ['Oil and Natural Gas Corporation', 'ONGC', /\b(?:ongc|oil and natural gas corporation)\b/i],
  ['Bharat Heavy Electricals Limited', 'BHEL', /\b(?:bhel|bharat heavy electricals limited)\b/i],
  ['Steel Authority of India Limited', 'SAIL', /\b(?:sail|steel authority of india(?: limited)?)\b/i],
  ['Indian Oil Corporation Limited', 'IOCL', /\b(?:iocl|indian oil corporation(?: limited)?)\b/i],
  ['Hindustan Petroleum Corporation Limited', 'HPCL', /\b(?:hpcl|hindustan petroleum corporation(?: limited)?)\b/i],
  ['Bharat Petroleum Corporation Limited', 'BPCL', /\b(?:bpcl|bharat petroleum corporation(?: limited)?)\b/i],
  ['GAIL (India) Limited', 'GAIL', /\b(?:gail|gas authority of india)\b/i],
  ['Power Grid Corporation of India Limited', 'POWERGRID', /\b(?:pgcil|powergrid|power grid corporation of india(?: limited)?)\b/i],
  ['Coal India Limited', 'CIL', /\b(?:cil|coal india(?: limited)?)\b/i],
  ['Rashtriya Chemicals and Fertilizers Limited', 'RCF', /\b(?:rcf|rashtriya chemicals and fertili[sz]ers(?: limited)?)\b/i],
  ['NLC India Limited', 'NLC', /\b(?:nlc|neyveli lignite corporation)\b/i],
  ['Indian Farmers Fertiliser Cooperative Limited', 'IFFCO', /\b(?:iffco|indian farmers fertili[sz]er cooperative(?: limited)?)\b/i],
  ['Krishak Bharati Cooperative Limited', 'KRIBHCO', /\b(?:kribhco|krishak bharati cooperative(?: limited)?)\b/i],
  ['Bharat Electronics Limited', 'BEL', /\b(?:bel|bharat electronics(?: limited)?)\b/i],
  ['Hindustan Aeronautics Limited', 'HAL', /\b(?:hal|hindustan aeronautics(?: limited)?)\b/i],
  ['Nuclear Power Corporation of India Limited', 'NPCIL', /\b(?:npcil|nuclear power corporation of india(?: limited)?)\b/i],
  ['NHPC Limited', 'NHPC', /\b(?:nhpc|national hydroelectric power corporation)\b/i],
  ['SJVN Limited', 'SJVN', /\b(?:sjvn|satluj jal vidyut nigam)\b/i],
  ['THDC India Limited', 'THDC', /\b(?:thdc|tehri hydro development corporation)\b/i],
  ['NMDC Limited', 'NMDC', /\b(?:nmdc|national mineral development corporation)\b/i],
  ['MOIL Limited', 'MOIL', /\b(?:moil|manganese ore india)\b/i],
  ['NBCC (India) Limited', 'NBCC', /\b(?:nbcc|national buildings construction corporation)\b/i],
  ['Engineers India Limited', 'EIL', /\b(?:eil|engineers india limited)\b/i],
  ['RITES Limited', 'RITES', /\b(?:rites|rail india technical and economic service)\b/i],
  ['Ircon International Limited', 'IRCON', /\b(?:ircon|indian railway construction company)\b/i],
  ['Airports Authority of India', 'AAI', /\b(?:aai|airports authority of india)\b/i],
  ['Biotechnology Research and Innovation Council', 'BRIC', /\b(?:bric|biotechnology research and innovation council)\b/i],
  ['Indian Institute of Technology', 'IIT', /\b(?:iit|indian institutes? of technology)\b/i],
  ['National Institute of Technology', 'NIT', /\b(?:nit|national institutes? of technology)\b/i],
  ['Indian Institute of Information Technology', 'IIIT', /\b(?:iiit|indian institutes? of information technology)\b/i],
  ['Central Govt', 'Central Govt', /\bcentral (?:govt|government)\b/i],
  ['State Govt', 'State Govt', /\bstate (?:govt|government)\b/i],
];

export const ORG_DICTIONARY = organizations.map(([organization, shortName, pattern]) => ({
  pattern, organization, shortName,
}));

function findOrganization(title: string): (typeof ORG_DICTIONARY)[number] | undefined {
  let best: { entry: (typeof ORG_DICTIONARY)[number]; index: number; length: number } | undefined;
  for (const entry of ORG_DICTIONARY) {
    const match = entry.pattern.exec(title);
    if (match && (!best || match.index < best.index || (match.index === best.index && match[0].length > best.length))) {
      best = { entry, index: match.index, length: match[0].length };
    }
  }
  return best?.entry;
}

export function extractOrganization(title: string): string {
  const highCourt = title.match(/^\s*((?:[\p{L}\p{M}'’-]+\s+)+?high\s+court)\b/iu)?.[1];
  return highCourt?.replace(/\s+/g, ' ') ?? findOrganization(title)?.organization ?? '';
}

export function shortNameFor(organization: string): string {
  const name = organization.replace(/\s+/g, ' ').trim();
  return ORG_DICTIONARY.find(entry => entry.organization.toLowerCase() === name.toLowerCase())?.shortName
    ?? findOrganization(name)?.shortName
    ?? organization;
}
