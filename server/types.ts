export const jobLevels = ['national', 'state'] as const;
export type JobLevel = typeof jobLevels[number];
export const examCategories = ['UPSC', 'SSC', 'Banking', 'Railways', 'Defence', 'State PSC', 'Police', 'Teaching', 'PSU', 'Judiciary', 'Medical', 'State Govt'] as const;
export type ExamCategory = typeof examCategories[number];
export type Qualification = '10th' | '12th' | 'Graduate' | 'Post-Graduate' | 'B.Tech' | 'Diploma';
export const jobStatuses = ['active', 'closing_soon', 'upcoming', 'admit_card', 'answer_key', 'result', 'syllabus', 'unverified', 'expired'] as const;
export type JobStatus = typeof jobStatuses[number];
export type ExamPhase = 'notification' | 'admit_card' | 'result' | 'answer_key' | 'syllabus' | 'other';
type OfficialFields = Partial<Pick<JobPosting, 'officialSiteUrl' | 'notificationUrl' | 'applyUrl' | 'startDate' | 'lastDate' | 'examDate' | 'postedAt'>>;
export interface JobPosting { id:string; title:string; organization:string; shortName:string; level:JobLevel; state:string; category:ExamCategory; vacancies:number; qualification:Qualification[]; minAge:number; maxAge:number; feeGeneral:string; feeReserved:string; startDate:string; lastDate:string; examDate?:string; examCenters:string[]; postingLocations:string[]; status:JobStatus; applyUrl:string; helperUrl?:string; officialSourceId?:string; officialFields?:OfficialFields & { officialSourceId:string }; officialSscFields?:OfficialFields; notificationUrl:string; sourcePortal:string; sourceUrl:string; summary:string; selectionProcess:string[]; postedAt:string; expectedMonth?:string; isNew?:boolean; isSample?:boolean; importantDates?:{label:string;date:string}[]; vacancyBreakdown?:{label:string;value:string}[]; fees?:{label:string;value:string}[]; salary?:string; advtNo?:string; applyMode?:string; officialSiteUrl?:string; dateModified?:string; enrichedAt?:string; enrichAttemptedAt?:string; stageOneHash?:string; isTrending?:boolean; trendingScore?:number; canonicalExamKey?:string; examPhase?:ExamPhase }

// A published posting with applications yet to open. expectedMonth, when set, is YYYY-MM.
export type UpcomingJobPosting = JobPosting & { status: 'upcoming' };
// A recurring preparation estimate, independent of published job postings.
export interface TentativeCalendarEntry {
  id: string;
  title: string;
  category: ExamCategory;
  status: 'tentative';
  expectedMonth: string;
  expectedVacancies: number | null;
  roadmapSlug: string;
}
export type UpcomingItem =
  | (UpcomingJobPosting & { kind: 'job'; expectedMonth: string; roadmapSlug?: string })
  | (TentativeCalendarEntry & { kind: 'calendar' });
export type UpcomingView = 'next3months' | 'annual';
export interface UpcomingResponse { view: UpcomingView; items: UpcomingItem[] }
export interface FilterQuery { q?:string; level?:string; state?:string; category?:string; categories?:ExamCategory[]; includeNational?:boolean; center?:string; qualification?:string; age?:number; status?:string; sort?:string; bookmarkedOnly?:boolean; bookmarks?:string[] }
export interface AspirantProfile { name:string; homeState:string; preferredCenters:string[]; age?:number; qualification?:Qualification; targetCategories:ExamCategory[] }
export interface PortalStatus { id:string; name:string; url:string; status:'ok'|'cached'|'error'; fetchedCount:number; lastSyncedAt:string; error?:string }

export interface TrendingItem { title:string; url:string; views?:number }
