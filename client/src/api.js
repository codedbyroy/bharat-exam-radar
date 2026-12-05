async function request(path, options) { const response = await fetch(`/api${path}`, { ...options, headers: { 'Content-Type': 'application/json', ...options?.headers } }); if (!response.ok)
    throw new Error(`${response.status} ${response.statusText}`); if (response.status === 204)
    return undefined; return response.json(); }
const json = (method, body) => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const mapJob = (j) => ({ ...j, level: j.level === 'national' ? 'National' : 'State', publishedAt: j.postedAt, description: j.summary });
const mapProfile = (p) => ({ homeState: p.homeState, preferredCenters: p.preferredCenters, age: p.age ?? '', qualification: p.qualification ?? '', targetExams: p.targetCategories });
const mapMeta = (m) => ({ portals: m.portalStatuses.map(p => ({ name: p.name, status: p.status, lastSynced: p.lastSyncedAt })), statesCovered: m.states.length, portalsSynced: m.portalStatuses.filter(p => p.status === 'ok').length });
export const api = {
    jobs: () => request('/jobs').then(jobs => jobs.map(mapJob)),
    meta: () => request('/meta').then(mapMeta),
    bookmarks: () => request('/bookmarks'),
    saveBookmark: (id) => request('/bookmarks', json('POST', { id })),
    removeBookmark: (id) => request(`/bookmarks/${encodeURIComponent(id)}`, json('DELETE')),
    profile: () => request('/profile').then(p => p ? mapProfile(p) : null),
    saveProfile: (profile) => request('/profile', json('PUT', { homeState: profile.homeState, preferredCenters: profile.preferredCenters, targetCategories: profile.targetExams, ...(profile.age === '' ? {} : { age: profile.age }), ...(profile.qualification ? { qualification: profile.qualification } : {}) })),
    sync: () => request('/sync', json('POST')),
};
