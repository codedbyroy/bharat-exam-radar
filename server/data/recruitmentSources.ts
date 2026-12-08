import type { PortalStatus } from '../types.js';

export const officialSources = {
  upsc: { id: 'official-upsc', name: 'UPSC Official', url: 'https://www.upsc.gov.in/active-examinations/', hosts: ['upsc.gov.in', 'www.upsc.gov.in', 'cms.upsc.gov.in'] },
  ssc: { id: 'official-ssc', name: 'SSC Official', url: 'https://ssc.gov.in/home/notice-board', hosts: ['ssc.gov.in', 'www.ssc.gov.in'] },
  ibps: { id: 'official-ibps', name: 'IBPS Official', url: 'https://www.ibps.in/index.php/recruitment/', hosts: ['ibps.in', 'www.ibps.in'] },
  ncs: { id: 'official-ncs', name: 'National Career Service', url: 'https://ncs.gov.in/job-listing?isGovernmentJob=true', hosts: ['ncs.gov.in', 'www.ncs.gov.in'] },
  employmentNews: { id: 'official-employment-news', name: 'Employment News', url: 'https://employmentnews.gov.in/newemp/Home.aspx?job_highlight=6', hosts: ['employmentnews.gov.in', 'www.employmentnews.gov.in'] },
} as const;

export const recruitmentSources = [
  {id:'free-job-alert-rss',name:'FreeJobAlert RSS',url:'https://www.freejobalert.com/feed/'},
  {id:'free-job-alert',name:'FreeJobAlert',url:'https://www.freejobalert.com/latest-notifications/'},
  ...['bihar','up','maharashtra','delhi','rajasthan','mp'].map(state => ({id:`free-job-alert-${state}`,name:`FreeJobAlert ${state.toUpperCase()}`,url:`https://www.freejobalert.com/${state}-government-jobs/`})),
  {id:'free-job-alert-trending',name:'FreeJobAlert Trending',url:'https://user.freejobalert.com/assets/trending.json'},
  {id:'upsc',name:'UPSC Latest',url:'https://www.freejobalert.com/exams/upsc-jobs/'},
  {id:'indgovtjobs',name:'IndGovtJobs',url:'https://www.indgovtjobs.in/'},
  ...Object.values(officialSources).map(({ id, name, url }) => ({ id, name, url })),
];

export function getInitialPortalStatuses(): PortalStatus[] {
  return recruitmentSources.map(portal => ({ ...portal, status: 'cached', fetchedCount: 0, lastSyncedAt: '' }));
}
