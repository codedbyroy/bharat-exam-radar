# Codex work order — Round 3 backend fixes (`6289eb1` → next)

Copy the fenced block below into Codex. It is ordered so that each step leaves the tree type-checking and testable; do not reorder 1–4 (later steps depend on the identity and lifecycle contracts).

```text
Repository: codedbyroy/bharat-exam-radar
Base commit: 6289eb1
Scope: server/**, worker/index.ts, migrations/** ONLY.

Hard constraints
- Cloudflare Workers compatible at all times: no node:fs, no node:path, no native addons,
  no Buffer, no eval, no dynamic require. Everything new must run unchanged in workerd.
- server/services/store.ts is Express-only (node:fs). Do not import it from worker/ or from
  any module the worker imports.
- Do NOT modify client/**, scripts/sync-cf.ts, or .github/workflows/sync-jobs.yml.
- Do NOT change existing response shapes in a breaking way. Additive fields only:
  /api/jobs stays a bare JobPosting[], /api/jobs/:id stays a JobPosting, /api/meta keeps its keys.
- npm run build (tsc over server/**) and npm test must pass after every step. Add a worker
  type-check (step 8) and keep it green.
- Every new behaviour must be covered by a fixture-driven unit test. No network in tests.

────────────────────────────────────────────────────────────────────────
STEP 1 — Make exam identity canonical and phase-independent
File: server/services/canonicalExam.ts (rewrite), server/types.ts

1.1 Add to JobPosting: examStage?: 'prelims'|'mains'|'tier1'|'tier2'|'tier3'|'tier4'|'dv'|'pet'|'pst'|'interview'|'final'|'';
    phaseRank?: number; canonicalExamKey?: string; examPhase?: ExamPhase (already exists);
    needsOrg?: boolean; firstSeenAt?: string; alsoSeenAt?: string[].

1.2 buildCanonicalExamKey({organization, shortName, title, examPhase, examStage}) must return
    `${orgId}\0${examSlug}\0${cycle}` where:
    - orgId = (shortName || organization) lowercased, NFKC, non-alnum -> single space, trimmed.
      If both are empty, OMIT the segment entirely (do not emit a leading \0 and do not use
      a placeholder such as 'unknown').
    - advtNo is NOT part of the key. Remove it from the signature's use. Keep advtNo as a field.
    - cycle = the 4-digit year found in the title (19xx/20xx), else ''. Normalise ordinals:
      "71st" -> "71", "71 st" -> "71".
    - examSlug = normalized title with ALL of the following removed as whole tokens (case-insens,
      whole-word, unicode-safe), iterated until stable:
      document words: admit card, hall ticket, call letter, interview letter, result, results,
        answer key, answer keys, score card, scorecard, marks, cut off, merit list, waiting list,
        provisional list, provisional selection, syllabus, exam pattern, notification,
        notifications, notice, recruitment, online form, apply online, vacancy, vacancies,
        re exam, revised, extended, corrigendum, addendum, out, announced, released, update,
        link, direct link, download, check, now, here
      stage words: prelims, preliminary, pre, mains, main, tier i, tier ii, tier iii, tier iv,
        tier 1..4, paper i, paper ii, paper 1..4, cse, cce, cbt, pet, pst, dv,
        document verification, physical test, physical efficiency test, trade test, skill test,
        typing test, interview, city intimation, intimation slip, exam city, exam date,
        exam schedule, exam calendar, eligibility status, phase i, phase ii, stage i, stage ii,
        final
      Keep the existing vacancy-count removal ("120 vacancies" / "120 posts").
    - examPhase and examStage are stripped BEFORE building the slug, using the single classifier
      from STEP 2 (import it; do not duplicate a second regex list here).
    - If the slug is empty, fall back to `year:${cycle || 'unknown'}`.

1.3 refreshCanonicalExam(job) sets examPhase, examStage, phaseRank, then canonicalExamKey.
    phaseRank: notification 0, syllabus 1, admit_card 2, other/exam 3, answer_key 4, result 5.

1.4 Acceptance test (server/tests/canonicalExam.test.ts) — one key per exam, asserted as a table:
    BSSC Stenographer: "Recruitment 2026", "Admit Card 2026", "City Intimation Slip 2026",
      "Result 2026"  => 1 distinct key
    SSC CGL: "Recruitment 2026", "Tier 1 Admit Card 2026", "Final Result 2026" => 1 key
    UPSC CSE: "Notification 2026", "Prelims Admit Card 2026", "Mains Admit Card 2026",
      "Final Result 2026" => 1 key
    BPSC 71st: "CCE Recruitment 2026", "Mains Result 2026", "DV Schedule 2026" => 1 key
    Same exam, different org strings ("IBPS" vs "Institute of Banking Personnel Selection",
      with matching shortName) => 1 key
    Same exam, advtNo '07/25' vs undefined => 1 key
    Different exams ("SSC CGL 2026" vs "SSC CHSL 2026") => 2 keys
    Different cycles ("SSC CGL 2025" vs "SSC CGL 2026") => 2 keys

────────────────────────────────────────────────────────────────────────
STEP 2 — One classifier: phase vocabulary + gate (fixes the dropped notices)
Files: server/services/canonicalExam.ts (detectExamPhase/detectExamStage), server/services/aggregator.ts

2.1 detectExamPhase must recognise, at minimum:
    city intimation (slip|details)?, intimation slip, exam city, exam date (announced|out|released)?,
    exam schedule, exam calendar, time table|timetable, dv (schedule|verification)?,
    document verification, eligibility status, interview call letter,
    waiting list, provisional (list|selection), objection window, answer key challenge,
    marks, scorecard, revised result, final result, re exam.
    Mapping: syllabus->syllabus; answer key/challenge->answer_key; result/score card/merit list/
    cut off/marks/waiting list/provisional list/final result->result; admit card/hall ticket/
    call letter/interview letter/city intimation/intimation slip/exam city/dv/document
    verification/eligibility status/exam date/exam schedule/exam calendar/time table->admit_card
    (these are all "document/date published" states); recruitment/vacancy/notification/online
    form/exam/jobs->notification; else 'other'.
    Remove pet|pst from the admit_card pattern — they are physical tests, not admit cards.

2.2 detectExamStage(title) returns the stage token list from 1.2 (prelims/mains/tierN/dv/pet/pst/
    interview/final) or '' — used by the key builder and exposed on the job.

2.3 Replace the gate in parseHtmlToJobs:
    - delete jobKeyword (aggregator.ts:193) and the `status !== 'unverified'` clause in
      hasJobSignal (aggregator.ts:194-196).
    - new rule: keep a row if phase !== 'other', OR it has a real lastDate/vacancies,
      OR its title matches /recruitment|notification|online form|vacancy|apply online/.
    - replace genericLabel (aggregator.ts:192) with a STOPWORD_TITLES set matched against the
      whole trimmed title AND a leading-stopword rule: /^(any|all|latest|top|best|new)\b/i.
      This must reject "Any Post Graduate Jobs" (currently kept with organization "Any").
    - titleStatus (aggregator.ts:198-201) keeps returning the phase.

2.4 Acceptance test: the 13 live titles from docs/BACKEND_AUDIT_ROUND3.md §2.
    All four document notices (BSSC city slip, BPSC DV schedule, RSSB city slip,
    AIIMS eligibility status) are KEPT; "Any Post Graduate Jobs" and the university
    time table are DROPPED.

────────────────────────────────────────────────────────────────────────
STEP 3 — Organisation registry: state boards, org->state->level derivation
File: server/services/organization.ts

3.1 Add a STATE_BOARDS block to `organizations` (same [name, shortName, regex] shape), each with
    an accompanying state: add a 4th tuple element or a parallel ORG_STATE map:
    RSSB/RSMSSB (Rajasthan), MPSSB/MPESB (Madhya Pradesh), UPSSSC/UPPSC/UPPCL (Uttar Pradesh),
    BPSC/BSSC/BPSSC/CSBC/BTSC (Bihar), JSSC/JPSC (Jharkhand), HSSC/HPSC (Haryana),
    PSSSB/PPSC (Punjab), OPSC/OSSC (Odisha), WBPSC/WBSSC (West Bengal), KPSC/KEA (Karnataka),
    APPSC (Andhra Pradesh), TSPSC/TGSRTC? (Telangana), TNPSC/TNUSRB (Tamil Nadu), GPSC/GSSSB
    (Gujarat), MPPSC/MPSC (Maharashtra), MPSB (Madhya Pradesh), HPSSC/HPSSSB (Himachal Pradesh),
    UKSSSC/UKPSC (Uttarakhand), CGPSC (Chhattisgarh), JKSSB (J&K), DSSSB (Delhi),
    UP Police / MP Police / Rajasthan Police / Bihar Police / Maharashtra Police / Kolkata Police.
    Also add the missing national bodies: Bank of India, Repco Bank, Bank of Maharashtra,
    UCO Bank, Union Bank of India, Punjab & Sind Bank, Indian Overseas Bank, Central Bank of India.
3.2 findOrganization: longest match wins; tie -> earliest index; minimum match length 3.
    Add an exclusion so /army public school|army school|awes/ beats /army/ for Army-run schools
    (currently "Army Public School Teacher Recruitment" => "Indian Army").
3.3 extractOrganization returns the registry name or undefined. DELETE the inferredOrg fallback in
    aggregator.ts:260-262. Unknown org => organization '', shortName '', needsOrg: true.
3.4 shortNameFor returns the registry shortName or ''. Remove the findOrganization re-run and the
    echo fallback (organization.ts:138-143).
3.5 Derive state/level from the registry: if the matched entry has a state, level='state',
    state=<that>. Only use nationalPattern for entries registered as national. Never default an
    unknown body to 'All India' (aggregator.ts:254-258 and the re-flip at :512).
3.6 Acceptance test: the 14 org rows in docs/BACKEND_AUDIT_ROUND3.md §4, asserting org, shortName,
    state, level. Bank of India / RSSB / MPSSB / UP Police must resolve; Army Public School must
    NOT be Indian Army; "Any Post Graduate Jobs" must yield '' + needsOrg.

────────────────────────────────────────────────────────────────────────
STEP 4 — One lifecycle: decideStatus()
Files: server/services/lifecycle.ts (new), server/types.ts, server/services/aggregator.ts,
       server/services/filterEngine.ts, worker/index.ts

4.1 Add 'expired' to JobStatus in server/types.ts (D1 already writes it; the union must match).
4.2 lifecycle.ts exports decideStatus(job, todayIST: string): JobStatus —
    phase statuses (result/admit_card/answer_key/syllabus) are sticky; startDate in the future ->
    'upcoming'; lastDate '' -> keep current/non-expired state; lastDate < today -> 'expired';
    lastDate <= today+7 -> 'closing_soon'; else 'active'. Singular implementation, no duplicates.
4.3 updateStatus (aggregator.ts:137-145) delegates to decideStatus and stops mapping
    past deadlines to 'unverified' (this is the Express/Worker divergence).
4.4 filterJobs:17 uses decideStatus-derived status (or the persisted column) consistently, and
    hideExpired hides exactly status==='expired' && no phase status.
4.5 worker/index.ts:90: replace the title-LIKE blacklist statement with a statement driven by the
    generated columns from STEP 6 (exam_phase / status), i.e. do not re-encode the vocabulary in SQL.
4.6 Acceptance test: one fixture corpus, three assertions per row — the stored status, the status
    reported by filterJobs, and the status the Worker would write are identical.

────────────────────────────────────────────────────────────────────────
STEP 5 — Dedupe on canonical identity
Files: server/services/aggregator.ts (deduplicateJobs:391, mergeSyncedJobs:457-543),
       server/services/store.ts (normalizeJobGroups:36-47), worker/index.ts

5.1 Match order in deduplicateJobs and mergeSyncedJobs:
    id -> canonicalSourceUrl -> (canonicalExamKey + examPhase) -> jobKey.
5.2 When two rows collapse on canonicalExamKey+examPhase, prefer: official source host over
    aggregator host, then enrichedAt set, then more populated fields; append the loser's
    sourceUrl to alsoSeenAt[] (dedup, max 5) instead of dropping the information.
5.3 store.ts normalizeJobGroups must use the same order (it currently only uses id/url), so
    Express and the aggregator produce the same corpus.
5.4 mergeSyncedJobs: do not let two rows swap organisation between syncs — once a row has a
    registry-resolved organisation, keep it unless the fresh row also resolves via the registry.
5.5 Acceptance test: the same exam from two sourceUrls (freejobalert + indgovtjobs) collapses to
    one row; alsoSeenAt has the second URL; the surviving row keeps examPhase/ examStage.

────────────────────────────────────────────────────────────────────────
STEP 6 — D1: schema 0003, delta sync, pruning, telemetry
Files: migrations/0003_exam_identity.sql (new), worker/index.ts, server/types.ts,
       server/services/aggregator.ts (PortalStatus)

6.1 Migration:
    ALTER TABLE jobs ADD COLUMN level TEXT GENERATED ALWAYS AS (json_extract(data,'$.level')) VIRTUAL;
    ALTER TABLE jobs ADD COLUMN exam_phase TEXT GENERATED ALWAYS AS (json_extract(data,'$.examPhase')) VIRTUAL;
    ALTER TABLE jobs ADD COLUMN exam_key TEXT GENERATED ALWAYS AS (json_extract(data,'$.canonicalExamKey')) VIRTUAL;
    DROP INDEX IF EXISTS jobs_level_idx; DROP INDEX IF EXISTS jobs_organization_idx;
    DROP INDEX IF EXISTS jobs_posted_at_idx; DROP INDEX IF EXISTS jobs_vacancies_idx;
    DROP INDEX IF EXISTS jobs_canonical_exam_key_idx; DROP INDEX IF EXISTS jobs_exam_phase_idx;
    CREATE INDEX IF NOT EXISTS jobs_status_last_date_idx ON jobs(status, last_date);
    CREATE INDEX IF NOT EXISTS jobs_level_phase_idx ON jobs(level, exam_phase);
    CREATE INDEX IF NOT EXISTS jobs_exam_key_idx ON jobs(exam_key);
    (SQLite cannot ALTER-ADD a STORED generated column; VIRTUAL is correct and indexable.
     Keep 0002 untouched; 0003 is additive.)
    If exam_groups is kept, populate it in the sync path and expose GET /api/exams/:key;
    otherwise DROP TABLE exam_groups and delete the dead schema.

6.2 Delta sync contract: POST /api/sync accepts optional `changedIds?: string[]` and
    `removedIds?: string[]`. When present, upsert only those jobs and DELETE removedIds.
    Keep the full-payload form working (it is the only form scripts/sync-cf.ts sends).
    Rewrite the blanket status UPDATE as a targeted one:
      UPDATE jobs SET status = ?, data = json_set(data,'$.status',?) WHERE id = ?
    inside the same batch, only for rows whose computed status changed.
6.3 Pruning: DELETE rows where status='expired' AND last_date < date('now','-90 days')
    AND id NOT IN (bookmarked ids passed in the payload). Express-only bookmarks must be sent
    as protectedIds; if absent, still prune with the 90-day rule.
6.4 PortalStatus gains: dropped?: number; droppedByReason?: Record<string, number>;
    unknownOrg?: number. Populate from parseHtmlToJobs/runPortalSync counters.
6.5 /api/jobs: support limit (default 500, max 2000) and offset, ORDER BY last_date when
    sort=deadline else posted_at; return an ETag built from (count, max(posted_at)) and honour
    If-None-Match with 304. Keep the bare-array body.
6.6 computeOverview: guard totalVacancies with (Number.isFinite(j.vacancies) ? j.vacancies : 0);
    compute kpis from SQL COUNT/SUM, not from a full JSON parse, when meta.overview is cold.
6.7 readMeta: bind the key (`.bind(key)`) instead of interpolating it.
6.8 Acceptance test: a fake D1 recorder asserts that a second identical sync issues zero
    job upserts (delta path) and that removedIds are deleted.

────────────────────────────────────────────────────────────────────────
STEP 7 — Express/Worker parity
Files: server/index.ts, worker/index.ts, server/services/aggregator.ts

7.1 POST /api/sync on Express must require `Authorization: Bearer ${process.env.SYNC_SECRET}`
    (401 otherwise) — it currently triggers outbound portal fetches unauthenticated.
7.2 Remove enrichment from GET /api/jobs/:id. Enrichment moves into the sync pipeline
    (job.enrichAttemptedAt is already persisted); the GET returns the stored row so Express and
    the Worker return the same payload for the same id.
7.3 Either implement GET/POST/DELETE /api/bookmarks and GET/PUT /api/profile on the Worker
    (D1 tables bookmarks(id), profile(id=1,data)) or delete them from Express and return the
    documented 404 on both. Pick one; document it in the response body.
7.4 bookmarkedOnly: implement with the D1 bookmarks table on the Worker, or reject it on BOTH
    implementations with the same 400 body. No silent asymmetry.
7.5 Add worker/tests/parity.test.ts: for a fixture corpus and ~10 query strings, assert
    express(filterJobs) deep-equals worker(filterJobs) for status/state/category/includeNational/
    hideExpired/q/level/sort.

────────────────────────────────────────────────────────────────────────
STEP 8 — Gate: type-check the Worker
Files: worker/tsconfig.json (new), package.json, scripts/gate.sh
8.1 worker/tsconfig.json: extends ../tsconfig.json, compilerOptions.module/target/lib suitable for
    workerd (module ESNext, moduleResolution Bundler, types [] or @cloudflare/workers-types),
    include ["index.ts", "../server/types.ts", "../server/services/**/*.ts"], noEmit true.
8.2 add script "build:worker": "tsc --noEmit -p worker".
8.3 scripts/gate.sh: run `npm run build:worker` after `npm run build`.
    (scripts/gate.sh is not scripts/sync-cf.ts; this one line is in scope.)
8.4 Fix whatever the new type-check finds. Note: worker/index.ts imports
    '../server/services/filterEngine' without an extension — that is fine under Bundler
    resolution and must not be "fixed" by adding .js unless the rest of the import graph agrees.

────────────────────────────────────────────────────────────────────────
Definition of done
- npm run build, npm run build:worker, npm test all pass.
- The STEP 1 key matrix produces exactly one key per exam, and two for different exams.
- The four dropped document notices are ingested; "Any Post Graduate Jobs" is not.
- Bank of India / RSSB / MPSSB / UP Police resolve; Army Public School is not Indian Army.
- Express and Worker report the same status for the same row, and the same filtered results for
  the parity test corpus.
- A second identical sync writes zero job rows; removedIds are deleted; expired >90d rows prune
  unless bookmarked.
- No new index that no query uses; exam_groups either populated and exposed, or deleted.
- Nothing in client/**, scripts/sync-cf.ts or .github/workflows/sync-jobs.yml changed.
```

## Notes for the reviewer

* Steps 1–3 are the ones that change what the product *says* (`SSc CGL 2026 Final Result` vs `SSC CGL 2026`), so land them together with the fixture tests before touching D1.
* Step 6.1's `VIRTUAL` generated columns are the only Worker-safe way to get indexable filters without denormalising on every write; do not switch to `STORED` (SQLite rejects `ALTER TABLE … STORED`).
* Step 7.2 removes a *profitable* behaviour (on-demand enrichment in Express). It must be compensated by the sync pipeline, otherwise `/api/jobs/:id` becomes permanently sparse for rows the pipeline has not reached — check `enrichAttemptedAt` coverage before merging.
* If time is short, ship 1–4 and leave 5–8 as a follow-up; 1–4 are what makes the live site's grouping and organisation correct, and they are all pure functions with no schema dependency.
