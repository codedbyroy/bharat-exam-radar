# Bharat Exam Radar

A local dashboard for exploring Indian exam and recruitment notices. It combines illustrative planning records with links extracted from public portals. Treat every listing as a lead: check the official notice for an actual opening, dates, eligibility, vacancies and application instructions.

## Setup

Prerequisites: Node.js 20 or newer, npm, and internet access for portal sync. From the project root:

```sh
npm install
npm --prefix client install
npm run dev
```

Open the Vite client at http://localhost:5173 (Vite may choose another port if occupied). The Express API defaults to http://localhost:3001; `PORT` changes its port, but the Vite `/api` proxy is configured for 3001.

## How it works

```text
React client <--HTTP--> Express API <--fetch--> public portals
                            |
                            +<--read/write--> local JSON store
```

The React client loads jobs, portal status, bookmarks and preferences from the Express API. It filters the loaded jobs in the browser by search, location, category, eligibility and other controls, and offers saved and profile-based views. The API also supports filtering and facets. Profile matches are heuristics, not eligibility decisions.

The aggregator fetches 13 configured sources: FreeJobAlert Bihar, BPSC, BSSC, CSBC, BPSSC, BTSC, SHSB, BELTRON, Sarkari Result, FreeJobAlert, Rojgar Result, UPSC Latest and SSC Notices. It extracts matching links and titles from HTML, infers category and location, and deduplicates by normalized title and organization. Result and admit-card notices are classified separately. Scraping does not verify that an application is open. Source links may point to a notice or intermediary page rather than an application form.

A fresh store includes illustrative records from `server/data/seedJobs.ts`. Their dates, vacancies and other details are sample data, even when a link names an official organization. Neither samples nor scraped records are verified openings.

Scraped vacancy counts default to `0` when absent; ages default to `0`, and dates, fees, qualifications and other details may be empty. Exam centres are unknown when the source does not provide them. These values are placeholders or inferences, not confirmed facts; filters and match scores can therefore mislead. Verify details at the source.

Sync fetches portals independently with a six-second timeout. A failed or empty response uses that portal's last successful in-memory result when available; otherwise it reports an error. Sync replaces stored scraped jobs with the returned combined results. The cache is lost on server restart, so a failed sync after restart can remove previously stored scraped jobs. Sync replaces samples with fetched notices. Statuses indicate fetch outcomes, not notice validity.

The intended deployment is local, with one Express server process. Jobs, bookmarks, preferences and portal statuses persist in `server/data/store.json` relative to the server's working directory. Writes use a temporary file and rename, and are queued within one server process. There is no cross-process locking or multi-user isolation; concurrent server processes can overwrite each other's changes. The portal cache is separate and is not persisted.

## Repeatable demo

1. Start the app and open the client. Sample records appear without syncing.
2. Search for `BPSC`, select a category or state, and open a card to inspect its source.
3. Save a card, open **Saved**, then reload to check persistence. Edit **Preferences** to explore profile-based views.
4. Select **Sync all portals** and inspect portal statuses. Results depend on network access and source HTML; verify any notice on its official site.

## Scraper evaluation

Fixture tests exercise known HTML and failure cases; they do not measure accuracy on live notices. No live accuracy or coverage has been measured or claimed.

For an evaluation, record the date, portal URLs, sampling window and scraper version. Independently enumerate eligible notices visible on the configured portal pages during that window, then draw a reproducible, randomly seeded sample stratified by portal. Include recruitment, examination, result and admit-card notices with a visible title and link; exclude navigation, tenders, duplicates and notices outside the window. Preserve the sampled pages and label each eligible notice and its verifiable fields against its source, including missing or unknown fields. Record the sampling method, seed and per-portal sample counts.

Run the scraper on the same saved pages and match its outputs to the labeled notices. For notice discovery, precision = correctly discovered notices / all returned notices; recall = correctly discovered notices / all labeled eligible notices. For each extracted field, evaluate matched notices against the source labels: precision = correct values / all values returned, and recall = correct values / all labeled values present. Count wrong values as both an incorrect returned value and a missed correct value; do not count unknown source values as labeled values. Report each field separately, alongside sample size, false positives, missed notices, wrong values and missing values. Report denominators and undefined metrics when a denominator is zero.

## Checks

```sh
./scripts/gate.sh
```

The gate runs Vitest, the server TypeScript build and the client TypeScript/Vite build. Tests cover HTML extraction and deduplication, portal failure/cache behavior, API mapping, filtering, facets, profile scoring and selected client filter controls. They use fixtures and mocks; they do not validate current live notices or prove production concurrency safety. No lint script is configured in either package.

## Cloudflare Workers deployment

Create a D1 database with `npx wrangler@4 d1 create bharat-exam-radar-db`, then replace `REPLACE_WITH_D1_DATABASE_ID` in `wrangler.jsonc` with its ID. Apply the schema with `npx wrangler@4 d1 migrations apply bharat-exam-radar-db --remote` and set the Worker secret with `npx wrangler@4 secret put SYNC_SECRET`. Run `npm run deploy:cf` to build and deploy. For local Worker development, run the migrations with `--local`, create `.dev.vars` containing `SYNC_SECRET=...`, then run `npm run cf:dev`.

Set GitHub Actions secrets `WORKER_URL` (the deployed Worker origin), `SYNC_SECRET` (the same value as the Worker secret), and the LLM provider API keys `GROQ_API_KEY`, `GEMINI_API_KEY`, and `OPENROUTER_API_KEY`. The workflow runs every two hours and can be started manually. Bookmarks and preferences stay in the browser and are not shared across devices. The scraper upserts records; older records remain in D1 when absent from a later scrape.
