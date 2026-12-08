# Bharat Exam Radar

Bharat Exam Radar aggregates Indian government exam and job notices from 13 configured portal feeds and pages, including FreeJobAlert, Sarkari Result, Rojgar Result, and IndGovtJobs. Verify deadlines, eligibility, and application instructions in the official notice.

## Features

- **Ingestion and search.** The Strict Ingestion Gate screens candidate listings. `@mozilla/readability` and `linkedom` strip page boilerplate during detail extraction, `chrono-node` normalizes dates, and MiniSearch supports fuzzy search.
- **Frontend.** React 19, TypeScript, Vite, and Framer Motion power the dashboard. Open the cmdk Command Palette with **Cmd+K** or **Ctrl+K**. RoadmapHub provides per-job syllabi, previous years’ questions (PYQs), and YouTube lectures.
- **Runtime and storage.** Local development uses an Express API and a local JSON store. Cloudflare Workers serve the deployed app and API, with D1 for storage and Wrangler for deployment.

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
