import { expect, it } from 'vitest';
import { extractOrganization, ORG_DICTIONARY, shortNameFor } from '../services/organization.js';

it('covers national and state recruiting organizations with case-insensitive word boundaries', () => {
  expect(ORG_DICTIONARY.length).toBeGreaterThanOrEqual(90);
  const aliases = 'ibps,sbi,rbi,nabard,sidbi,sebi,irdai,lic,nicl,niacl,uiic,oicl,ippb,nabfid,pnb,canara,bob,indian bank,central bank,upsc,ssc,staff selection commission,bssc,rrb,rrc,railway recruitment boards,bsf,crpf,cisf,itbp,ssb,assam rifles,coast guard,afcat,army,navy,air force,agniveer,ib,intelligence bureau,cbi,nia,kvs,nvs,dsssb,nta,ugc,emrs,bpsc,uppsc,upessc,mppsc,rpsc,mpsc,tnpsc,kpsc,wbpsc,opsc,gpsc,jpsc,hpsc,ppsc,tspsc,appsc,aiims,jipmer,pgimer,esic,isro,drdo,barc,csir,ntpc,ongc,bhel,sail,iocl,hpcl,bpcl,gail,powergrid,coal india,iit,nit,iiit,curaj,central university,supreme court'.split(',');
  for (const alias of aliases) {
    expect(extractOrganization(`Apply for (${alias.toUpperCase()}) notice`), alias).toBeTruthy();
  }
  expect(extractOrganization('Public eligibility for municipal engineering')).toBe('');
  expect(extractOrganization('xUPSC SBIx SSC1')).toBe('');
});

it.each(['Patna', 'Himachal Pradesh'])('extracts %s High Court as the organization', place => {
  expect(extractOrganization(`${place} High Court Assistant Recruitment 2026`)).toBe(`${place} High Court`);
});

it.each([
  ['ssc', 'Staff Selection Commission', 'SSC'],
  ['Bihar Staff Selection Commission', 'Bihar Staff Selection Commission', 'BSSC'],
  ['Railway Recruitment Boards', 'Railway Recruitment Board', 'RRB'],
  ['Central University of Rajasthan', 'Central University of Rajasthan', 'CURAJ'],
  ['AFCAT', 'Indian Air Force', 'IAF'],
  ['intelligence Bureau', 'Intelligence Bureau', 'IB'],
  ['Indian Institute of Information Technology', 'Indian Institute of Information Technology', 'IIIT'],
])('resolves %s to %s and its short name', (alias, organization, shortName) => {
  expect(extractOrganization(`Notice from ${alias}`)).toBe(organization);
  expect(shortNameFor(alias)).toBe(shortName);
  expect(shortNameFor(organization)).toBe(shortName);
});

it('preserves an unknown organization as its short name', () => {
  expect(shortNameFor('District Survey Office')).toBe('District Survey Office');
});
