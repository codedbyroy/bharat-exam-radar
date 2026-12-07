# Bharat Exam Radar — Backend / API / D1 Audit · Round 2

**Re-audit base:** `origin/main` @ **`d05a57a`** (`feat(roadmap): add PrepRoadmap component and curated exam roadmaps`)
**Previous round:** `eca54bc` → see `docs/BACKEND_AUDIT.md`
**Live deployment:** `https://bharat-exam-radar.leggeth069.workers.dev` (unchanged — still the round-1 build)
**Scope:** `server/*`, `worker/*`, D1 schema & migrations. No changes made to `client/*` or `scripts/sync-cf.ts`; no product code modified by this audit.

---

## 1. What actually changed since round 1

`git log eca54bc..d05a57a` is a single commit. Only three backend-relevant things changed:

| File | Change | Consequence |
|---|---|---|
| `server/services/aggregator.ts:19` | `+ {id:'indgovtjobs', name:'IndGovtJobs', url:'https://www.indgovtjobs.in/'}` | a 13th source |
| `server/services/aggregator.ts:186-188` | new `genericLabel`, `jobKeyword`, `hasJobSignal` | a new "strict ingestion gate" |
| `server/services/aggregator.ts:195-215` | new `portalName === 'IndGovtJobs'` branch | a second table parser |
| `server/services/aggregator.ts:247-248` | `organization` inference widened | partial org fix (F9) |
| `worker/index.ts:17` | same `indgovtjobs` line | duplicated registry kept in sync by hand |
| `.github/workflows/gate.yml` | new CI job → `scripts/gate.sh` | CI exists now |
| `README.md` | rewritten; D1 setup/migration section **deleted** | docs regression |

Everything else in the round-1 report is untouched: identity is still `sha256(url)`, `organization` still falls back to category labels, `level` is still sticky-national, the Worker still has no `DELETE`, no pagination, and one full-table read per request.

**Production is unaffected** — the deployment still serves 12 portals, 2,254 rows, 2,063 national (91.5%), and `sarkari-result` / `rojgar-result` still `HTTP 403`:

```json
"portalStatuses": [ … "sarkari-result":{"status":"error","error":"HTTP 403"} …, 12 entries, no indgovtjobs ]
"level": {"national": 2063, "state": 191}
```

## 2. Status of the round-1 findings

| Round-1 finding | Status at `d05a57a` |
|---|---|
| F1 no exam identity (`id = sha256(url)`) | **open** — `aggregator.ts:249` unchanged |
| F2 `jobKey` contains a category label | **open** — `aggregator.ts:348` unchanged |
| F3 lifecycle/phase conflated; `'expired'` outside the union | **open** — `types.ts:4`, `worker/index.ts:59` unchanged |
| F4 O(n²) grouping | **open** — 248 ms / 744 ms measured again at n=2,254 |
| F5 national stickiness | **open** — reproduced end-to-end below (N5) |
| F6 no pruning in the Worker | **open** — `grep -n DELETE worker/index.ts` → none |
| F9 `organization` = category label | **partial** — fixed for Banking/Medical/Police/Teaching/PSU only (N5) |
| F10 BSSC → national flip | **open** — reproduced (N5) |
| F11 state defaults to `All India` | **open** — `aggregator.ts:243` |
| F12 fabricated exam centres | **open** (live facets unchanged) |
| F13 truncated org fragments | **worse** — new prefix path emits post names (N5) |
| F15/F16 dead + single-origin sources | **partial** — +1 source, which parses nothing (N1); 2 × 403 remain |
| F17 junk ingestion | **partial** — exact-match only; variants still pass (N3) |
| F18/F19 URL safety, official sources unenrichable | **open** — and the new source is unenrichable too (N2) |
| F20–F27 D1 (pruning, full scan, write budget, indexes, status duplication, migration hygiene) | **open** |
| F28–F32 parity (unauth sync, pagination, caching, errors, types) | **open** |

---

## 3. New findings

### N1 · P0 — The new `IndGovtJobs` adapter cannot parse the source it was written for

**Where:** `aggregator.ts:195-215`

```ts
rows('table tr').each((_, row) => {
  const cells = rows(row).children('td');
  const anchor = cells.first().find('a[href]').first();   // ← anchor is NOT in the first cell
  if (cells.length < 2 || !anchor.length) return;
  …
  const lastDate = extractDeadlineFromCell(cells.last().text());   // ← last cell is the organisation
```

The real table on `indgovtjobs.in` is three columns, **post name | closing date | organisation, and only the organisation cell carries the link** (markup captured this session from the site's own feed):

```html
<tr>
  <td width="311"><p align="center">Assistant Commandant (General Duty) - 140</p></td>
  <td width="104"><p align="center">27/12/2026</p></td>
  <td width="178"><p align="center"><a href="https://www.indgovtjobs.in/2026/12/indian-coast-guard-assistant-commandant.html">
      <strong>Indian Coast Guard</strong></a></p></td>
</tr>
```

Result of running the shipped parser on that exact markup:

```
=== 1. real indgovtjobs table (post-name cell has NO anchor, org cell does) ===
rows parsed: 0
```

Three independent defects, any one of which zeroes the source:

1. **Anchor lookup** — `cells.first()` never contains a link, so every row returns early.
2. **Column mapping** — even with the anchor moved, `lastDate` is read from `cells.last()` (the *organisation* cell), `vacancies` is never read (the `- 140` suffix is ignored), and the title is the post name (`"MTS - 1075"`), which the generic parser then rejects because it contains no recruitment keyword.
3. **Wrong URL** — the configured `https://www.indgovtjobs.in/` is a Blogger menu page with no job tables (`<table>` cells are empty). `runPortalSync` would throw `No job listings found` and the portal would report `status:'error'` on every sync.

The fixture test passes because it asserts a shape the site never emits:

```ts
// server/tests/aggregator.test.ts — "extracts clean IndGovtJobs table rows"
<tr><td><a href="/2026/ssc-recruitment.html">SSC Recruitment 2099</a></td><td>50</td><td>31-12-2099</td></tr>
```

That row has the anchor in the first cell, a recruitment keyword in the title, and a date in the last cell — all three inverted relative to production.

**Net effect if deployed as-is:** a 13th portal that always errors, plus a red "Sync failed" badge in the UI, and zero added coverage.

---

### N2 · P0 — The new source is structurally unenrichable

**Where:** `aggregator.ts:29` (`isAggregatorHost`) and `:33` (`supportsEnrichment`)

```ts
export function isAggregatorHost(hostname: string): boolean {
  return /(^|\.)(freejobalert\.com|sarkariresult\.com|rojgarresult\.com)$/i.test(hostname);
}
```

Verified at the new commit:

```
false  https://www.indgovtjobs.in/2026/12/indian-coast-guard-assistant-commandant.html
true   https://www.freejobalert.com/articles/x-1
false  https://upsc.gov.in/whats-new
```

`enrichJobDetail` and the background enrichment queue both gate on `supportsEnrichment`. So every `indgovtjobs` row is permanently locked to `lastDate:''`, `vacancies:0`, `qualification:[]`, `status:'unverified'` — the exact data-quality shape this project is trying to eliminate. Adding a source without touching this allow-list converts a parsing win into more unusable rows.

**Fix:** derive the host list from the source registry (§4.1), not from a literal regex, and include any source with a working article adapter.

---

### N3 · P0 — The "Strict Ingestion Gate" is a false-negative machine for the document vocabulary

**Where:** `aggregator.ts:186-188`, applied at `:223` and `:339`

```ts
const jobKeyword = /\b(?:recruitment|examinations?|exams?|posts?|vacanc(?:y|ies)|total\s*:\s*\d+|syllabus|score[\s_-]*cards?|results?|admit[\s_-]*cards?|answer[\s_-]*keys?|hall[\s_-]*tickets?|(?:bpsc|ssc|upsc|bssc|bpssc|aiims)\b.*\b(?:notices?|notifications?))\b/i;
```

Measured against 18 titles that are **live in the deployed corpus today**, gate on vs. off (same input, same portal, `newJobsOnly` neutralised):

```
✗ REGRESSION (now dropped)   IB Security Assistant/ Executive Interview Letter 2026
✗ REGRESSION (now dropped)   BSSC Stenographer City Intimation Slip 2026
✗ REGRESSION (now dropped)   BPSC 71st DV Schedule 2026
✗ REGRESSION (now dropped)   RSSB Forester City Intimation Slip 2026
✗ REGRESSION (now dropped)   GPSC Interview Call Letter 2026
✗ REGRESSION (now dropped)   AIIMS Bhubaneswar Eligibility Status 2026
unchanged (kept)             SSC CGL Final Result 2026 / UPSC Prelims Admit Card 2026 - Out / …
sampled: 18 | newly dropped by the gate: 6 | newly kept: 0
```

The keyword list is written for **recruitment notices only**. It has no entry for: `intimation slip`, `city slip`, `city details`, `call letter`, `interview letter`, `DV schedule`, `eligibility status`, `cut off` (as a standalone), `merit list`, `provisional list`, `admit card released`, `exam date announced`. Those are precisely the phase notices that make the product useful — and the six dropped titles are exactly the "Unverified" cards visible on the live homepage.

Meanwhile the junk it targets is only caught when it is **exactly** generic, because `genericLabel` (`:186`) is anchored `^…$`:

```
deferExpiry=true  (RSS / hub path) kept: [ 'Any Post Graduate Jobs', 'Upcoming Notifications 2026',
                                           'VMSBUTU BCA Odd Semester Time Table 2026-27 Out …', … ]
strict path       kept: [ 'Any Post Graduate Jobs', 'SSC CGL Recruitment 2026' ]
```

So the gate removes signal and keeps noise with a suffix. It also fires silently — no counter, no reason, no way to notice the loss from `/api/meta`.

---

### N4 · P1 — "Strict" is a property of the call site, not of the data

`hasJobSignal` is skipped entirely when `deferExpiry === true` (`:223`), and `deferExpiry` is passed as `true` for the RSS path (`runPortalSync`) and for the new `IndGovtJobs` branch (`:207`). The gate is therefore inactive for the two sources that bypass the hub parsers. `README.md` advertises "The **Strict Ingestion Gate** screens candidate listings" — it does not, uniformly.

**Fix:** decide publishability from the notice itself (`noticeType`, structure, source trust), once, at a single point after parsing — never from a boolean that happens to be passed at a call site.

---

### N5 · P1 — The org patch is inconsistent and leaves the national flip intact

**Where:** `aggregator.ts:247-248`

```ts
const inferredOrg = prefix && !genericLabel.test(prefix) ? prefix : title.match(/^[A-Z]{2,}\b/)?.[0] || '';
const organization = match[1] === 'State Govt' || genericLabel.test(match[2]) ? (inferredOrg || …) : match[2];
```

`genericLabel` is `^(?:upcoming notifications?|any post[ -]?graduate|click here|read more|view all|teaching|banking|police|recruitment|medical)$`. So:

| Category | `genericLabel` hit? | `organization` becomes |
|---|---|---|
| Banking, Medical, Police, Teaching, PSU (`Recruitment`) | yes | title prefix — **fixed** |
| **SSC, UPSC, State PSC, Railways, Defence, Judiciary** | no | **still the category label** |

Measured at the new commit:

```
AIIMS Jodhpur Project Research Scientist II | Medical    | national | All India
Railways                                    | Railways   | national | All India
```

Two regressions in one: `SSC`/`Railways` still emit taxonomy values, and the new prefix path emits **post names** as organisations (`"AIIMS Jodhpur Project Research Scientist II"`) — the F13 fragment problem, now on the majority category.

And the decisive one is untouched. End-to-end, at `d05a57a`:

```
parsed (RSS path): { organization: 'SSC', category: 'SSC', level: 'state', state: 'Bihar' }
after mergeSyncedJobs: [ { organization: 'SSC', category: 'SSC', level: 'national', state: 'All India' } ]
```

The row parses as a **Bihar** notice and is converted to **All India** by `mergeSyncedJobs:484` because `organization:'SSC'` is fed into `nationalPattern`. The most damaging production defect (91.5% national) is unchanged by this patch.

---

### N6 · P2 — New branch carries avoidable debt

`aggregator.ts:195-215`:

* `const rows = cheerio.load(html)` re-parses the document a second time (the function already has `$`).
* `const jobs: JobPosting[] = []` **shadows** the outer `jobs`, so the outer array is dead in this path.
* `jobs.push(job)` happens **before** `job.sourcePortal = portalName` (works by reference, but is order-fragile).
* Recursion is steered by a magic string: `parseHtmlToJobs(markup.html(), 'IndGovtJobs row', …)` exists solely to avoid re-entering the branch. A `parseRow()` helper is the honest expression of that intent.
* `cells.length < 2` accepts 2-column rows that the mapping then misreads.

---

### N7 · P1 — The new CI gate does not gate the things that break deploys

`.github/workflows/gate.yml` → `scripts/gate.sh` runs `npm test`, `npm run build`, client build. Gaps:

1. **`worker/index.ts` is never type-checked.** `tsconfig.json` is
   `{"rootDir":"server","include":["server/**/*.ts"],"exclude":["server/tests/**/*.ts"]}` — `worker/**` is outside `include` and outside `rootDir`. `wrangler deploy` bundles with esbuild, which strips types without checking them. A type error, a wrong `D1Database` call, or a bad import in the Worker reaches production unannounced.
2. **No bundle check.** `wrangler deploy --dry-run` is absent, so a Node-only import in `worker/index.ts` (e.g. importing `aggregator.ts`, which imports `node:crypto` + `cheerio`) is only discovered at deploy time.
3. **No migration check.** Nothing runs `wrangler d1 migrations apply --local` or `migrations list`, so schema drift (only `0001_init.sql` exists, and it is not covered by any test) is invisible.
4. **Environment-coupled tests.** `npm test` includes `worker.test.ts`, which shells out to the `sqlite3` CLI (`:26`, `:123`). In a clean environment (verified here) that is 2 hard failures: `spawnSync sqlite3 ENOENT`. It happens to pass on `ubuntu-latest` because the image ships `sqlite3`; it fails on any minimal runner or fresh laptop, which trains people to ignore the gate.
5. **Registry duplication just got worse.** The portal list exists in `aggregator.ts:9` *and* `worker/index.ts:9`, and this commit had to edit both by hand. A test asserts a literal (`expect(getInitialPortalStatuses()).toHaveLength(13)`) rather than `=== sources.length`, so drift is only caught by a count that someone must remember to bump.

---

### N8 · P2 — README regressions

* The entire Cloudflare section — `d1 create`, `d1 migrations apply --remote`, `secret put SYNC_SECRET` — was **deleted**. The D1 schema is now undocumented, while the deployed app depends on it.
* "aggregates … from **13 configured portal feeds and pages**, including FreeJobAlert, Sarkari Result, Rojgar Result, and IndGovtJobs" — 2 of the 13 return `HTTP 403`, and IndGovtJobs returns nothing (N1).
* "The **Strict Ingestion Gate** screens candidate listings" — it is bypassed on 2 of 3 call sites (N4) and drops valid phase notices (N3).

---

## 4. Next round of fixes

### 4.1 P0-A — One source registry, with an adapter per shape

Create `server/services/sources.ts` (pure data + tiny interfaces, Worker-safe) and delete **both** inline lists (`aggregator.ts:9-21`, `worker/index.ts:9-18`):

```ts
export type SourceKind = 'rss' | 'table' | 'list';
export interface Source {
  id: string; name: string; url: string;
  kind: SourceKind;
  trust: 'official' | 'aggregator';
  hosts: string[];               // hostnames this source serves content from
  adapter?: 'freejobalert-table' | 'indgovtjobs-table' | 'ssc-noticeboard';
  maxItems?: number;
  enrichable?: boolean;          // replaces isAggregatorHost()
  expect: RegExp;                // shape assertion, used by health checks
}

export const SOURCES: readonly Source[] = [
  { id:'free-job-alert', name:'FreeJobAlert', url:'https://www.freejobalert.com/latest-notifications/',
    kind:'table', trust:'aggregator', adapter:'freejobalert-table', maxItems:400, enrichable:true,
    expect:/\/articles\// },
  { id:'indgovtjobs', name:'IndGovtJobs',
    url:'https://www.indgovtjobs.in/2013/09/10th-12th-pass-govt-jobs.html',   // list page, not the homepage
    kind:'table', trust:'aggregator', adapter:'indgovtjobs-table', maxItems:120, enrichable:true,
    expect:/indgovtjobs\.in\/20\d\d\// },
  // …
];

export const isEnrichableHost = (hostname: string): boolean =>
  SOURCES.some(s => s.enrichable && s.hosts.some(h => hostname === h || hostname.endsWith(`.${h}`)));

export const PORTAL_STATUS_SEED: PortalStatus[] = SOURCES.map(s => ({
  id: s.id, name: s.name, url: s.url, status: 'cached', fetchedCount: 0, lastSyncedAt: '',
}));
```

`worker/index.ts` imports `SOURCES` for its fallback statuses; `aggregator.ts` imports it for the fetch loop. Add:

```ts
it('worker fallback registry matches the aggregator registry', () => {
  expect(defaultPortalStatuses().map(p => p.id)).toEqual(SOURCES.map(s => s.id));
});
```

### 4.2 P0-B — Correct `IndGovtJobs` adapter (column shape from the live site)

```ts
// server/services/parsers/indgovtjobs.ts
import * as cheerio from 'cheerio';
import { cleanTitle } from '../aggregator.js';
import { extractDeadlineFromCell } from '../dates.js';   // ← currently module-private at aggregator.ts:97

/** Table is: [post name | closing date | organisation-with-link] (verified against indgovtjobs.in). */
export function parseIndGovtJobsTable(html: string, baseUrl: string): RawNotice[] {
  const $ = cheerio.load(html);
  const out: RawNotice[] = [];
  $('table tr').each((_, row) => {
    const cells = $(row).children('td');
    if (cells.length !== 3) return;                       // header rows use <th>
    const orgLink = $(cells.get(2)).find('a[href]').first();
    const href = orgLink.attr('href');
    const post = $(cells.get(0)).text().replace(/\s+/g, ' ').trim();
    const date = $(cells.get(1)).text().trim();
    const org = orgLink.text().replace(/\s+/g, ' ').trim();
    if (!href || !post || !org) return;

    let url: URL; try { url = new URL(href, baseUrl); } catch { return; }
    if (!/^https?:$/.test(url.protocol)) return;

    const trailing = post.match(/^(.*?)\s*[-–]\s*([\d,]{1,6})\s*$/);   // "MTS - 1075"
    out.push({
      title: cleanTitle(trailing ? trailing[1] : post),
      organization: org,                                            // ← from the org column
      vacancies: trailing ? Number(trailing[2].replace(/,/g, '')) : 0,
      lastDate: extractDeadlineFromCell(date),                      // ← from the date column
      sourceUrl: url.href,
      sourcePortal: 'IndGovtJobs',
      trust: 'aggregator',
    });
  });
  return out;
}
```

Notes for the reviewer:

* `parseDate`, `deadline` and `extractDeadlineFromCell` are module-private today (`aggregator.ts:71,120,97`). Move them to `server/services/dates.ts` and export — the new adapters need them, and they are the only deterministic date logic in the codebase.
* The 3-column shape is verified from markup the site itself serves (fetched in this audit). The **list page** to point at still needs a one-time check — the homepage is not a list, and `/feeds/posts/default?alt=rss` returns full post bodies containing these same tables (a valid alternative: parse `<content>` with the same function).
* If that check cannot be made quickly, **drop the source**. Ten working FreeJobAlert endpoints already feed the corpus; a 13th that always errors is worse than 12.
* Rows from this source are cross-page duplicates of each other (one table per qualification page) — dedupe by canonical `sourceUrl` before returning.

Verified prototype output against the real table (three rows):

```json
[{"title":"Assistant Commandant (General Duty)","organization":"Indian Coast Guard","vacancies":140,"lastDate":"2026-12-27"},
 {"title":"MTS","organization":"DSSSB","vacancies":1075,"lastDate":"2026-12-11"},
 {"title":"Livestock Development Assistant","organization":"WBPSC","vacancies":270,"lastDate":"2026-12-27"}]
```

### 4.3 P0-C — Replace the keyword gate with a notice-type classifier

The gate's job is to separate *documents about exams* from *navigation*. That is a classification problem, not a keyword problem.

```ts
// server/services/notices.ts — pure, no I/O, Worker-safe
export type NoticeType =
  | 'notification' | 'admit_card' | 'answer_key' | 'result' | 'syllabus'
  | 'corrigendum' | 'exam_date' | 'dv' | 'interview' | 'document_check' | 'unknown';

const RULES: readonly [NoticeType, RegExp][] = [                 // order matters: first match wins
  ['answer_key',     /\banswer[\s_-]*keys?\b|\bresponse\s+sheet\b/i],
  ['admit_card',     /\badmit[\s_-]*cards?\b|\bhall[\s_-]*tickets?\b|\bintimation\s+slip\b|\bcity\s+(?:intimation|slip|details?)\b|\bcall\s+letter\b|\binterview\s+letter\b|\badmission\s+certificate\b/i],
  ['result',         /\bresults?\b|\bmerit\s+list\b|\bscore[\s_-]*cards?\b|\bcut[\s_-]*off\b|\bselection\s+list\b/i],
  ['syllabus',       /\bsyllabus\b|\bexam\s+pattern\b/i],
  ['corrigendum',    /\bcorrigend(?:um|a)\b|\baddendum\b|\bwithdrawn\b|\bcancell?ed\b/i],
  ['dv',             /\bdocument\s+verification\b|\bdv\s+(?:schedule|programme|date)\b/i],
  ['interview',      /\binterview\s+(?:schedule|date|programme|call)\b/i],
  ['exam_date',      /\bexam\s+(?:date|calendar|schedule|city)\b|\bexam\s+details?\b/i],
  ['document_check', /\beligibility\s+status\b|\bdocument\s+check\b|\bobjection\b/i],
  ['notification',   /\brecruitment\b|\bnotification\b|\bonline\s+form\b|\bapply\s+online\b|\bvacanc(?:y|ies)\b|\bposts?\b/i],
];
export const noticeType = (title: string): NoticeType =>
  RULES.find(([, re]) => re.test(title))?.[0] ?? 'unknown';
```

Publishability, replacing `hasJobSignal` (`:188`) and both call sites (`:223`, `:339`):

```ts
// Note the trailing \b, not $: the current genericLabel is anchored ^…$, which is why
// "Any Post Graduate Jobs" and "Upcoming Notifications 2026" still pass today.
const NAVIGATION = /^(?:(?:upcoming|latest|new)\s+notifications?|any\s+post[\s-]?graduate|click\s+here|read\s+more|view\s+all|latest\s+jobs|home|login|register)\b/i;
const NON_EXAM  = /\b(?:time\s*table|date\s*sheet|semester\s+(?:exam|result)|college\s+admission)\b/i;

export function isPublishable(n: { title: string; type: NoticeType; vacancies: number; lastDate: string }): boolean {
  const title = n.title.replace(/\s+/g, ' ').trim();
  if (NAVIGATION.test(title) || NON_EXAM.test(title)) return false;
  if (n.type !== 'unknown') return true;          // ← documents are the product, never dropped
  return n.vacancies > 0 || Boolean(n.lastDate);  // unknown + no structure is not a notice
}
```

**This exact classifier and gate were prototyped against the fixtures in §4.10 and pass 28/28** (19 must-keep with the expected type, 9 must-drop). All six titles the current gate loses now classify as `admit_card` / `dv` / `interview` / `document_check` and pass; `"Any Post Graduate Jobs"` and `"Upcoming Notifications 2026"` are dropped by `NAVIGATION`; `NON_EXAM` removes the university timetables. Apply it exactly once, after parsing, regardless of `deferExpiry`.

### 4.4 P0-D — Stop the national flip (three-line change, immediate effect)

In `mergeSyncedJobs` (`:484`), the level recomputation must not read a keyword regex over a field produced by the same regexes:

```ts
// before
if (job.level === 'national' || job.state === 'All India' || nationalPattern.test(`${job.organization} ${job.title}`)) {

// after — recompute from the resolved body, never from a previous classification
const org = lookupOrg(job.organization, job.title);
if (org?.kind === 'central_commission' || org?.kind === 'ministry') { merged.level = 'national'; merged.state = 'All India'; }
else if (org?.state) { merged.level = 'state'; merged.state = org.state; }
else { merged.level = 'unknown'; merged.state = job.state === 'All India' ? '' : job.state; }
```

Until `lookupOrg` exists, the minimum safe patch is to delete the `nationalPattern.test(...)` clause and the sticky `job.state === 'All India'` clause — that alone stops converting a Bihar notice into a national one. Acceptance test (currently fails, must pass):

```ts
it('keeps a Bihar body notice in Bihar through mergeSyncedJobs', () => {
  const jobs = parseHtmlToJobs('<a href="/articles/y">BSSC Stenographer City Intimation Slip 2026</a>',
    'FreeJobAlert', 'https://www.freejobalert.com/');
  expect(mergeSyncedJobs([], jobs, Date.now(), [], new Set(['FreeJobAlert']))[0])
    .toMatchObject({ state: 'Bihar', level: 'state' });
});
```

### 4.5 P1-A — Make the CI gate cover the Worker and the schema

`.github/workflows/gate.yml` — add after `./scripts/gate.sh`:

```yaml
      - run: npx tsc --noEmit -p tsconfig.worker.json
      - run: npx wrangler@4 deploy --dry-run --outdir=.wrangler/dry-run
      - run: npx wrangler@4 d1 migrations apply bharat-exam-radar-db --local
```

`tsconfig.worker.json`:

```json
{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "types": ["@cloudflare/workers-types"],
    "noEmit": true,
    "rootDir": "."
  },
  "include": ["worker/**/*.ts", "server/services/filterEngine.ts", "server/services/sources.ts", "server/types.ts"]
}
```

This is the only guard that would have caught a Worker-side import of `aggregator.ts` (which pulls `node:crypto`, `cheerio`, `undici`) before deploy. Add `@cloudflare/workers-types` to `devDependencies`.

### 4.6 P1-B — Remove the `sqlite3` CLI dependency from tests

`server/tests/worker.test.ts:26,123` run `execFileSync('sqlite3', …)`. Node 22 ships `node:sqlite` (used for the query plans in this audit), so the two currently-failing tests become portable:

```ts
import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE jobs (id TEXT, status TEXT, last_date TEXT, data TEXT);\n${inserts}`);
db.exec(sql);
const rows = db.prepare("SELECT id, status, json_extract(data,'$.status') AS s FROM jobs ORDER BY id").all();
```

### 4.7 P1-C — Enrichment allow-list from data

Replace `isAggregatorHost` (`:29`) with the registry's `enrichable` + host list, so adding a source cannot silently produce unenrichable rows (N2), and so official hosts (`upsc.gov.in`, `ssc.gov.in`) can be opted in when an official adapter lands.

### 4.8 P1-D — README and D1 operations

Restore the removed Cloudflare section verbatim from the previous README (`d1 create` → `migrations apply --remote` → `secret put SYNC_SECRET` → `deploy:cf`), and replace the claims with state that is true after the fixes above: the working-source count, the gate's actual semantics (classification, not keyword screening), and the fact that two sources currently require an adapter.

### 4.9 P2 — housekeeping in the new branch

* Hoist `cheerio.load(html)` out of the `IndGovtJobs` branch; drop the shadowed `jobs`; set `sourcePortal` before pushing; extract `parseRow()` instead of the `'IndGovtJobs row'` sentinel.
* Add trim telemetry: `portalStatuses[].dropped` (and `droppedByReason`) so a gate regression is visible in `/api/meta` instead of being discovered months later.
* Add the regression fixture below so N3/N4 cannot recur.

### 4.10 Regression fixture (ready to add)

```ts
// server/tests/ingestion.test.ts
const LIVE_TITLES: [string, NoticeType][] = [
  ['IB Security Assistant/ Executive Interview Letter 2026', 'admit_card'],
  ['BSSC Stenographer City Intimation Slip 2026',            'admit_card'],
  ['BPSC 71st DV Schedule 2026',                             'dv'],
  ['MPESB Exam Calendar 2027',                               'exam_date'],
  ['MPSSB Teacher Exam Date 2025 Announced',                 'exam_date'],
  ['RPSC Statistical Officer Exam City Details 2026',        'admit_card'],
  ['RSSB Forester City Intimation Slip 2026',                'admit_card'],
  ['TNRD Villupuram Village Panchayat Secretary Online Form 2026 (80 Vacancy)', 'notification'],
  ['GPSC Interview Call Letter 2026',                        'admit_card'],
  ['Anganwadi Recruitment',                                  'notification'],
  ['AIIMS Bhubaneswar Eligibility Status 2026',              'document_check'],
  ['MRVC Vacancy 2026 - 3 Additional General Manager Posts', 'notification'],
  ['SSC CGL Final Result 2026',                              'result'],
  ['UPSC Prelims Admit Card 2026 - Out',                     'admit_card'],
  ['BSF Tradesman Answer Key 2026',                          'answer_key'],
  ['RBI Assistant Syllabus 2026',                            'syllabus'],
  ['NABARD Development Assistant Score Card & Cut Off 2026 Out', 'result'],
  ['BSF HC RO / RM PET / PST Result 2026',                   'result'],
  ['NIMS Recruitment 2026 (Cancelled) - Notification Withdrawn for 5 Posts', 'corrigendum'],
];

it.each(LIVE_TITLES)('keeps and types %s', (title, type) => {
  expect(noticeType(title)).toBe(type);
  expect(isPublishable({ title, type: noticeType(title), vacancies: 0, lastDate: '' })).toBe(true);
});

it.each(['Any Post Graduate', 'Any Post Graduate Jobs', 'Upcoming Notifications',
         'Upcoming Notifications 2026', 'Click Here', 'Read More', 'View All',
         'VMSBUTU BCA Odd Semester Time Table 2026-27 Out - Check Revised PDF Online @ uktech.ac.in',
         'MGU B.Tech Old Scheme Time Table 2026 Out'])('rejects %s', title => {
  expect(isPublishable({ title, type: noticeType(title), vacancies: 0, lastDate: '' })).toBe(false);
});

it('parses the real indgovtjobs 3-column row', () => {
  const html = `<table><tr><td>Assistant Commandant (General Duty) - 140</td><td>27/12/2026</td>
    <td><a href="/2026/12/indian-coast-guard-assistant-commandant.html">Indian Coast Guard</a></td></tr></table>`;
  expect(parseIndGovtJobsTable(html, 'https://www.indgovtjobs.in/')).toMatchObject([{
    organization: 'Indian Coast Guard', vacancies: 140, lastDate: '2026-12-27',
    title: 'Assistant Commandant (General Duty)',
  }]);
});
```

---

## 5. Still-open round-1 P0s (unchanged this commit)

These remain the highest-value work and are not addressed by `d05a57a`:

1. **Exam identity** — `id = sha256(sourceUrl)` (`:249`): phases cannot group, re-slugs duplicate forever.
2. **Lifecycle vs. phase** — one `status` union for two concepts; `'expired'` written by D1 but absent from `JobStatus`.
3. **No pruning** — zero `DELETE` in `worker/index.ts`; 61 expired rows served today.
4. **Full-table read per request** — `worker/index.ts:37` has no `LIMIT`; `?limit=` ignored; ~2,254 rows / ~1.3 MB per call; `?state=` is a `SCAN`.
5. **Write amplification** — ~15k rows written per sync (4 indexes × insert + blanket `json_set` UPDATE) × 12 syncs/day ≈ 186k vs. a 100k/day free-tier write budget.
6. **Pagination, ETag, `meta` materialisation** — still absent.
7. **Unauthenticated `POST /api/sync` on Express** (`server/index.ts:24`) — still an anonymous amplifier.
8. **Org registry** — F9 is now half-fixed, which is worse for consistency than either extreme (N5).

Measured again at `d05a57a` (n = 2,254): `normalizeJobs 125 ms · deduplicateJobs 248 ms · mergeSyncedJobs 744 ms · filterJobs(q) 39 ms`.

---

## 6. Bottom line

`d05a57a` adds a 13th source that parses nothing (N1), cannot be enriched (N2), and ships a "strict gate" that drops six of eighteen live phase notices while keeping `"Any Post Graduate Jobs"` (N3) — and it leaves the one defect that defines the corpus, the BSSC→national flip, exactly as it was (N5). The three changes worth keeping are the intent behind them: one registry (§4.1), classification instead of keywords (§4.3), and a CI gate that actually type-checks and bundles the Worker (§4.5).

---

## 7. Round 3 (appended)

Re-audited at `6289eb1`. That commit introduces `server/services/canonicalExam.ts`, a rewritten
`server/services/organization.ts` and `migrations/0002_exam_groups_and_indexes.sql`. The findings,
the verified key/org matrices, and the next work order are in:

- [`BACKEND_AUDIT_ROUND3.md`](./BACKEND_AUDIT_ROUND3.md) — P0/P1/P2 at `6289eb1`, with exact
  schema and API changes.
- [`CODEX_PROMPT_ROUND3.md`](./CODEX_PROMPT_ROUND3.md) — the copy-paste work order.

Short version: the round-2 line references in this document are stale (the tree is now `6289eb1`),
the three new pieces are structurally right but wired at the wrong layer, and the canonical key
currently splits every exam into 2–3 groups because it still contains `advtNo`, the raw
organisation string, and un-stripped stage words.
