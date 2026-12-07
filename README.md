# Bharat Exam Radar

Bharat Exam Radar aggregates Indian government exam and job notices from 13 configured portal feeds and pages, including FreeJobAlert, Sarkari Result, Rojgar Result, and IndGovtJobs. Verify deadlines, eligibility, and application instructions in the official notice.

**[Open Bharat Exam Radar on Cloudflare Workers](https://bharat-exam-radar.leggeth069.workers.dev/)**

## Architecture decisions

- **Ingestion.** The 13 portal feeds and pages widen coverage. The Strict Ingestion Gate screens candidate listings before they enter the catalog, so broader coverage does not mean publishing every scraped link.
- **Extraction and dates.** `@mozilla/readability` works with `linkedom` to strip page boilerplate during detail extraction. `chrono-node` normalizes dates written in different formats so deadlines can be compared consistently.
- **Search.** MiniSearch provides fuzzy matching so a small typo can still lead to the right listing. Press **Cmd+K** or **Ctrl+K** to open the command palette.
- **LLM fallback.** Enrichment can switch between configured providers when one fails. An HTTP `429` puts that provider on cooldown using `Retry-After` when available, giving it time to recover while another provider can handle the request.
- **Edge delivery.** Cloudflare Workers serve the app and API, and D1 stores the data. Short cache lifetimes on public reads allow response reuse while keeping listings reasonably fresh. Local development uses Express and a JSON store.
- **RoadmapHub.** Each job has a preparation entry point for its syllabus, previous years’ questions (PYQs), and YouTube lectures, so candidates can go from finding a notice to planning their study.

## How This Was Built (System Architect + AI Leverage)

I took the System Architect role on this project as an early-career engineer. I defined the contracts between components, decided how the system should respond to failures like noisy listings and provider rate limits, and set verification gates such as `./scripts/gate.sh`.

I used AI coding agents to accelerate implementation. I own the decisions, the review of generated changes, and the checks I use to accept them. In an interview, I can explain why I made each trade-off, what the checks cover, and where the system still has room to improve.

## Quick start

Use Node.js 22 or newer. Install dependencies from the project root.

```sh
npm ci
npm --prefix client ci
npm run dev
```

Open the Vite URL printed in the terminal. The local Express API defaults to port 3001.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Vite frontend and Express API. |
| `./scripts/gate.sh` | Run Vitest and build the server and client. |
| `npm run deploy:cf` | Build the frontend and deploy to Cloudflare Workers with Wrangler. |

For a first deployment, configure the D1 bindings in `wrangler.jsonc`, apply the remote D1 migrations, and set the Worker’s `SYNC_SECRET` with Wrangler.
