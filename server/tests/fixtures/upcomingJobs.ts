import type { JobPosting } from '../../types.js';

export function upcomingJob(id: string, fields: Partial<JobPosting> = {}): JobPosting {
  return {
    id, title: 'Civil Services Examination 2027', organization: 'UPSC', shortName: 'UPSC',
    level: 'national', state: 'All India', category: 'UPSC', status: 'upcoming',
    vacancies: 125, qualification: ['Graduate'], minAge: 21, maxAge: 32,
    feeGeneral: '', feeReserved: '', startDate: '2027-01-15', lastDate: '2027-01-31',
    examCenters: [], postingLocations: [], applyUrl: 'https://upsconline.nic.in/examinations/civil-services',
    notificationUrl: 'https://www.upsc.gov.in/notices/cse.pdf', sourcePortal: 'UPSC Official',
    sourceUrl: 'https://www.upsc.gov.in/notices/cse.pdf', officialSourceId: 'official-upsc',
    summary: 'UPSC published the Civil Services Examination notice.', selectionProcess: [],
    postedAt: '2026-11-25T00:00:00.000Z', ...fields,
  };
}
