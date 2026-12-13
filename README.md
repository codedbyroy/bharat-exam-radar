# Bharat Exam Radar

> Bilingual AI-powered Indian exam tracker, notification aggregator, and prep roadmap assistant with multi-provider LLM load-spreading.

🌐 **Live Production Deployment:** [https://bharat-exam-radar.leggeth069.workers.dev](https://bharat-exam-radar.leggeth069.workers.dev)

---

## ✨ Key Features & Modern UI/UX
- **Modern Landing Hero & Quick Actions:** Engaging above-the-fold hero with live portal status pills, trending exam trackers, and quick-action navigation cards.
- **Interactive Popups & Modals:**
  - Interactive Exam Details & Prep Roadmap Progress modal with step checklists.
  - Interactive AI Assistant drawer with quick-prompt chips and multi-provider failover.
  - Instant copy/share feedback toasts.
- **Interactive Polish:** Smooth hover/focus transitions, live filter counts, EN/HI bilingual toggle, and Slate-Amber WCAG AA contrast (`>=4.5:1`).
- **Robust Aggregation Engine:** Multi-source aggregator with canonical exam matching, official link normalization, and offline fallback resilience.

---

## 🛠️ Setup & Development

```bash
# Install dependencies
npm install

# Run development server
npm run dev
```

## 🧪 Testing & Build

```bash
# Run unit test suite (656 tests)
npm test

# Build project
npm run build
```

## 🚀 Deployment

```bash
# Deploy to Cloudflare Workers
npm run deploy:cf
```

---
*Built with TypeScript, Node.js, Express, Vitest, and Cloudflare Workers.*
