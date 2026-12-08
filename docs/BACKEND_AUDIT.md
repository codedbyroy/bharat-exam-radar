# Bharat Exam Radar — Backend / API / Cloudflare Workers + D1 Audit

**Scope:** `server/*`, `worker/*`, D1 schema & migrations.
**Out of scope (per request):** `client/*`, `scripts/sync-cf.ts` (read only, for data-flow context).
**Repository:** `codedbyroy/bharat-exam-radar` @ `eca54bc` · **Branch:** `arena/0b33ac14-bharat-exam-radar`
**Live deployment:** `https://bharat-exam-radar.leggeth069.workers.dev`
**Audit date:** 2026-12-07

No product code was modified by this audit. The only added file is this report.

---

## 0. How this audit was performed

| Evidence source | Method |
|---|---|
| Live API behaviour | Fetched `/`, `/api/health`, `/api/meta`, `/api/jobs`, `/api/jobs?state=Bihar&hideExpired=true&limit=2`, `/api/bookmarks`, `/api/profile` from the deployed Worker |
| Live data quality | Read `/api/meta` facets + first ~2 pages of `/api/jobs` |
| Code | Read every file in `server/`, `worker/`, `migrations/`, plus `package.json`, `wrangler.jsonc`, workflow |
| Algorithmic cost | Benchmarked `normalizeJobs`, `deduplicateJobs`, `mergeSyncedJobs`, `filterJobs` at n = 500 / 1000 / 2193 on Node 22 |
| Query plans | Loaded `migrations/0001_init.sql` into SQLite and ran `EXPLAIN QUERY PLAN` on the exact SQL emitted by `worker/index.ts` |
| Test health | `npm ci && npx vitest run server/tests/worker.test.ts` |
| D1 limits | [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) and [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) (read 2026-12-07) |
| Source viability | Live-probed `freejobalert.com/feed/`, `freejobalert.com/latest-notifications/`, `indgovtjobs.in` RSS, `ssc.gov.in`, `upsc.gov.in`, `pib.gov.in` RSS |

---

## 1. Executive summary

The Worker is correct as a *pipe* and wrong as a *model*. Data flows: GitHub Action → `scripts/sync-cf.ts` → `POST /api/sync` → D1 → `GET /api/jobs`. Every stage is individually reasonable, but there is **no canonical exam entity anywhere in the system**: identity is `sha256(sourceUrl)[:20]`, `organization` is usually the *category name*, and lifecycle (`active`/`closed`) is fused with notice phase (`result`/`admit_card`) in one `status` field. Those three decisions cause nearly every defect below.

**Production snapshot (live, 2026-12-07 ~15:45 UTC):**

| Signal | Live value | Meaning |
|---|---|---|
| Rows in `jobs` | **2,254** | (facet sum) |
| `level = national` | **2,063 (91.5%)** | state model has collapsed |
| `state = "All India"` | **2,063** | same |
| `category = "State Govt"` | **1,529 (67.8%)** | classifier default dominates |
| `status = closing_soon` | **926 (41%)** | implausible; see F24 |
| `status = expired` | **61** | a value absent from the `JobStatus` union |
| Portal status | **10 ok / 2 error** | `Sarkari Result` + `Rojgar Result` = `HTTP 403`, *never* synced |
| `organization` values | `"Banking"`, `"Medical"`, `"UPSC"`, `"State PSC"`, `"SSC"`, `"Central Govt"` | category labels leaking into an org field |
| `GET /api/jobs?state=Bihar` | returned the **entire national corpus** (272 response chunks, ≥1 MB) | state filter is effectively a no-op |
| `GET /api/jobs?limit=2` | returned **2,000+ jobs** | `limit`/`offset` do not exist |

**Root-cause chain (single most important finding):**

```
aggregator.ts:219   organization = category label ('SSC', 'Banking', 'Medical', …)
        ↓
aggregator.ts:454   nationalPattern.test(organization + ' ' + title) → 'SSC' matches → level='national', state='All India'
        ↓
aggregator.ts:454   `job.level === 'national' || job.state === 'All India'` is sticky → permanent
        ↓
live: 2,063/2,254 national; every state facet is noise; `?state=Bihar` returns everything
```

A live example of the full chain: **“BSSC Stenographer City Intimation Slip 2026”** (a *Bihar* body) is stored as `organization:"SSC"`, `category:"SSC"`, `level:"national"`, `state:"All India"`.

---

## 2. Findings

Severity: **P0** = incorrect data or runaway cost in production today · **P1** = correctness/scale defect with a workaround · **P2** = hygiene, drift, maintainability.

### A. Canonical exam grouping & deduplication

---

#### F1 · P0 — There is no exam identity; a job *is* a URL
**Where:** `server/services/aggregator.ts` → `parseHtmlToJobs` (line 220)
```ts
const id = createHash('sha256').update(url.href).digest('hex').slice(0, 20);
```
**Impact:** Notification / Admit Card / Result / Answer Key for the same exam are four unrelated rows with four unrelated ids. Nothing downstream can associate them, and no field records *which phase* a row belongs to (`sourcePortal` is a portal name, not an exam).

**Live confirmation:** the feed today contains phases from the same exams as independent cards:
- `UPSC Prelims Admit Card 2026 - Out` (`admit_card`)
- `SSC CGL Final Result 2026` (`result`)
- `BSF HC RO / RM PET / PST Result 2026` (`admit_card`)
- `BPSC 71st DV Schedule 2026` (`active`)

**Fix:** introduce `exam_id` (see §4.1). Compute it at ingest, store it as a column, and never derive identity from a URL again.

---

#### F2 · P0 — The dedupe key contains a category label, so it is both too weak and too strong
**Where:** `aggregator.ts` → `jobKey` (line 318)
```ts
const jobKey = (job) => `${normalize(job.title)}\0${normalize(job.organization)}`;
```
Because `organization` is `'State Govt' | 'SSC' | 'Banking' | 'Recruitment' | …` for every row produced by `parseHtmlToJobs` (see F9), the key degenerates to `normalize(title) \0 <category>`.

- **Too strong (false merges):** two different bodies publishing the same generic title merge. `"Junior Assistant Recruitment 2026"` from two states → one row, one state, one URL. Nobody sees the loss; one row simply disappears.
- **Too weak (missed merges):** the same exam re-titled by the aggregator (`"…Notification Out"` vs `"…Apply Online"`) never merges.

**Fix:** `exam_id` + `notice_type` + `stage` (F1). Title similarity should be a *tie-breaker* within an exam, never the primary key.

---

#### F3 · P0 — Lifecycle and phase share one enum, and phase values are immortal
**Where:** `server/types.ts` (line 4) vs `aggregator.ts` → `updateStatus` (130), `expired` (145), and `worker/index.ts` (59)

`JobStatus = 'active' | 'closing_soon' | 'upcoming' | 'admit_card' | 'answer_key' | 'result' | 'syllabus' | 'unverified'`

- `updateStatus` returns early for phase values → an `admit_card` row can never become `closed`.
- `expired()` (145) exempts the same four phases → they are never pruned.
- `worker/index.ts` writes **`'expired'`**, which is not in the union, and `filterEngine.ts:17` tests for `'closed' | 'expired'` — a third vocabulary.
- Result: rows are simultaneously `admit_card` *and* past-deadline, and the UI cannot express “this exam is over, here is the result”.

**Fix:** two fields — `notice_type` (`notification | admit_card | result | answer_key | syllabus | corrigendum | exam_date | dv | interview`) and `lifecycle` (`upcoming | open | closing_soon | closed | unknown`). Phase rows keep a `published_at` and an optional `event_date`; they are archived by `published_at`, not by `last_date`.

---

#### F4 · P1 — Group merging is order-dependent and non-transitive
**Where:** `aggregator.ts` → `deduplicateJobs` (333–388)

`matches = groups.filter(...)` then `combine()` merges `matches[1..]` into `matches[0]` without re-testing the merged group’s new keys against the remaining groups. Title wins by `length`; `status` is stamped by whichever duplicate is processed last. Two feeds with identical content in different order can produce different output.

**Cost:** O(n · groups) with `jobKey()` (NFKC + 2 regexes) recomputed per comparison. Measured:
```
n=2193   dedupe=236ms
```
`deduplicateJobs` is called inside `parseHtmlToJobs` (line 232) *and* inside `mergeSyncedJobs` (line 482) — so it runs several times per sync.

**Fix:** union-find over a Map from key → group (O(n α(n))), deterministic tie-break (`official source` > `enriched` > `longest title` > `postedAt`).

---

#### F5 · P1 — “National” is a one-way door
**Where:** `aggregator.ts` → `mergeSyncedJobs` (line 454)
```ts
if (job.level === 'national' || job.state === 'All India' || nationalPattern.test(`${job.organization} ${job.title}`)) {
  merged.level = 'national'; merged.state = 'All India';
  merged.examCenters = examCentersForState('All India');
}
```
Once a row is national it can never return to a state, even after the source or the org extractor is corrected. This is why a classifier fix alone would not repair the existing 2,063 rows: the bad value is sticky.

**Fix:** recompute `level`/`state` from `(org_id, title)` **every** sync; never treat a previous value as evidence. Add a backfill migration (§4.4).

---

#### F6 · P0 — Identity-by-URL + no pruning = permanent duplicates
**Where:** `aggregator.ts` (`id`), `worker/index.ts` (no `DELETE` — verified: `grep -n DELETE worker/index.ts` → no matches)

If the aggregator re-slugs an article (`…-3086126` → `…-3086127-out`), the id changes. `mergeSyncedJobs` matches on `canonicalSourceUrl`, so the old row is not matched, and because the Worker never deletes, both rows persist forever. There is also a weaker second merge pass in `server/services/store.ts` → `normalizeJobGroups` (36–47) that merges by id/URL only, so the Node store and D1 can disagree about row count.

---

#### F7 · P2 — Two divergent dedupe implementations
`store.ts:normalizeJobGroups` (Node) and `aggregator.ts:deduplicateJobs` (Node + shared with the Worker via the sync payload) implement different rules. `store.ts` also re-normalizes the **entire store on every read** (`readStoreAt` → `normalize`), measured at **107 ms** for 2,193 rows — paid on `GET /api/jobs` and on every `GET /api/jobs/:id`.

---

#### F8 · P2 — Enrichment can attach another exam’s facts
**Where:** `aggregator.ts:enrichJobDetail` → LLM block (lines ~921–940)

`extracted.summary` / `vacancies` / `lastDate` are written without any check that the extracted entity matches `job.title` / `job.organization`. JSON-LD selection has a guard (`postingScore`, line ~715); the LLM path has none.

**Live evidence** from the deployed feed:

> `title`: “MRVC Vacancy 2026 - 3 Additional General Manager/Joint General Manager/Deputy General Manager (Civil) Posts …”
> `summary`: “Bharat Electronics Limited (BEL) is conducting a Walk-in Interview for 38 vacancies …”

Different organisation, different sector, different vacancy count. **Fix:** reject LLM output unless ≥1 distinctive title token (already computed as `distinctWords`) also appears in the summary, or the returned organisation matches `org_id`.

---

### B. Organisation extraction & normalisation

---

#### F9 · P0 — `organization` is the category name for 11 of 12 categories
**Where:** `aggregator.ts` → `categories` (51–63) and `parseHtmlToJobs` (219)

```ts
const categories: [RegExp, ExamCategory, string][] = [
  [/\b(?:ibps|sbi|rbi|bank(?:ing)?|…)\b/i, 'Banking', 'Banking'],
  [/\b(?:upsc|nda|cds|ias|…)\b/i,        'UPSC',    'UPSC'],
  [/\b(?:bssc|ssc|staff selection commission)\b/i, 'SSC', 'SSC'],
  …
];
const organization = match[1] === 'State Govt'
  ? (prefix || (level === 'national' ? 'Central Govt' : 'State Govt'))
  : match[2];                       // ← equals match[1] for every category except State Govt
```

The tuple’s third element is only meaningful for `State Govt` (where the title prefix is used); for all others `match[2] === match[1]`, so `organization ∈ {UPSC, SSC, Banking, Railways, Defence, State PSC, Police, Teaching, Judiciary, Medical, 'Recruitment'}`.

**Live proof** (`/api/jobs`): `organization:"Banking"` for NABARD, `organization:"Medical"` for AIIMS, `organization:"Teaching"` for Bihar STET, `organization:"State PSC"` for BPSC, `organization:"Central Govt"` for BSF.

**Consequences:** (a) the field is unusable for grouping (F2); (b) it feeds the national regex (F10); (c) summaries read “Banking published NABARD Development Assistant Score Card…” — visible on the live site.

**Fix:** replace the third tuple element with an **org registry** (§4.2). `organization` must never be a category, and `''` is a valid answer.

---

#### F10 · P0 — A state body’s acronym becomes the national trigger
Step by step, for `"BSSC Stenographer City Intimation Slip 2026"`:

1. `categories` (line 53) matches `bssc|ssc|…` → `category:"SSC"`, and `organization` is set to the tuple's label → `organization:"SSC"` (F9).
2. `mergeSyncedJobs:454` builds the string `` `${job.organization} ${job.title}` `` = `"SSC BSSC Stenographer City Intimation Slip 2026"`.
3. `nationalPattern` (line 65) contains the alternative `ssc`; anchored as `\bssc\b` it matches the **`SSC` token we just injected**, so the condition is true.
4. `merged.level = 'national'; merged.state = 'All India'` — and step 5 makes it permanent.

The regex is therefore matching a value produced by the regex set. The correct source of truth is `org.kind`, not a keyword scan of a derived field.

**Fix:** state-body acronyms must resolve to a `(body, state)` pair *before* any national test; the national test must run on the resolved `org.kind === 'central'` flag, not on a keyword regex over a field we derived from the same regexes.

---

#### F11 · P1 — `state` defaults to “All India”
**Where:** `aggregator.ts:215`
```ts
const state = national ? 'All India'
  : states.find(([p]) => p.test(title))?.[1]
    ?? (bihar ? 'Bihar' : hubState[slug] ?? 'All India');
```
Any title without a recognised state name and (often) without a hub slug becomes national. Only 20 states exist in `states` (38–50); `Chhattisgarh`, `Goa`, `Bihar`-vs-`Bihar Govt` variants, J&K, Ladakh, etc. are missing or fragile.

**Fix:** unknown is `''` + `state_confidence:'low'`, and `level` derives from `org.kind`, not from the absence of a match.

---

#### F12 · P1 — Fabricated exam centres are exposed as facets
**Where:** `aggregator.ts:examCentersForState` (165)
```ts
'All India': ['Delhi NCR','Patna','Lucknow','Jaipur','Mumbai','Bengaluru','Chennai','Kolkata','Hyderabad','Bhopal','Chandigarh','Guwahati']
```
Every national row is stamped with 12 invented centres. **Live facet output confirms the leak:** `Delhi NCR: 2081, Patna: 2085, Lucknow: 2072, Mumbai: 2072, …` — i.e. the “exam centre” filter is returning ~the whole corpus for any of 12 centres. This is a data-integrity problem, not a UI one: `/api/meta` publishes it as fact.

**Fix:** `examCenters: []` unless parsed from a real notice (“Examination Centres: …”). If a UI needs defaults, synthesise them client-side from `state`, never persist them.

---

#### F13 · P2 — Truncated sentence fragments as organisations
**Live:** `organization:"TNRD Villupuram Village Panchayat Secretary Online Form 2026 (80"` — produced by the prefix regex in `parseHtmlToJobs:218` (`/^(.+?)(?:\s+(?:recruitment|vacanc(?:y|ies)|notification|exam|posts?|clerk)\b|\s*[-–—|])/i`) applied to a title that has no body marker. Any prefix fallback needs a length/shape guard (`≤ 6 words`, must contain a capitalised token, must not contain `(`).

---

#### F14 · P2 — Category rules misfire on central armed police and generic words
- `CRPF / BSF / CISF / ITBP / SSB` are absent from `categories` (they exist only in `nationalPattern`) → live row `"BSF HC RO / RM PET / PST Result 2026"` is `category:"State Govt"`.
- `\bbssc\b` under SSC (F10); `\bclerk\b` → `State Govt`; `\bnta\b`, `\bexam\b`-adjacent words widen Teaching/State Govt.
- 67.8% of production rows land on the `State Govt` fallback, which is evidence that the rule set, not the source, is the bottleneck.

**Fix:** score-based classification (each rule votes with a weight; `org.kind` contributes strongly; below threshold → `State Govt` + `categoryConfidence:'low'`), plus explicit central-armed-police → `Defence`/`Police`.

---

### C. Sources & URL safety

---

#### F15 · P0 — Two sources are permanently dead; the README describes sources that do not exist
**Where:** `aggregator.ts:9` (`portals`), `worker/index.ts:9` (duplicate list), `README.md:24`

- Live `portalStatuses`: `sarkari-result` → `error`, `"HTTP 403"`, `fetchedCount: 0`, `lastSyncedAt: ""`; same for `rojgar-result`. Both have been failing since first deploy (“Last successful sync: Never” in the UI).
- `README.md` claims **13** sources including *BPSC, BSSC, CSBC, BPSSC, BTSC, SHSB, BELTRON, SSC Notices*. None are in `portals`. Their parsing branches still exist as dead code in `parseHtmlToJobs` (`bihar` at 189, `portalCategory` at 208, selector at 190) — so the code has special cases for portals it never fetches.

**Fix:** delete dead branches, or add the sources (§3). Either way make `portals` the single source of truth consumed by both the Worker fallback and the aggregator.

---

#### F16 · P0 — 10 of 12 sources are one origin; the other two are dead
`freejobalert` accounts for RSS + latest-notifications + 6 state hubs + trending + “UPSC Latest” (which is itself a freejobalert page). That is a single point of failure for 100% of working data, plus ~360 duplicate rows from the hubs (60 each, overlapping `latest-notifications`).

**Live:** `free-job-alert: 2644` fetched, `free-job-alert-bihar/up/maharashtra/delhi/rajasthan/mp: 60` each, `free-job-alert-rss: 82`, `upsc: 6`.

---

#### F17 · P1 — Junk that survives the allow-list
**Live rows that should not exist:**
| Title | Org | Cause |
|---|---|---|
| `Any Post Graduate` | `Any` | allow-list matches the bare word `Post` (`posts?` in `parseHtmlToJobs:203`) |
| `Upcoming Notifications` | `State Govt` | matches `notifications?`; no blocklist for hub headings |
| `VMSBUTU BCA Odd Semester Time Table 2026-27 Out …` | `State Govt` | university timetable; matches `Exam Dates` |
| `MGU B.Tech Old Scheme Time Table 2026 Out` | `State Govt` | same |

The extraction strategy is `cheerio` + `a[href]` catch-all (`selector`, line 190) with an inclusion regex; there is no per-source selector and no negative-topic filter beyond `corrigendum|tender|menu|navigation|contact|about us`.

**Fix:** per-source parser profiles (`rss | html-table | html-list`) with explicit selectors; require a *structural* signal (table row with organisation + deadline, or RSS `<item>`), not a keyword match on anchor text; add negative topics (`time table|timetable|admit card? no|date sheet|syllabus pdf|answer key pdf|admission|result of university`).

---

#### F18 · P1 — URL validation is copy-pasted with gaps
`/^https?:$/` appears in `parseHtmlToJobs:196`, `supportsEnrichment:35`, `enrichJobDetail:671`, `llmBridge:36/64`, `aggregator:728/907/918`. There is **no** shared guard, and none of them reject:
- IP literals / private hosts (`127.0.0.1`, `10.`, `169.254.169.254`, `[::1]`) — a redirect chain on an aggregator host can be pointed at link-local metadata;
- credentials in URL (`https://user:pass@host`) — also a good phishing signal;
- `http:` mixed content for `applyUrl` (accepted, then served on an HTTPS page);
- absurd lengths (no cap).

`enrichJobDetail` does bound redirects (`redirect: 'manual'`, ≤3 hops, protocol + `isAggregatorHost`) — that one is good. The rest need to adopt it.

---

#### F19 · P2 — Official sources are excluded from enrichment by construction
`supportsEnrichment` (32) requires `isAggregatorHost(hostname)` and rejects non-`/articles/` freejobalert pages. So a row whose `sourceUrl` is `upsc.gov.in` (the only kind that would give authoritative dates) can never be enriched.

---

### D. D1 persistence, schema, migrations

---

#### F20 · P0 — Nothing is ever deleted
`worker/index.ts` contains zero `DELETE` statements (verified). Consequences on live data: 61 `expired` rows are still returned by `GET /api/jobs` and counted in facets; every re-slugged job (F6) is a permanent duplicate; the table only grows.

`server/tests/worker.test.ts` still has `if (sql.startsWith('DELETE FROM jobs WHERE last_date'))` / `DELETE FROM jobs WHERE json_extract` branches (lines 86–89) that can never fire — a pruning regression with no coverage. (The two failing tests in this sandbox are unrelated: `spawnSync sqlite3 ENOENT`, see F25.)

---

#### F21 · P0 — Every `/api/jobs` request reads the whole table
`worker/index.ts:37`
```sql
SELECT data FROM jobs [WHERE …]
```
There is no `LIMIT`. Live: 2,254 rows × ~600 B ≈ **1.3 MB of JSON parsed per request**, then `filterJobs` runs, then an optional `MiniSearch` build (`filterEngine.ts:11-15`, 45 ms at n=2,193), then serialisation of everything that matched.

- `?limit=2` is ignored — verified live: the response contained the full corpus.
- D1 bills **rows read per row scanned**. 2,254 rows/request against the free tier’s 5 M rows/day ⇒ **~2,200 requests/day** exhausts reads. Workers Free also caps CPU at **10 ms/invocation**; `JSON.parse` + filter on 1.3 MB is far past that (Paid plan, 30 s, hides it).
- Cloudflare added a **50 MB query-result cap** (effective 2026-11-04); the current shape has ~38× headroom but no structural bound.

---

#### F22 · P0 — Write amplification exceeds the free write budget
Per sync (`worker/index.ts:58-59`), the batch contains:
- one `INSERT … ON CONFLICT` **per job** — `INSERT` writes the row **plus one entry per index touched**; the table has 4 indexes, all of whose columns are supplied (`status`, `state`, `category`, `last_date`) ⇒ **5 rows written per job** × 2,254 ≈ **11,270**;
- one blanket `UPDATE jobs SET status = CASE … , data = json_set(data,'$.status', …)` over *every* dated row, regardless of whether the status changed ⇒ ≈ **2,254 × 2** (table + `status` index) ≈ **4,500**;
- portal statuses + trending: negligible.

**≈ 15,000–16,000 rows written per sync.** The cron is `0 */2 * * *` (`.github/workflows/sync-jobs.yml`) ⇒ **12 syncs/day ≈ 186,000 rows written/day**, against a **100,000/day** free-plan limit. When it is hit, *all D1 writes on the account fail* until 00:00 UTC — the sync then silently stops updating, which is exactly the “worked yesterday” failure mode.

**Fix:** upsert only rows whose `content_hash` changed; make the status recalculation a targeted `UPDATE … WHERE status <> <new status>`; and drop the redundant single-column indexes (F23).

---

#### F23 · P1 — The hot filter cannot use an index, and the indexes are the wrong shape
Measured with the exact SQL from `worker/index.ts` against `0001_init.sql`:

| Query | Plan |
|---|---|
| `WHERE status = ? COLLATE NOCASE` | `SEARCH jobs USING INDEX jobs_status_idx` ✅ |
| `WHERE category COLLATE NOCASE IN (?,?)` | `SEARCH jobs USING INDEX jobs_category_idx` ✅ |
| `WHERE (state=? OR state=? OR json_extract(data,'$.level')='national') AND category IN (?)` | index on `category` only (post-filter on the OR) ⚠️ |
| `WHERE (state=? OR state=? OR json_extract(…))` — **the common `?state=` path** | **`SCAN jobs`** ❌ |
| `WHERE status=? ORDER BY last_date LIMIT 20` | index scan, but no `(status, last_date)` composite ⇒ sort/merge |
| default (no params) | `SCAN jobs` |

`level` lives only inside the JSON blob, so it can never be indexed. Live effect: `?state=Bihar` matched **3,000/3,000** rows in the synthetic 3,000-row test and returned the whole national corpus in production.

**Fix:** promote `level`, `posted_at`, `org_id`, `notice_type` to real columns; index `(state, level, last_date)`, `(status, last_date)`, `(posted_at DESC, id)`; use `state = :state OR (:includeNational = 1 AND level = 'national')` with `level` as a column so the post-filter is indexable.

---

#### F24 · P1 — Three status implementations, two sources of truth
| Rule set | Where | Past deadline ⇒ |
|---|---|---|
| `updateStatus` | `aggregator.ts:130` | `unverified` |
| `expired()` | `aggregator.ts:145` | row dropped when `< -30 days` |
| D1 `UPDATE … CASE` | `worker/index.ts:59` | `expired` |
| Filter semantics | `filterEngine.ts:17` | treats `'closed'`/`'expired'` (neither in `JobStatus`) |

Status is stored **twice** (column + `json_set(data,'$.status')`) and updated by different code on every cycle ⇒ flapping between `unverified` and `expired`, and a live distribution of 41% `closing_soon` that no human would accept. The D1 rule also uses string comparison on `last_date`, which is only sound while the value is `YYYY-MM-DD` (mixed ISO timestamps survive by luck, verified: `'2026-12-07T09:00:00Z' < '2026-12-07'` = 0).

**Fix:** one implementation, in TypeScript, executed at sync time; `status` derived, stored once, never `json_set`-rewritten.

---

#### F25 · P1 — Migration/CI hygiene
- Only `migrations/0001_init.sql`; no schema-version record, no `d1 migrations list` gate in `.github/workflows/sync-jobs.yml`, no `--local` run in CI ⇒ a schema change can ship before the migration is applied.
- `wrangler.jsonc` declares the **same database twice** (`DB` and `bharat_exam_radar_db`). Harmless today, confusing forever; one of them will be bound to the wrong id eventually.
- Tests shell out to the `sqlite3` CLI (`worker.test.ts:26,123`), which is absent in a clean runner here: **2/12 tests fail with `spawnSync sqlite3 ENOENT`**. Node 22 ships `node:sqlite`; this audit used it successfully for the query plans.

---

#### F26 · P2 — No idempotency, no audit, no sync bookkeeping
`POST /api/sync` is ~2,215 statements in one atomic batch: 30 s limit for the whole batch, and **one bad statement rolls back the entire sync** (D1 has no `BEGIN`/savepoints). There is no `syncId`, no `sync_runs` row, no “last successful sync” persisted (the Worker reconstructs it from `portal_statuses.data`), and no way to answer “what changed in the last 6 hours”.

---

#### F27 · P2 — `/api/meta` recomputes everything per request
`worker/index.ts:47` reads all jobs + all portal statuses + trending, then computes 6 facet maps and 4 KPIs in JS on every call. This is a snapshot, not a query: it should be materialised at sync time.

---

### E. Express ↔ Worker parity

| Route | `server/index.ts` | `worker/index.ts` | Verdict |
|---|---|---|---|
| `GET /api/health` | `{status:'ok'}` | `{status:'ok'}` | parity (no DB/last-sync info either side) |
| `GET /api/jobs` | JSON array; `bookmarkedOnly` supported; no pagination; **no** cache header | JSON array; `bookmarkedOnly` → **400**; no pagination; `Cache-Control: public, max-age=300` | **drift** (params + headers) |
| `GET /api/jobs/:id` | **enriches on read** (fetch + LLM, writes store), 404 JSON | returns stored row only, 404 JSON | **drift** — a GET that mutates and can take ~75 s |
| `GET /api/meta` | facets from store; statuses from store or `getInitialPortalStatuses()` | same shape; fallback to a **duplicated** `defaultPortalStatuses()` (worker:9) | **drift risk** (two registries) |
| `GET/POST/DELETE /api/bookmarks` | implemented | **404** | intentional (client migrates to localStorage on 404/405/501 — `client/src/api.ts:3`) but undocumented in the API surface |
| `GET/PUT /api/profile` | implemented | **404** | same |
| `POST /api/sync` | **no auth**; runs 12 outbound fetches + full store rewrite inline; returns `{jobs, portalStatuses, trending}` (full corpus) | `Bearer SYNC_SECRET`; returns `{jobs: <number>, portalStatuses: <number>}` | **incompatible contract on the same path** |
| `OPTIONS *` | handled by `cors()` | 404 | drift |
| Any method mismatch | Express 404 HTML | Worker 404 JSON | inconsistent |

#### F28 · P0 — Unauthenticated `/api/sync` on Express is a remote amplifier
`server/index.ts:24` accepts any anonymous `POST /api/sync`, then performs 12 outbound portal fetches (10 s timeout each) plus enrichment, and returns the entire job array. One request ⇒ ~12 upstream fetches and a full store rewrite; the endpoint is also the only thing that clears `syncInFlight`. Trivial resource-exhaustion vector and a way to hammer third-party portals from your IP.

#### F29 · P1 — No pagination contract anywhere
Neither implementation supports `limit`, `offset`, `cursor`, or field projection, and neither documents a maximum payload. Clients must download the corpus to render 20 cards. This is the single largest lever on D1 rows-read, Worker CPU and time-to-first-card.

#### F30 · P1 — Caching is applied to the wrong endpoints
`Cache-Control` exists only on `GET /api/jobs` (Worker). `/api/meta` (full scan, 3 queries) and `/api/jobs/:id` get none. No `ETag`, no `Vary`, no `stale-while-revalidate`, no CORS headers on the Worker (Express has `cors()`), and `/api/sync` is (correctly) uncached. Meanwhile the client explicitly requests `cache: 'no-store'` for `/jobs` on the CF deploy (`client/src/api.ts:277`), so the one header that exists is bypassed by the primary consumer.

#### F31 · P2 — Error handling is not a contract
No JSON error envelope, no error codes. Express falls through to its default HTML error page (`next(e)` with no error middleware); the Worker lets D1 exceptions escape to a platform 500 (`text/plain`). A client cannot distinguish “bad filter” from “D1 limit exceeded”.

#### F32 · P2 — Type drift at the D1 boundary
`worker/index.ts:4-6` hand-rolls `Statement`/`Database` instead of using `@cloudflare/workers-types` (`D1Database`, `D1Result`). Consequence: `meta.changes`, `meta.rows_read`, `batch` result shapes and `run()` are untyped — and nothing catches a SQL/schema mismatch at build time.

---

### F. Worker-compatible library footprint

Measured from the installed tree:

| Package | On disk | `node:` imports | Worker-viable |
|---|---|---|---|
| `cheerio` | 1.5 MB (+`parse5` 1.6 MB, `undici` 2.2 MB) | **`node:stream`, `undici`** (`dist/esm/index.js:11`) | **No** — needs `nodejs_compat`, pulls a Node HTTP client |
| `linkedom` | 4.8 MB | **none** | **Yes** — ships a dedicated `./worker` export |
| `@mozilla/readability` | 192 KB | none | Yes (needs a DOM; CPU-heavy) |
| `chrono-node` | 8.6 MB | none | Yes, but heavy for a 10 ms CPU budget |
| `minisearch` | 873 KB | none | Yes (already used in the Worker) |
| `parse5` | 1.6 MB | none | Yes (if you need a real HTML5 parse) |

Recommendation in §5.6: **do not move `cheerio` into the Worker** (it is the only one that cannot run there without `nodejs_compat`); use the platform’s native `HTMLRewriter` instead.

---

## 3. Prioritised upgrade proposals

### P0 — data correctness + cost cliffs (do first, in this order)

| # | Change | Files | Why now |
|---|---|---|---|
| P0-1 | **Introduce `exam_id` + `notice_type` + `lifecycle`**; stop using `status` for phases | `migrations/0002`, `aggregator.ts`, `types.ts` | unblocks F1/F2/F3/F8 — every other fix depends on having an exam identity |
| P0-2 | **Org registry + deterministic extraction**; never emit a category as `organization` | new `server/services/organizations.ts`, `aggregator.ts:51-63,208-220` | fixes F9, F10, F12, F14 and the national collapse |
| P0-3 | **Recompute `level`/`state` from `org.kind`** each sync; backfill the 2,063 rows | `aggregator.ts:215,454` + `migrations/0003_backfill` | F5/F11 — classifier fixes are invisible until this lands |
| P0-4 | **Add pruning** (retention windows by `notice_type`) in the Worker sync | `worker/index.ts:51-64` | F6/F20; restores the invariant `worker.test.ts` was written for |
| P0-5 | **Diff-based upsert** (only changed rows) + targeted status `UPDATE`; drop 2 indexes | `worker/index.ts:58-59`, `migrations/0002` | F22 — currently over the free write budget by ~1.9× |
| P0-6 | **Paginate `GET /api/jobs`** (`limit` default 100 / max 500 + keyset cursor) | `worker/index.ts:37-39`, `server/index.ts:11` | F21/F29 — 1.3 MB → ~60 KB per request |
| P0-7 | **Delete or authenticate `/api/sync` on Express**; make the Worker the reference contract | `server/index.ts:24` | F28 |
| P0-8 | **Replace dead sources**: drop `sarkariresult`/`rojgarresult` (403), add SSC + UPSC + `indgovtjobs` RSS; drop the 6 freejobalert state hubs | `aggregator.ts:9`, `worker/index.ts:9` | F15/F16/F17 |

### P1 — scale, correctness hardening

| # | Change | Why |
|---|---|---|
| P1-1 | Materialise `meta` (facets/KPIs) at sync time; `ETag: W/"<sync_id>"` + `304` | F27/F30 — removes a full scan per page load |
| P1-2 | One shared `isSafeHttpUrl()` (protocol allow-list, no credentials, no private/IP hosts, ≤2048 chars, https upgrade where possible) used by all 7 call sites | F18 |
| P1-3 | Per-source parser profiles (`rss`/`html-table`/`html-list` with explicit selectors) + negative-topic list | F17 |
| P1-4 | Single status implementation in TS; store once; `WHERE status <> new` | F24 |
| P1-5 | Deterministic union-find grouping (drop the O(n²) scans); benchmark asserts < 50 ms at 2,500 rows | F4/F7 (measured 236 + 780 ms today) |
| P1-6 | `sync_runs` + `syncId` idempotency; chunk into ≤500-statement batches with retry | F26 |
| P1-7 | Align Worker/Express: shared route handlers over a `DataSource` interface; JSON error envelope (`{error:{code,message}}`); `405`; `HEAD`; CORS on Worker | F29–F31 |
| P1-8 | Move `GET /api/jobs/:id` enrichment to sync; expose `?enrich=1` explicitly | F31/parity — non-idempotent GET, 75 s client timeout |
| P1-9 | Org-consistency guard on LLM output | F8 |

### P2 — hygiene

| # | Change |
|---|---|
| P2-1 | Remove duplicate D1 binding in `wrangler.jsonc`; add `migrations apply --local` + `d1 migrations list` to CI |
| P2-2 | `@cloudflare/workers-types` in `worker/index.ts`; delete hand-rolled `Statement`/`Database` |
| P2-3 | Replace `sqlite3` CLI in tests with `node:sqlite` (verified working here) — fixes the 2 failing tests |
| P2-4 | Fix `README.md` source list (claims 13 sources, code has 12, 10 of them one origin) and remove dead `BPSC/BSSC/CSBC/…` branches |
| P2-5 | Guard the prefix→organisation heuristic (≤6 words, no `(`, must look like a name) |
| P2-6 | Add `updated_at`, `content_hash`, `etag` columns; expose `Last-Modified` |

---

## 4. Exact schema, API and data-flow changes

### 4.1 Data model

Three concepts, three tables:

```
organizations (body registry, ~150 rows, static + seeded)
      │ 1
      │ n
    exams  (canonical exam + cycle, e.g. 'bssc:stenographer:2026')
      │ 1
      │ n
    notices (was: jobs) — one row per published notice/phase
```

`jobs` stays the physical table (lowest-risk migration); it gains the columns that make it a *notice*.

```sql
-- migrations/0002_canonical_exams.sql
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS organizations (
  id            TEXT PRIMARY KEY,              -- 'bssc'
  name          TEXT NOT NULL,                 -- 'Bihar Staff Selection Commission'
  short_name    TEXT NOT NULL,                 -- 'BSSC'
  kind          TEXT NOT NULL,                 -- central_commission | state_commission | psu |
                                               -- ministry | bank | police_force | court | university |
                                               -- hospital | local_body | unknown
  state         TEXT NOT NULL DEFAULT '',      -- '' for central bodies
  official_url  TEXT NOT NULL DEFAULT '',
  updated_at    TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS exams (
  id             TEXT PRIMARY KEY,             -- '<org_id>:<exam_slug>:<cycle>'
  org_id         TEXT NOT NULL REFERENCES organizations(id),
  exam_slug      TEXT NOT NULL,                -- 'stenographer'
  cycle          TEXT NOT NULL,                -- '2026'
  title          TEXT NOT NULL,
  state          TEXT NOT NULL DEFAULT '',
  level          TEXT NOT NULL DEFAULT 'unknown', -- national | state | unknown
  category       TEXT NOT NULL DEFAULT 'State Govt',
  first_seen_at  TEXT NOT NULL,
  last_notice_at TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS exams_identity_idx ON exams(org_id, exam_slug, cycle);
CREATE INDEX        IF NOT EXISTS exams_state_idx    ON exams(state COLLATE NOCASE, level);

-- jobs → notices (additive; keeps `data` for the existing JSON API)
ALTER TABLE jobs ADD COLUMN exam_id      TEXT NOT NULL DEFAULT '';
ALTER TABLE jobs ADD COLUMN org_id       TEXT NOT NULL DEFAULT '';
ALTER TABLE jobs ADD COLUMN notice_type  TEXT NOT NULL DEFAULT 'unknown';
ALTER TABLE jobs ADD COLUMN stage        TEXT NOT NULL DEFAULT '';  -- tier1|tier2|prelims|mains|pet|pst|dv|''
ALTER TABLE jobs ADD COLUMN lifecycle    TEXT NOT NULL DEFAULT 'unknown';
ALTER TABLE jobs ADD COLUMN level        TEXT NOT NULL DEFAULT 'unknown';  -- promoted out of JSON
ALTER TABLE jobs ADD COLUMN posted_at    TEXT NOT NULL DEFAULT '';
ALTER TABLE jobs ADD COLUMN content_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE jobs ADD COLUMN updated_at   TEXT NOT NULL DEFAULT '';

-- indexes shaped like the queries (replaces the 4 single-column ones for reads)
CREATE INDEX IF NOT EXISTS jobs_feed_idx     ON jobs(lifecycle, last_date, id);
CREATE INDEX IF NOT EXISTS jobs_state_feed_idx ON jobs(state COLLATE NOCASE, level, last_date, id);
CREATE INDEX IF NOT EXISTS jobs_cat_feed_idx  ON jobs(category COLLATE NOCASE, last_date, id);
CREATE INDEX IF NOT EXISTS jobs_posted_idx    ON jobs(posted_at DESC, id);
CREATE INDEX IF NOT EXISTS jobs_exam_idx      ON jobs(exam_id, notice_type);

CREATE TABLE IF NOT EXISTS sync_runs (
  id            TEXT PRIMARY KEY,              -- client-supplied syncId (idempotency key)
  started_at    TEXT NOT NULL,
  finished_at   TEXT NOT NULL DEFAULT '',
  jobs_upserted INTEGER NOT NULL DEFAULT 0,
  jobs_deleted  INTEGER NOT NULL DEFAULT 0,
  errors_json   TEXT NOT NULL DEFAULT '[]'
);

-- FTS5 is available on D1; replaces the per-request MiniSearch build for `q`
CREATE VIRTUAL TABLE IF NOT EXISTS jobs_fts USING fts5(
  id UNINDEXED, title, organization, summary, advt_no, tokenize = 'unicode61'
);
```

Notes tied to measured limits: a row must stay under **2 MB**; a statement under **100 KB**; **100 bound parameters per statement** (so batch inserts of ≤16 rows × 6 columns); the whole `batch()` must finish in **30 s** and is atomic.

### 4.2 Organisation registry & deterministic extraction

New `server/services/organizations.ts` (pure data + functions, no `fs`, no network — safe in the Worker):

```ts
export interface Org { id: string; name: string; short: string;
                       kind: 'central_commission' | 'state_commission' | 'psu' | 'ministry' |
                             'bank' | 'police_force' | 'court' | 'university' | 'hospital' |
                             'local_body' | 'unknown';
                       state: string; official: string; aliases: string[] }

export const ORGS: Org[] = [
  { id:'upsc',  name:'Union Public Service Commission', short:'UPSC', kind:'central_commission', state:'', official:'https://upsc.gov.in', aliases:['upsc','union public service commission'] },
  { id:'ssc',   name:'Staff Selection Commission',     short:'SSC',  kind:'central_commission', state:'', official:'https://ssc.gov.in',  aliases:['ssc','staff selection commission'] },
  { id:'bssc',  name:'Bihar Staff Selection Commission',short:'BSSC',kind:'state_commission',   state:'Bihar', official:'https://bssc.bihar.gov.in', aliases:['bssc','bihar staff selection commission'] },
  { id:'bpsc',  name:'Bihar Public Service Commission', short:'BPSC',kind:'state_commission',   state:'Bihar', official:'https://bpsc.bihar.gov.in', aliases:['bpsc','bihar public service commission'] },
  { id:'ibps',  name:'Institute of Banking Personnel Selection', short:'IBPS', kind:'central_commission', state:'', official:'https://www.ibps.in', aliases:['ibps'] },
  { id:'rrb',   name:'Railway Recruitment Board',      short:'RRB',  kind:'central_commission', state:'', official:'https://indianrailways.gov.in', aliases:['rrb','railway recruitment board'] },
  // … ~150 entries: state PSCs, SSC-equivalents, PSUs, central armed police, ministries
];

// single alternation, longest alias first, compiled once at module scope
export function matchOrg(text: string): { org: Org; matched: string } | undefined
export function inferState(text: string, org?: Org): { state: string; confidence: 'high'|'low' }
export function inferLevel(org: Org | undefined, state: string): 'national' | 'state' | 'unknown'
```

Extraction order in `parseHtmlToJobs` (replacing lines 208–220):
1. `matchOrg(title)` — longest alias wins (`BSSC` before `SSC`; both are anchored with `(?<![\p{L}\p{N}])…(?![\p{L}\p{N}])`).
2. If no hit, take the title prefix before the first generic marker (`Recruitment|Notification|Online Form|Vacancy|Apply Online|Exam|Result|Admit Card|Interview`) and re-run `matchOrg` on it.
3. If still no hit, use JSON-LD `hiringOrganization.name` **only if** it shares ≥1 non-generic token with the title.
4. Otherwise `org_id = ''`, `organization = ''`, `organizationConfidence = 'low'` — **never** a category label.
5. `state = org.state || inferState(title).state || ''`; `level = org.kind === 'central_commission' || org.kind === 'ministry' ? 'national' : org.state ? 'state' : 'unknown'`.
6. Category is a *vote* over title + `org.kind` + source profile, with a confidence floor; below it, `State Govt` + `categoryConfidence:'low'`.

Expected effect on the current corpus: `All India` drops from 91.5% toward the true share of central notices (live feed suggests 15–35%), `State Govt` from 67.8% toward ~25%, and the state facet becomes usable.

### 4.3 Canonicalisation algorithm (single implementation, shared)

```ts
// server/services/canonical.ts — pure, no I/O, Worker-safe
export function examKey(n: { orgId: string; title: string; year: string }): string;      // 'bssc|stenographer|2026'
export function noticeType(title: string, url: string): NoticeType;                       // ordered rules, first match wins
export function stage(title: string): string;                                            // 'tier1' | 'dv' | ''
export function fingerprint(n: { examId: string; noticeType: string; stage: string }): string;
```

`noticeType` rule order (first match wins, so a result never becomes a notification):
`answer_key` → `admit_card|hall_ticket|intimation_slip|city_slip` → `result|merit_list|score_card|cut_off` → `syllabus` → `corrigendum` → `exam_date|schedule|time_table` → `dv|document_verification|interview` → `notification|recruitment|online_form|apply` → `unknown`.

Grouping ladder (each step O(1) with a Map):
1. canonical URL (existing `canonicalSourceUrl`),
2. `sourceUrl` after deploy-host normalisation (scheme → `https:`, strip `#`, strip trailing `/`, strip `utm_*`/`?ref=`),
3. same `exam_id` + `notice_type` + `stage` (cross-aggregator duplicates),
4. same `exam_id` + `notice_type`, `|Δpublished_at| ≤ 3 days` and title similarity ≥ 0.6 (FJA re-slugs).

Merging within a group: prefer `official` > `aggregator` source; prefer the newest `dateModified`; field-level fill-in only from sources whose `org_id` matches (kills F8-style contamination).

### 4.4 Backfill (one migration, chunked)

```sql
-- migrations/0003_backfill_exams.sql (conceptual; the classifier runs in TS via a one-off script)
-- 1. seed organizations from the static registry (INSERT OR REPLACE)
-- 2. for each distinct org alias found in jobs.data.organization/title → set org_id/exam_id/notice_type
-- 3. recompute level/state from org.kind (this is what un-breaks the 2,063 national rows)
-- 4. rebuild jobs_fts from the surviving rows
-- 5. DELETE expired/unmatched rows older than retention (see below)
```

Run it as a `wrangler d1 execute --file` in ≤500-row batches; verify with `SELECT level, COUNT(*) FROM jobs GROUP BY level` before/after.

### 4.5 API contract (single source of truth)

```http
GET /api/jobs
  ?q=&state=&category=&status=&level=&center=&qualification=&age=&sort=
  &includeNational=true&hideExpired=true
  &limit=100&cursor=<opaque>            # NEW (default 100, max 500)
Response: 200 application/json
  JobPosting[]                          # unchanged shape → no client change required
  X-Total-Count: 2254
  X-Next-Cursor: <opaque>
  ETag: W/"<sync_id>"
  Cache-Control: public, max-age=120, stale-while-revalidate=300

GET /api/meta
  200 { facets, states, examCenters, portalStatuses, trending, kpis, sync: { id, finishedAt } }
  ETag: W/"<sync_id>"  Cache-Control: public, max-age=300, stale-while-revalidate=86400

GET /api/jobs/:id
  200 JobPosting | 404 {"error":{"code":"NOT_FOUND","message":"Job not found"}}
  read-only; `?enrich=true` opt-in (Express only), still never mutating by default

POST /api/sync                       Authorization: Bearer $SYNC_SECRET   (both implementations)
  { syncId, jobs: JobPosting[], exams: Exam[], portalStatuses: PortalStatus[], trending: Trending[] }
  200 { syncId, upserted, deleted, skipped, portals: {ok, failed} }
  409 when syncId was already applied (idempotent replay)

GET /api/sync/status
  200 { lastRunId, finishedAt, counts, errors }
```

Error envelope everywhere (including uncaught exceptions):
```json
{ "error": { "code": "D1_LIMIT_EXCEEDED", "message": "…" } }
```

### 4.6 Query rewrites (the ones that matter)

**Feed (index-usable, bounded):**
```sql
SELECT data FROM jobs
WHERE (:state   IS NULL OR state COLLATE NOCASE = :state
       OR (:include_national = 1 AND level = 'national'))
  AND (:status  IS NULL OR lifecycle = :status)
  AND (:category IS NULL OR category COLLATE NOCASE = :category)
  AND (:hide_expired = 0 OR lifecycle <> 'closed')
  AND (:cursor_date IS NULL OR (last_date > :cursor_date
       OR (last_date = :cursor_date AND id > :cursor_id)))
ORDER BY last_date, id
LIMIT :limit + 1;
```
`level` is now a column, so the `OR` branch is indexable — verified plan target: `SEARCH jobs USING INDEX jobs_state_feed_idx`.

**Meta (materialised at sync):**
```sql
-- computed once per sync, written to meta
INSERT INTO meta(key, value) VALUES ('snapshot', json_object(
  'syncId', ?, 'facets', json(?), 'kpis', json(?))) 
ON CONFLICT(key) DO UPDATE SET value = excluded.value;
-- read path: one row
SELECT value FROM meta WHERE key = 'snapshot';
```

**Sync (diff-based):** compute `content_hash = sha256(JSON.stringify([title, org_id, lastDate, notice_type, stage, vacancies, updatedAt]))` in TS; send only changed rows; then
```sql
UPDATE jobs SET lifecycle = ?, data = ? , content_hash = ?, updated_at = ? WHERE id = ?;
-- and status recalculation only where it changes:
UPDATE jobs SET lifecycle = CASE … END, data = json_set(data,'$.lifecycle', CASE … END)
WHERE id IN (SELECT id FROM jobs WHERE lifecycle <> CASE … END);
```

**Retention (pruning, replaces the missing `DELETE`s):**
```sql
DELETE FROM jobs
WHERE exam_id <> ''
  AND notice_type = 'notification'
  AND lifecycle = 'closed' AND last_date < date('now','-120 days');
DELETE FROM jobs
WHERE notice_type IN ('admit_card','answer_key','result')
  AND posted_at <> '' AND posted_at < date('now','-400 days');
-- bookmarked ids are re-inserted by the sync client (already implemented in sync-cf.ts)
```

### 4.7 Target data flow

```
GitHub Action (every 2h)
  └─ Node: fetch sources → parse (cheerio, per-source profiles)
           → canonicalise (org registry → exam_id → notice_type → lifecycle)
           → content_hash diff  ──────────────┐
                                              ▼
                                 POST /api/sync (Bearer, syncId)
                                              │
                                    Worker: chunked batches (≤500 stmts)
                                              │
                    ┌─────────────────────────┴───────────────────────┐
                    ▼                                                 ▼
              jobs / exams / organizations                     meta('snapshot'), sync_runs
                    │                                                 │
      GET /api/jobs (keyset, ETag, ≤500 rows)            GET /api/meta (single row + ETag)
                    ▼
          Cloudflare edge cache (s-maxage)  →  React client
```
The Worker becomes a **read-only edge over a precomputed model**; all parsing, classification and enrichment stay in the Node job where CPU is not 10 ms.

---

## 5. Verification plan

1. **Golden fixtures** (new `server/tests/canonical.test.ts`): 10 real multi-phase exams — UPSC CSE 2026 (notification → admit card → prelims → mains → result → answer key), SSC CGL, BPSC 71st, BSSC Stenographer, RRB NTPC. Assert exactly **1 exam and N notices**, with `notice_type` in the expected order. These are the tests that would have caught F1.
2. **Org registry** (`server/tests/organizations.test.ts`): assert `matchOrg('BSSC Stenographer …').id === 'bssc'` (not `ssc`); no `organization` may equal an `ExamCategory` value — a one-line invariant test that permanently kills F9.
3. **Level/state**: property test — for every fixture, `level === 'national'` ⇔ `org.kind ∈ {central_commission, ministry}` or an explicit “All India” token; snapshot `SELECT level, COUNT(*)` ratios and fail if national > 40%.
4. **D1 plans**: with `node:sqlite`, `EXPLAIN QUERY PLAN` each emitted statement; assert no `SCAN jobs` on the feed path and that the meta read is index/rowid lookup. (This audit used exactly this harness.)
5. **Row budget**: unit-test that `POST /api/sync` writes ≤ 1.2 × changed rows, and that `GET /api/jobs` reads ≤ `limit` rows (`meta.rows_read` in the Worker response).
6. **URL safety**: table-driven test over `javascript:`, `data:`, `http://169.254.169.254/`, `http://user:pass@host`, `//evil`, >2048 chars.
7. **Parity**: one test file that invokes both the Express handler and the Worker handler with the same request and diffs the JSON (excluding enrichment), so drift becomes a test failure rather than a discovery.

---

## 6. Appendix — raw evidence

**Live `/api/meta` facets (2026-12-07):**
```
state:  All India 2063 · Tamil Nadu 35 · Bihar 22 · Delhi 18 · Kerala 17 · Rajasthan 17 · Karnataka 15
category: State Govt 1529 · Medical 248 · Teaching 208 · PSU 94 · Judiciary 83 · Police 29 · Banking 25
status: active 1127 · closing_soon 926 · unverified 80 · expired 61 · admit_card 32 · result 19 · answer_key 7
examCenter: Patna 2085 · Delhi NCR 2081 · Jaipur 2080 · Mumbai 2072 · Lucknow 2072  ← fabricated (F12)
portals: 10 ok / sarkari-result error HTTP 403 / rojgar-result error HTTP 403
kpis: activeJobs 2053, closingThisWeek 926, totalVacancies 94270, portalsLive 10
```

**Live `/api/jobs` samples showing the org/level defect:**
```
{ title:"NABARD Development Assistant Score Card & Cut Off 2026 Out",
  organization:"Banking", category:"Banking", level:"national", state:"All India" }

{ title:"BSSC Stenographer City Intimation Slip 2026",
  organization:"SSC", category:"SSC", level:"national", state:"All India",
  sourcePortal:"FreeJobAlert BIHAR", notificationUrl:"https://bssc.bihar.gov.in/…pdf" }

{ title:"BSF HC RO / RM PET / PST Result 2026",
  organization:"Central Govt", category:"State Govt", level:"national" }

{ title:"TNRD Villupuram Village Panchayat Secretary Online Form 2026 (80 Vacancy)",
  organization:"TNRD Villupuram Village Panchayat Secretary Online Form 2026 (80" }
```

**Benchmarks (Node 22.22, this repo, `n=2,193` rows):**
```
normalizeJobs      107 ms   (runs on every readStore())
deduplicateJobs    236 ms   (runs twice per sync)
mergeSyncedJobs    780 ms   (runs twice per sync)
filterJobs(q)       45 ms   (MiniSearch rebuilt per request)
filterJobs(no q)     1 ms
```

**Query plans (exact SQL from `worker/index.ts`):**
```
(state=? OR state=? OR json_extract(data,'$.level')='national')            → SCAN jobs
(state=? OR state=? OR json_extract(…)) AND category IN (?)                → SEARCH jobs USING INDEX jobs_category_idx
UPDATE jobs SET status = CASE … (blanket recalculation)                    → SCAN jobs
state=Bihar match count on a 3,000-row synthetic table                     → 3000 / 3000
```

**Test run:**
```
npx vitest run server/tests/worker.test.ts
  Tests  2 failed | 10 passed (12)
  both failures: spawnSync sqlite3 ENOENT   (tooling gap, not logic)
```

**Library probe:**
```
cheerio                → imports node:stream, undici   (dist/esm/index.js:11)  ⇒ not Worker-safe as-is
linkedom               → no node: imports, ships ./worker export               ⇒ Worker-safe
chrono-node 8.6 MB · minisearch 873 KB · readability 192 KB → no node: imports
```

---

## 7. One-paragraph summary for a PR description

> `organization` is a category label, so `nationalPattern` re-classifies 91.5% of the corpus as national and the state filter becomes a no-op; identity is `sha256(url)`, so exam phases cannot be grouped and re-slugged notices duplicate forever; the Worker never deletes, never paginates, and reads the whole table (2,254 rows) on every request while writing ~15k rows per sync (≈186k/day against a 100k/day free-tier write budget). Fix the model (exam_id / notice_type / lifecycle / org registry), then paginate, prune, diff-upsert, and replace the two dead 403 sources with SSC + UPSC + an `indgovtjobs` RSS feed.
