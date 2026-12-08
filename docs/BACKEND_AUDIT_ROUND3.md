# Backend audit — Round 3 (`6289eb1`)

**Commit audited:** `6289eb1` `codex(fix-notices-href-test): implement task` (shallow clone; every line reference below is against this tree).
**Scope:** `server/*`, `worker/index.ts`, `migrations/*`. `client/*` and `scripts/sync-cf.ts` are out of scope for the patch list (mobile observations are recorded in §9 only).
**Method:** full read of the backend surface, plus a `tsx` harness that calls the real exported functions (`buildCanonicalExamKey`, `detectExamPhase`, `extractOrganization`, `shortNameFor`) directly, and a live `GET /api/meta` snapshot of the deployed build.

## 0. What this commit added

| New / changed | File | Size |
|---|---|---|
| Exam identity + phase | `server/services/canonicalExam.ts` (new) | 31 lines — `detectExamPhase:3`, `buildCanonicalExamKey:15`, `refreshCanonicalExam:28` |
| Organisation registry | `server/services/organization.ts` (rewritten) | 143 lines — `ORG_DICTIONARY:119`, `findOrganization:123`, `extractOrganization:134`, `shortNameFor:138` |
| Schema | `migrations/0002_exam_groups_and_indexes.sql` (new) | 6 `json_extract` indexes + `exam_groups` table |

The direction is right — identity, phase and organisation are exactly the three things that were missing. But all three are wired at the wrong layer, so **none of the four audit objectives is actually met yet**:

| Objective | Status | Why |
|---|---|---|
| Canonical grouping of multi-phase notices | ❌ | Every phase builds a *different* key (§1) |
| Dedupe of cross-aggregator duplicates | ❌ | Dedupe still keys on URL/`title+org`; `canonicalExamKey` is never used to merge (§6) |
| Deterministic organisation extraction | ⚠️ | Works for national bodies, misses every state board, invents orgs from title prefixes (§4) |
| D1 persistence / schema / limits | ❌ | `exam_groups` is dead schema; all six indexes are unusable; write pattern doubles the free-tier budget at n≈4.5k (§3, §5) |

---

## 1. P0 — the canonical key fragments every exam

`buildCanonicalExamKey` returns `organization \0 advtNo \0 strippedTitle` (`canonicalExam.ts:22-25`). Three independent parts make the key unstable:

**(a) `advtNo` is in the key.** Advert numbers are per-notification, and only some notices carry one. Verified:

```
BSSC notification | phase=notification | "bihar staff selection commission\0bssc stenographer 2026"
BSSC advt no      | phase=notification | "bihar staff selection commission\u000007 25\u0000bssc stenographer 2026"   ← different key
```

**(b) `organization` is the raw string, not a canonical id.** The same exam from two portals yields two keys:

```
IBPS PO (org "IBPS")                                  | "ibps\0ibps po 2026"
IBPS PO (org "Institute of Banking Personnel Selection") | "institute of banking personnel selection\0ibps po 2026"
```

This is precisely the cross-aggregator case the key was added to solve, and it fails on it.

**(c) Stage words survive the strip list** (`canonicalExam.ts:20`), which only removes *document-type* words (`admit card`, `result`, `answer key`, `syllabus`, `cut off`, `merit list`, `out`, `extended`, `revised`, `recruitment`, `notification`, `online form`) — never *stage* words:

```
SSC CGL notification | "ssc\0ssc cgl 2026"
SSC CGL final result | "ssc\0ssc cgl 2026 final"          ← 2 keys
UPSC CSE notification| "upsc\0upsc cse 2026"
UPSC CSE prelims     | "upsc\0upsc cse prelims 2026"      ← 3 keys
UPSC CSE mains       | "upsc\0upsc cse mains 2026"
BPSC 71st CCE        | "bpsc\0bpsc 71st cce 2026"
BPSC 71st mains res. | "bpsc\0bpsc 71st mains 2026"       ← 3 keys
BPSC 71st DV schedule| "bpsc\0bpsc 71st dv schedule 2026"
BSSC city slip       | "bihar staff selection commission\0bssc stenographer city intimation slip 2026"
```

So `canonicalExamKey` currently groups **exact-title duplicates only**. It is a stronger `jobKey`, not an exam identity. Because the phase is stripped into `examPhase` and the stage is left in the key, the phase rows of one exam land in different groups — the opposite of the requirement.

**Fix (normative):**
1. Key = `orgId \0 examSlug \0 cycle`, where
   - `orgId` = stable registry id (`shortName` of the matched registry entry, lowercased) — **never** the raw `organization` string; omit the segment entirely when the org is unknown;
   - `advtNo` is **removed** from the key (keep it as a field; use it only as a last-resort tiebreaker *within* a group when two rows share a phase);
   - `examSlug` strips **stage** words as well as document words: `prelims`, `preliminary`, `mains`, `tier (i|ii|iii|iv|1..4)`, `paper (i|ii|1..4)`, `cse`, `cce`, `cbt`, `pet`, `pst`, `dv`, `document verification`, `physical (test|efficiency)`, `trade test`, `skill test`, `typing test`, `interview`, `city intimation`, `intimation slip`, `exam city`, `exam date`, `exam calendar`, `eligibility status`, `admit card`, `call letter`, `result`, `answer key`, `score card`, `cut off`, `merit list`, `waiting list`, `final`, `revised`, `provisional`, `re-exam`;
   - `cycle` = the year only (`2026`), normalising `71st`/`71 st` to `71`, so `BPSC 71st CCE 2026` and `BPSC 71st Mains Result 2026` agree.
2. `detectExamPhase` must run **before** the key is built and its match must be removed positionally from the slug (not by a second, divergent regex list).
3. Add `examStage` (`prelims|mains|tier1..|dv|pet|pst|interview|final|''`) and `phaseRank` (`notification=0, syllabus=1, admit_card=2, exam=3, answer_key=4, result=5`) so a group can be ordered chronologically and the "latest phase" is computable without date parsing.
4. Unit-test the matrix above as a single table: *every row of one exam must produce one key*.

---

## 2. P0 — the gate still drops real document notices

Reproduced at this commit with the shipped parser on the live title set (13 real rows, single-anchor harness):

| Title | Outcome | Why |
|---|---|---|
| `BSSC Stenographer City Intimation Slip 2026` | **dropped** | `detectExamPhase` → `other` → `titleStatus` → `unverified`; no date, no vacancy, and `jobKeyword:193` has no `intimation slip` |
| `BPSC 71st DV Schedule 2026` | **dropped** | same; `dv schedule` unknown |
| `RSSB Forester City Intimation Slip 2026` | **dropped** | same **+** no org (`Rajasthan Staff Selection Board` missing from registry) |
| `AIIMS Bhubaneswar Eligibility Status 2026` | **dropped** | same; `eligibility status` unknown |
| `VMSBUTU BCA Odd Semester Time Table …` | dropped (correct) | university timetable, not a job |
| `Any Post Graduate Jobs` | **kept, org`=`"Any"`** | `genericLabel:192` is anchored `^…$`, so `any post graduate *jobs*` escapes; `inferredOrg:260` then takes the prefix `"Any"` |

Root cause is the same in both directions: `hasJobSignal:194` asks *"does the title look like a job?"* instead of *"is this a phase of a real exam?"*. `jobKeyword:193`, `genericLabel:192` and `detectExamPhase:3` are three overlapping, drifting vocabulary lists.

**Fix:** one classifier, one vocabulary.
- `detectExamPhase` gains: `city intimation (slip)?`, `exam city (details|slip)`, `intimation slip`, `dv (schedule|verification)`, `document verification`, `eligibility status`, `exam calendar`, `exam date (announced|out)`, `exam schedule`, `time table`, `interview call letter`, `waiting list`, `provisional (list|selection)`, `objection window`, `answer key challenge`, `marks`, `scorecard`.
- `titleStatus:198` returns the phase; the gate becomes `phase !== 'other' || hasStructuredSignal(...)`, so **any recognised phase passes regardless of dates/vacancies** (a phase notice legitimately has neither).
- `genericLabel` is replaced by a `STOPWORD_TITLES` set matched against the *prefix token* (`/^(?:any|all|latest|top|best|new)\b/`) plus the existing exact matches.
- Unknown-org rows are **kept** with `organization: ''` and a `needsOrg: true` flag — never dropped for that reason, and never given the prefix fallback.

---

## 3. P0 — `status` means two different things in Express and the Worker

`updateStatus` (`aggregator.ts:137-145`) writes `'unverified'` for a past deadline:

```ts
const days = daysLeft(job.lastDate);
if (days !== undefined && days < 0) { job.status = 'unverified'; return; }   // :141
```

The Worker's blanket recompute (`worker/index.ts:90`) writes `'expired'` for the same row:

```sql
CASE WHEN last_date != '' AND last_date < ? THEN 'expired' … END
```

Consequences, all observable:
1. **Same job, two states** depending on which side last wrote it. `/api/jobs?status=expired` returns rows on the Worker and `[]` on Express (Express has `unverified`).
2. `filterJobs:17` treats `unverified` as *not expired*, so `hideExpired=true` hides rows on the Worker and keeps them on Express — a silent result-set divergence for the default client query.
3. The Worker statement then "rescues" `unverified` rows with a five-`LIKE` title blacklist (`:90`, `NOT LIKE '%admit card%'` etc.) — a second, SQL-resident copy of the phase vocabulary that cannot agree with `detectExamPhase`.

**Fix:** one pure function, `decideStatus(job, todayIST): JobStatus`, in `server/services/lifecycle.ts`; `JobStatus` gains `'expired'` (currently written by D1 but absent from the union, `types.ts:5`); `updateStatus`, the Worker recompute and `filterJobs` all call it. Persist `last_date` only as the *input*, and never persist a derived status the other side will contradict — or persist it and delete the recompute entirely (status derived at write time on the sync path is enough once `expired` is in the union).

---

## 4. P1 — the organisation registry covers national bodies and almost no state boards

Verified against the shipped dictionary:

| Title | `extractOrganization` | Correct? |
|---|---|---|
| `Indian Bank Apprentice Recruitment 2026` | `Indian Bank` | ✅ |
| `Central Bank of India SO Recruitment 2026` | `Central Bank of India` (short `Central Bank`) | ✅ |
| `Airports Authority of India Junior Executive 2026` | `Airports Authority of India` (`AAI`) | ✅ |
| `SBI Clerk 2026` / `State Bank of India Clerk 2026` | `State Bank of India` (`SBI`) | ✅ both |
| `TNPSC Group 4 Recruitment 2026` | `Tamil Nadu Public Service Commission` | ✅ |
| `Bank of India Credit Officer Recruitment 2026` | **`undefined`** | ❌ `Bank of Baroda` is listed; `Bank of India` is not |
| `Repco Bank Clerk Recruitment 2026` | **`undefined`** | ❌ |
| `Rajasthan Staff Selection Board Forester Recruitment 2026` | **`undefined`** | ❌ `RSSB`/`RSMSSB` missing (and `rssb` exists only in the *state* regex, `aggregator.ts:47`) |
| `RSSB Forester City Intimation Slip 2026` | **`undefined`** | ❌ same |
| `MPSSB Teacher Exam Date 2025 Announced` | **`undefined`** | ❌ MP Staff Selection Board missing → state also falls to `All India` |
| `UP Police Constable Recruitment 2026` | **`undefined`** | ❌ `up police` is in the *state* list only |
| `Army Public School Teacher Recruitment 2026` | `Indian Army` | ❌ over-capture: an APS school is not the Army |
| `Any Post Graduate Jobs` | `undefined` (then `"Any"` via `inferredOrg`) | ❌ |

The registry has ~115 entries and is strong on PSUs/banks/central bodies, but the corpus is dominated by **state boards** (`State Govt` = 1,529 of 2,254 rows live). When the registry misses, `parseHtmlToJobs:260-262` invents an organisation from the title prefix:

```ts
const prefix = title.match(/^(.+?)(?:\s+(?:recruitment|vacanc(?:y|ies)|notification|exam|posts?|clerk)\b|\s*[-–—|])/i)?.[1]?.trim();
const organization = extractOrganization(title) ?? inferredOrg ?? (level === 'national' ? 'Central Govt' : 'State Govt');
```

which is where `"MPSSB Teacher"`, `"Any"` and 30-character title fragments come from. `shortNameFor:138-143` then re-runs `findOrganization` on that string and, failing, **echoes the garbage back** — so the org badge renders `"Any"`.

**Fix:**
1. Add a `STATE_BOARDS` block to `organizations` (RSSB/RSMSSB, MPSSB/MPESB, UPSSSC, UPPSC, UPPCL, BPSC, BSSC, BPSSC, CSBC, JSSC, JPSC, HSSC, HPSC, PSSSB, PPSC, OPSC, OSSC, WBPSC, WBSSC, KPSC, KEA, APPSC, TSPSC, TNPSC, TRB, GPSC, GSSSB, MPPSC, MPSC, MPSB, HPSSSB/HPSSC, UKSSSC, UKPSC, CGPSC, JKSSB, DSSSB, MCD, and the state police boards: `UP Police`, `MP Police`, `Rajasthan Police`, `Bihar Police`/CSBC, `Maharashtra Police`, `TNUSRB`, `Kolkata Police`), each with `shortName`, `state` and `level`, so org → state → level is derived, not guessed.
2. Delete `inferredOrg` entirely. Unknown org ⇒ `organization: ''`, `shortName: ''`, `needsOrg: true`; the UI already tolerates `''` (the card falls back to a level label).
3. `shortNameFor` returns the registry `shortName` or `''` — no `findOrganization` fallback, no echo.
4. Match on **longest** match (with a minimum length of 3) first, then earliest index, and require a leading word boundary — this fixes `Army Public School` → `Indian Army` (the APS pattern must win, or the Army pattern must exclude `army public school|army school|awes`).
5. Derive `state`/`level` from the registry entry when present and `state === 'All India'` was only the default (`aggregator.ts:254-258`, `512`), instead of defaulting unknown to national.

---

## 5. P1 — `exam_groups` is dead schema and all six new indexes are unusable

`migrations/0002_exam_groups_and_indexes.sql` adds:

```sql
CREATE INDEX jobs_level_idx  ON jobs(json_extract(data, '$.level'));
CREATE INDEX jobs_organization_idx ON jobs(json_extract(data, '$.organization'));
CREATE INDEX jobs_posted_at_idx ON jobs(json_extract(data, '$.postedAt'));
CREATE INDEX jobs_vacancies_idx ON jobs(json_extract(data, '$.vacancies'));
CREATE INDEX jobs_canonical_exam_key_idx ON jobs(json_extract(data, '$.canonicalExamKey'));
CREATE INDEX jobs_exam_phase_idx ON jobs(json_extract(data, '$.examPhase'));
CREATE TABLE exam_groups (canonical_exam_key TEXT PRIMARY KEY, phase_count INTEGER, updated_at TEXT);
```

* `exam_groups` is **never written and never read** — `grep -rn "exam_groups"` matches only the migration. `phase_count` is never computed.
* The Worker queries only `status`, `state`, `category`, `last_date`, `id` (`worker/index.ts:63,69,89`) and never `json_extract(data,'$.level')` outside the *expression* at `:57`.
* Where the Worker does compare a JSON expression, it appends `COLLATE NOCASE` (`:57`): `json_extract(data,'$.level') = 'national' COLLATE NOCASE`. SQLite can only use an expression index when the expression *and its collation* match exactly, so `jobs_level_idx` is never chosen. The other five are never referenced at all.

Net effect: **six extra B-tree writes per upsert, zero read benefit.** Either materialise or drop.

**Fix (migration `0003`):**
```sql
-- generated columns give real, indexable, collation-free filters
ALTER TABLE jobs ADD COLUMN level TEXT     GENERATED ALWAYS AS (json_extract(data, '$.level')) VIRTUAL;
ALTER TABLE jobs ADD COLUMN exam_phase TEXT GENERATED ALWAYS AS (json_extract(data, '$.examPhase')) VIRTUAL;
ALTER TABLE jobs ADD COLUMN canonical_exam_key TEXT GENERATED ALWAYS AS (json_extract(data, '$.canonicalExamKey')) VIRTUAL;
-- (SQLite cannot add STORED columns via ALTER; VIRTUAL indexes are supported and are indexed on read)
DROP INDEX IF EXISTS jobs_organization_idx;   -- unused
DROP INDEX IF EXISTS jobs_posted_at_idx;      -- unused (no ORDER BY in SQL)
DROP INDEX IF EXISTS jobs_vacancies_idx;      -- unused
DROP INDEX IF EXISTS jobs_level_idx;
DROP INDEX IF EXISTS jobs_canonical_exam_key_idx;
DROP INDEX IF EXISTS jobs_exam_phase_idx;
CREATE INDEX IF NOT EXISTS jobs_level_phase_idx ON jobs(level, exam_phase);
CREATE INDEX IF NOT EXISTS jobs_exam_key_idx   ON jobs(canonical_exam_key);
CREATE INDEX IF NOT EXISTS jobs_status_last_date_idx ON jobs(status, last_date);
```
and either populate `exam_groups` in the sync transaction (`INSERT … ON CONFLICT DO UPDATE SET phase_count=…, updated_at=…` grouped by `canonical_exam_key`) **and** expose it through `GET /api/exams/:key`, or delete the table.

---

## 6. P1 — dedupe never consults the canonical key

Both dedupe paths still key on URL or `title+org`:

* `jobKey` (`aggregator.ts:376-379`) — `normalize(title) + \0 + normalize(organization)`; only strips vacancy counts and `online form 2026`.
* `deduplicateJobs:391-447` — merges when `urls.has(url) || ids.has(id) || keys.has(jobKey)`.
* `mergeSyncedJobs:516-540` — matches on `canonicalSourceUrl`, then `jobKey`.
* `store.ts:36-47` (`normalizeJobGroups`) — matches on `id` or canonical URL only, so **Express normalisation is weaker than the aggregator's**.

With the live corpus this means: the same exam announced by FreeJobAlert and IndGovtJobs stays as two rows with two ids, two `sourceUrl`s and (per §1) two `canonicalExamKey`s. `mergeSyncedJobs` then *merges fields into whichever row it is reconciling* (`:461-515`) and re-derives the key (`:536`), so the duplicate pair can even swap organisations between syncs.

**Fix:** after §1, dedupe order becomes `id → canonicalSourceUrl → canonicalExamKey+examPhase → jobKey`; when two rows share `canonicalExamKey` *and* `examPhase`, keep the one with the better source priority (`official > aggregator`, `enrichedAt` set, more populated fields) and record the loser's `sourceUrl` in `alsoSeenAt[]` (an array already tolerated by the JSON blob) so the UI can show "also on …".

---

## 7. P1 — Worker / Express parity matrix (current state)

| Concern | Express (`server/index.ts`) | Worker (`worker/index.ts`) | Parity |
|---|---|---|---|
| `GET /api/jobs` shape | bare `JobPosting[]`, `max-age=300` (`:11`) | bare `JobPosting[]`, `max-age=300` (`:65`) | ✅ |
| `GET /api/jobs` filters | `filterJobs` only | SQL pre-filter **then** `filterJobs` (`:53-65`) | ⚠️ same result today, two sources of truth (§3) |
| `hideExpired` | `q.hideExpired === 'true'` (`:11`) | same (`:64`) | ✅ |
| `bookmarkedOnly` | supported from store (`:11`) | **400** (`:51`) | ❌ |
| `GET /api/jobs/:id` | **enriches on GET** (network fetch + `updateStore` write, `:13`), up to seconds | raw row (`:69-70`) | ❌ |
| `GET /api/meta` | computed per request from store (`:14`) | cached `meta.overview`, recomputed on miss (`:73-80`) | ⚠️ different freshness |
| `GET/POST/DELETE /api/bookmarks` | present (`:15-17`) | **404** | ❌ |
| `GET/PUT /api/profile` | present (`:18-19`) | **404** | ❌ |
| `POST /api/sync` auth | **none** (`:24`) | `Bearer SYNC_SECRET` (`:83`) | ❌ P0 |
| `POST /api/sync` body | `{bookmarkedIds}` | `{jobs, portalStatuses, trending}` | ❌ different contracts, same path |
| `GET /api/health` | ✅ no-store | ✅ no-store | ✅ |

Two structural defects fall out of this:

1. **`POST /api/sync` on Express is an unauthenticated amplifier** — it triggers outbound fetches to 12 portals on demand, and an attacker can pin `bookmarkedIds` to protect arbitrary rows from pruning (`server/index.ts:21-24`). It must require the same `Bearer` secret or be removed (the Worker is the production path).
2. **`GET /api/jobs/:id` mutates state.** A cacheable GET performs an outbound fetch and a store write, so a crawler can drive enrichment; on the Worker the same URL returns un-enriched data. Enrichment belongs in the sync pipeline (a queue of `needsEnrich` ids), not in a GET handler.

---

## 8. P1/P2 — Worker cost, truncation and telemetry

* **`SELECT data FROM jobs` with no `LIMIT`** (`:63`) then `JSON.parse` of ~2,254 rows (~1.5 MB) and a MiniSearch build inside `filterJobs` on a 10 ms CPU budget. `?limit=`/`?offset=` are ignored; the response has no `ETag`. At 5k notices this is a 1102 waiting to happen.
* **`/api/meta` on a cache miss** does the same full scan (`computeOverview:23-37`) inside one request; `totalVacancies` is `reduce((s, j) => s + j.vacancies, 0)` and produces `NaN` (→ `null` in JSON) for any row without `vacancies`.
* **Write amplification:** each sync = 1 upsert per job (`:89`) **+** 1 blanket `UPDATE` per job (`:90`) + 12 portal rows. At n = 2,254 and the current `cron: '0 */2 * * *'` (`.github/workflows/sync-jobs.yml`) that is ≈ 54k row-writes/day against the 100k free-tier budget — 54% utilisation at today's size, over budget at n ≈ 4.2k or at an hourly cadence. The upsert carries the full JSON blob *and* `status/state/category/last_date` denormalised, so every row rewrite touches every index.
* **`readMeta:40`** interpolates the key into SQL: `… WHERE key = '${key}'`. Safe today because the parameter is a literal union, but it is one refactor away from an injection point; use `.bind(key)`.
* **`postedAt` is fabricated:** `new Date(Date.now() - jobs.length)` (`:267`). Every parsed row claims to have been posted milliseconds ago, which (a) destroys "newest first" ordering (it degenerates to DOM order), (b) makes `preserve()`'s freshness test in `mergeSyncedJobs:521` (`Date.parse(job.postedAt) >= syncStartedAt`) always true, and (c) leaves `dateModified` undefined so `merge`'s priority sort (`:524`) compares 0-0-0. Fix: parse the feed/pubDate when present, else `''` + a separate `firstSeenAt`; never synthesise.
* **Silent truncation:** `parseHtmlToJobs:277` returns `unique.slice(0, 60)` for any portal page with more rows, ranked by a hand-rolled `signal()`. Document-type notices score 0–1 and are the ones cut. No counter is emitted, so the loss is invisible; `portalStatuses[].fetchedCount` reports pre-slice length.
* **No per-portal diagnostics:** `PortalStatus` has `status/fetchedCount/lastSyncedAt` only — no `droppedByReason`, no `parseErrors`, no `unknownOrg` count. §2 and §4 are invisible in production because nothing measures them.
* **`filterJobs:8`** recomputes `JSON.stringify(jobs.map(j => [...]))` on every request just to validate the MiniSearch cache — O(n) allocation before any work; hash `id+dateModified+stageOneHash` instead.
* **Facets are case-sensitive** (`getFacets:21` accumulates raw values), so `"upsc"` and `"UPSC"` would become two facets; and `facets.level` shows `national:2063` for 2,254 rows because state boards default to national (§4).
* **CI never type-checks the Worker:** `package.json` `build: tsc`, `tsconfig.json` `include: ["server/**/*.ts"]`, and `scripts/gate.sh` runs `npm test && npm run build && client build`. `worker/index.ts` is only exercised by `wrangler` at deploy time. Add `worker/tsconfig.json` (`moduleResolution: "bundler"`, `types: ["@cloudflare/workers-types"]`) and `tsc --noEmit -p worker` to the gate.

---

## 9. Mobile at 390 px (observed, deliberately outside this round's patch)

The frontend has clearly been hardened for small screens already (44 px targets, `dvh` drawers, safe-area padding on the filter sheet, `--responsive` detail modal). Five residues, recorded here for the frontend owner — **no `client/*` change is proposed in this round**:

1. `client/index.html` lacks `viewport-fit=cover`, so every `env(safe-area-inset-*)` already written in `style.css:52,139` resolves to `0` on notched devices; the sheet's sticky "Apply" button can sit under the home indicator.
2. iOS focus-zoom: `style.css` sets `.search-box input{font-size:13px}` and `.profile-fields input/select{font-size:11px}` with no ≤760 override (the drawer inputs *were* bumped to 16 px at `style.css:224`), so focusing the hero search or the profile fields zooms the viewport.
3. `.profile-modal{max-height:90vh}` (vh, not dvh) with no bottom safe-area padding, and `ProfileModal` does not lock body scroll (only the filter drawer does, `App.tsx:150`) — with the keyboard open the "Save profile" action can be unreachable.
4. `.chips button` (`style.css:2`, ≈26 px tall) is only enlarged inside `.drawer` (`:122-127`); the *same* chips in the profile modal are full-size mis-tap targets at 390 px.
5. `.detail-modal` uses `height:100%` + `overflow:auto` without `overscroll-behavior:contain`, so iOS rubber-band scrolls the page behind the modal.

---

## 10. Bottom line

`6289eb1` correctly identifies the three missing concepts — exam identity, phase, organisation — and then implements each one somewhere that cannot take effect:

* the key is built from the *raw* organisation, the *per-notification* advert number, and a title still containing stage words, so one exam splits into 2–3 groups (§1);
* the phase vocabulary does not contain the words the portals actually use for city slips, DV schedules and eligibility status, so those rows are still dropped (§2);
* the registry knows PSUs and national banks but not the state boards that make up two thirds of the corpus, so organisations are invented from title prefixes (§4);
* the grouping table and the six indexes are never read, and the status recompute disagrees with `updateStatus` (§3, §5).

The next round is not a new feature: it is making these four additions the *only* path — one classifier, one registry, one lifecycle function, one key — and letting the Worker and Express both consume them unmodified. The copy-paste work order is in `docs/CODEX_PROMPT_ROUND3.md`.

---

### Verification harness (reproducible, no network)

```bash
# canonical identity + org extraction, straight from the exported functions
cat > probe.ts <<'EOF'
import { buildCanonicalExamKey, detectExamPhase } from './server/services/canonicalExam.js';
import { extractOrganization } from './server/services/organization.js';
const rows: [string,string,string?][] = [
  ['BSSC Stenographer Recruitment 2026','Bihar Staff Selection Commission'],
  ['BSSC Stenographer Admit Card 2026','Bihar Staff Selection Commission'],
  ['BSSC Stenographer City Intimation Slip 2026','Bihar Staff Selection Commission'],
  ['SSC CGL Recruitment 2026','SSC'], ['SSC CGL 2026 Final Result','SSC'],
  ['UPSC CSE Recruitment 2026','UPSC'], ['UPSC CSE Prelims Admit Card 2026','UPSC'],
];
for (const [t,o,a] of rows) console.log(JSON.stringify(buildCanonicalExamKey({title:t,organization:o,advtNo:a})), detectExamPhase(t));
EOF
npx tsx probe.ts; rm probe.ts
```
