import type { JobPosting, AspirantProfile, PortalStatus as ServerPortalStatus } from '../../server/types'
export type ApiJob = JobPosting & Pick<Job, 'startDate' | 'importantDates' | 'vacancyBreakdown' | 'fees' | 'salary' | 'advtNo' | 'applyMode' | 'officialSiteUrl' | 'isTrending' | 'trendingScore' | 'dateModified'>
export type ApiProfile = AspirantProfile
export type PortalStatus = ServerPortalStatus
export interface TrendingItem { title: string; url: string; views?: number }
export interface Kpis { activeJobs: number; closingThisWeek: number; totalVacancies: number; portalsLive: number }
export interface ApiMeta { trending?: TrendingItem[]; kpis?: Kpis; facets: Record<string, Record<string, number>>; states: string[]; examCenters: string[]; portalStatuses: PortalStatus[] }
export interface SyncResult { jobs: ApiJob[]; portalStatuses: PortalStatus[]; message?: string }
export type Level = 'All' | 'National' | 'State'
export interface Job { startDate?: string; stageOneHash?: string; enrichedAt?: string; examDate?: string; officialSiteUrl?: string; isTrending?: boolean; trendingScore?: number; dateModified?: string; isSample?: boolean; id: string | number; title: string; organization: string; level?: 'National' | 'State'; state?: string; category: string; categories?: string[]; vacancies?: number; qualification?: string[]; sourcePortal?: string; sourceUrl?: string; ageLimit?: string; minAge?: number; maxAge?: number; examCenters?: string[]; lastDate?: string; status?: JobPosting['status'] | (string & {}); publishedAt?: string; description?: string; importantDates?: { label: string; date: string }[]; vacancyBreakdown?: { label: string; value: string | number }[]; fees?: { label: string; value: string | number }[]; salary?: string; advtNo?: string; applyMode?: string; selectionProcess?: string[]; applyUrl?: string; notificationUrl?: string }
export interface Profile { homeState: string; preferredCenters: string[]; age: number | ''; qualification: string; targetExams: string[] }
export interface Portal { name: string; status?: string; lastSynced?: string; error?: string; fetchedCount?: number }
export interface Meta { trending?: TrendingItem[]; kpis?: Kpis; examCenters?: string[]; activeOpenings?: number; totalVacancies?: number; statesCovered?: number; portalsSynced?: number; portals?: Portal[] }
export interface Filters { hideExpired: boolean; search: string; level: Level; state: string; category: string; categories: string[]; includeNational: boolean; centers: string[]; qualification: string; age: string; status: string; sort: string; bookmarked: boolean }
export const emptyProfile: Profile = { homeState: '', preferredCenters: [], age: '', qualification: '', targetExams: [] }
export const defaultFilters: Filters = { hideExpired: true, search: '', level: 'All', state: '', category: '', categories: [], includeNational: true, centers: [], qualification: '', age: '', status: '', sort: 'Latest', bookmarked: false }
export const states = ['Andaman and Nicobar Islands','Andhra Pradesh','Arunachal Pradesh','Assam','Bihar','Chandigarh','Chhattisgarh','Dadra and Nagar Haveli and Daman and Diu','Delhi','Goa','Gujarat','Haryana','Himachal Pradesh','Jammu and Kashmir','Jharkhand','Karnataka','Kerala','Ladakh','Lakshadweep','Madhya Pradesh','Maharashtra','Manipur','Meghalaya','Mizoram','Nagaland','Odisha','Puducherry','Punjab','Rajasthan','Sikkim','Tamil Nadu','Telangana','Tripura','Uttar Pradesh','Uttarakhand','West Bengal']
export const categories = ['UPSC','SSC','Banking','Railways','Defence','State PSC','Police','Teaching','PSU','Judiciary','Medical','State Govt']
export const centers = ['Delhi NCR','Patna','Lucknow','Jaipur','Mumbai','Bengaluru','Chennai','Kolkata','Hyderabad','Bhopal','Chandigarh','Guwahati']
export const qualifications = ['10th','12th','Diploma','Graduate','Post-Graduate','B.Tech']
