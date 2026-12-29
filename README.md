# CereBro

> **The Operating System for Marvel Contest of Champions (MCOC) Alliances.**

CereBro is a full-stack platform designed to manage the complex logistics of top-tier MCOC alliances. It combines a sophisticated **Discord Bot** for daily interactions with a high-performance **Next.js Web Application** for deep planning and visual management.

_Disclaimer: This project is an unofficial tool and is not affiliated with Kabam or Marvel._

---

## 🏗️ System Architecture

The project is structured as a **TypeScript Monorepo** managing two primary services backed by a shared PostgreSQL database.

### 1. The Web Application (`/web`)

A modern interface built for complex visualization and management tasks.

- **Framework:** Next.js (App Router), React, Tailwind CSS, shadcn/ui.
- **Authentication:** NextAuth.js (Discord OAuth2) with role-based access control linked to in-game alliance hierarchy. **Now features auto-registration where logging in for the first time automatically creates a BotUser and a default Player profile.**
- **Key Engineering Features:**
  - **Alliance Onboarding:** Supports both Discord-first and web-first flows. Inviting the bot to Discord auto-creates an alliance, while `/alliance/onboarding` supports creating or requesting to join alliances from the website.
  - **Interactive War Planner:** A **Canvas-based map (react-konva)** capable of rendering 60fps animations on mobile devices. **Features role-based access control where all alliance members can view live plans, while editing is restricted to Officers and Bot Admins.**
  - **Performance:** Implements **virtualized lists (react-virtuoso)** to handle heavy roster rendering without DOM thrashing. **Utilizes server-side in-memory caching for static data (like champions) to significantly reduce database load and improve response times.**
  - **Real-time Collab:** Optimistic UI updates with polling synchronization to allow multiple officers to plan wars simultaneously.
  - **Video Archive:** A searchable media library for Alliance War videos, linked directly to specific fights and nodes.
  - **Resilient Deployment:** Features an automated version-checking system that proactively alerts connected clients when a new server version is deployed, preventing Server Action mismatches.
  - **Optimized Visuals:** Features an interactive **Lightbox Gallery** for screenshots and performance-tuned background animations (`IntersectionObserver`-controlled canvas) to maintain high frame rates on landing pages.

### 2. The Discord Bot (`/src`)

Handles high-frequency user interactions, notifications, and quick data lookups.

- **Framework:** Discord.js v14.
- **Architecture:**
  - **Controller/View Pattern:** Interactive commands (like `/champion`) separate logic (Controllers) from presentation strings (Views) to support complex, multi-step "re-render" workflows.
  - **Dynamic Command Loading:** Automated registration of tiered commands (Public, User, Admin, Feature).
  - **Single Source of Truth:** Command documentation is defined in code and auto-generated into JSON for both the `/help` command and the Website's documentation.

### 3. Shared Services & Infrastructure

- **Database:** PostgreSQL managed via **Prisma ORM**.
- **Async Job Queue:** A database-backed task system (`BotJob`) that decouples the Web App from the Bot. This allows the Web App to trigger complex Discord actions (like notifications or distributing war plans) reliability without direct network coupling.
- **Image Processing Pipeline:** Google Vision API integration for extracting champion data from user-uploaded screenshots.
- **Smart Import:** Users can upload screenshots of their game roster. The system features a new, high-performance **BG View** mode that automatically identifies champions, star levels, ranks, ascension, and **signature levels** from Battlegrounds Deck screenshots, eliminating manual data entry.
- **AI Integration:** OpenRouter (LLMs) used for drafting glossary terms and parsing complex abilities.
- **Analytics:** Deep integration with **PostHog** for feature usage tracking and error analysis.

### Importing game synergies

Champion pages use the Dossier artwork banner with four prominent tabs: Kit overview, Full abilities, Synergies, and Stats & attacks. Effect colors come from the imported game glossary; source conditions and required teammates are visible in the overview, with effect definitions on hover, focus, or tap. The ability reader includes chapter navigation and signature charts. Synergies follow the selected star level and can be searched by bonus, partner, or description, with partner rarity requirements on hover/focus. Build selections carry across all four tabs; the build controls collapse on narrow screens.

For iterative UX/UI improvements, use the [Codex-only champion UX evaluation loop](docs/champion-ux-hill-climb.md) and its [baseline audit](docs/ux/champions/baseline.md).
The first implementation pass includes a [before/after screenshot gallery](docs/ux/champions/comparison.html) and [review resolutions](docs/ux/champions/candidate-review.md).
Follow-up navigation and search improvements are recorded in [round two](docs/ux/champions/round2.md).
Signature editing and unavailable ability-link recovery complete the pilot in [round three](docs/ux/champions/round3.md).
The next [visual pass and matched comparison previews](docs/ux/champions/visual-1/notes.md) refine hero composition, navigation and effect cards.
The [second visual pass](docs/ux/champions/visual-2/notes.md) extends that styling to abilities and synergies and removes the extra hero wording.
The [synergy-card pass](docs/ux/champions/visual-3/notes.md) clarifies partners, recipients, levels and star requirements, completing the visual pilot.
The user's reference then prompted a [compact synergy-row redesign](docs/ux/champions/compact-synergies/notes.md), fitting the same six desktop synergies into 53% less list height without hiding bonus text. A [quieter follow-up](docs/ux/champions/compact-refinement/notes.md) removes repeated row wording and improves mobile density further.
The [requirements-panel follow-up](docs/ux/champions/requirements-panels/notes.md) aligns full-name partner links and exact star ranges while preserving compact closed rows and native synergy icons.
After that release, the [parallel overview and ratings pass](docs/ux/champions/parallel-overview-stats/notes.md) reduces structural spacing while preserving source conditions and exact stats.
The [reader refinement](docs/ux/champions/reader-refinement/notes.md) consolidates scoped search feedback and removes compounded group spacing without changing paragraph dimensions.
The [three-iteration follow-up](docs/ux/champions/multi-pass/notes.md) improves recorded-hit summaries, narrow attack headers and build-editor alignment, with a baseline and review for each candidate.

For a new database, set `DATABASE_URL` to an empty PostgreSQL database with the public schema and run `pnpm db:bootstrap` before starting the services. This decodes the historical UTF-16 initial migration, records its original checksum and applies the remaining migrations. Use the normal migration command for existing installations.

Before deploying code that reads synergies, apply the database migrations with `pnpm exec prisma migrate deploy` and generate the client with `pnpm prisma:generate`. Refresh the champion catalog first so its game IDs and obtainable rarities are current.

For an agent-led promotion of the complete reviewed local champion data, use
[the champion data release handoff](docs/champion-data-release.md) and the
read-only `src/scripts/export-champion-release.ts` exporter. The older GCS sync
table list is incomplete for these pages. The release migration preserves the
68 exact source-bound long-summary allowances across remapped database IDs.

Use the resolved `mcoc_synergies.json` snapshot produced by `export_mcoc_synergies.py`. Admins with `MANAGE_CHAMPIONS` can preview and import it under **Admin > Champions > Bulk Imports > Game Synergies**, or run:

```sh
pnpm import:mcoc-synergies --file=/path/to/mcoc_synergies.json
pnpm import:mcoc-synergies --file=/path/to/mcoc_synergies.json --write
```

The first command previews the import. Review unmatched tiers before writing. Each write atomically replaces the entire game synergy snapshot; curated champion ability links are preserved. Original records, numeric arguments, effect IDs, and target tags remain available in the database. Only playable champions at obtainable rarities are linked for display. Grouped partner requirements currently block import because their activation rules are not implemented.

The admin import invalidates champion page caches immediately. After a CLI import, allow the one-hour champion cache to expire; use the admin import when immediate page refresh is needed.

---

## 🚀 Key Feature Modules

### ⚔️ Alliance War Command Center

The flagship feature of the platform.

- **Planning:** Supports multiple map layouts (`Standard` & `Big Thing`). Features pinch-to-zoom, node-specific tactic visualizers, and visual layout management.
- **Defense Strategy:** Dedicated planner for managing season-long defense placements across multiple battlegroups. Features **Tier-aware Node Modifiers** and **Smart Roster Integration** that automatically suggests the correct champion version (Rank/Ascension) from the assigned player's profile.
- **Execution:** Now database-driven. Plans generated in the Web UI or via the `/aw plan` command can be distributed to players' private Discord threads. Messages feature rich header context (Season, Tier, Opponent), **per-battlegroup Overview Maps**, and **dynamically generated high-fidelity player maps** that visually highlight assignments and active tactic badges (Sword/Shield).
- **Analysis:**
  - **Season Overview:** A new dashboard (`/analysis/season-overview`) aggregating performance metrics across entire war seasons. Features "Deadliest Defenders", "Top Attackers", and "Hardest Nodes" leaderboards with class-aware highlighting. **Includes a Deep Dive tool to analyze specific Node vs. Defender performance.**
  - **Video Archive:** "Plan-to-Upload" workflow generates unique tokens for players to upload war videos, automatically linking them to their specific node assignment.
- **Smart Notifications:** Automatically posts rich embeds to a configured Discord channel whenever a new war video is uploaded or linked, keeping the alliance in the loop.

### 👤 Roster & Identity

- **Web Roster Manager:** A dedicated, high-performance interface (`/profile/roster`) for viewing and managing champion rosters. Features a **virtualized grid** capable of rendering hundreds of champions smoothly.
  - **Advanced Filtering:** A consolidated filter bar supporting **AND/OR logic** for Tags, Ability Categories, Abilities, and Immunities, alongside standard Rank/Class filters.
  - **Dual Modes:** Seamlessly switch between "View" (clean browsing) and "Edit" (management) modes.
- **Interactive Editor:** Users can manually edit champion details (**Signature Level**, Rank, Awakening, Ascension, Power Rating) or delete entries directly from the web grid via a modal editor.
- **Prestige & Roster Insights:** A dedicated "Prestige Suggestions" engine offering actionable advice.
  - **Rank-up Recommendations:** Identifies high-value rank-ups for Top 30 Prestige, with integrated **Target Rank** and **Class Filters**.
  - **Sig Stone Optimizer:** Simulates optimal stone allocation based on a user-defined budget, supporting specific **Class Filters** (e.g., "Best use of 50 Science stones").
  - **Interactive Visualizations:** Clicking on a recommendation opens a detailed **Prestige Curve Chart**, visualizing the champion's prestige growth potential.
- **Smart Import:** Users can upload screenshots of their game roster. The system features a new, high-performance **BG View** mode that automatically identifies champions, star levels, ranks, ascension, and **signature levels** from Battlegrounds Deck screenshots, eliminating manual data entry.
- **Profile Analysis:** The main profile view features a detailed table-based breakdown of the roster by Rank and Class, alongside Prestige history and timezone management. **Includes an interactive Profile Manager for managing multiple in-game accounts and "Auto-Prestige Sync" to keep profile data accurate via real-time roster calculations.**

### 🧠 Knowledge Base

- **Champion Search:** Powerful filtering by immunities, tags, and ability mechanics. Supported by a comprehensive glossary for deep effect lookups.
- **Relic Catalog:** `/relics` browses Battlecasts and Statcast variants by class and attribute, with rarity-aware descriptions, rune options and game-supplied pairing hints. Captured prestige supports instant rank/signature selection with maxed runes for the selected rank. See [the import and data contract](docs/relic-catalog.md) and [prestige data and deployment](docs/relic-prestige.md). Player ownership and relic bindings are separate future features.
- **Champion Prestige Data:** Maintains a normalized, high-performance database of prestige values across all rarities, ranks, and signature levels.
- **Community Data:** Crowdsourced Duel Targets with an admin review queue system.

### 🌐 AI & Utilities

- **AI Translation:** React with a flag emoji to translate any message. Uses LLMs to maintain game-specific context and terminology.

### 🛡️ Alliance Operations

- **Web Management:** A dedicated dashboard (`/alliance`) for Officers to manage member rosters and battlegroup assignments.
  - **Recruitment:** Officers can search for unaligned players and invite them directly to the alliance.
  - **Membership Requests:** A centralized system for managing incoming join requests from players.
  - **Member Controls:** Easily promote members to Officers, demote them, or remove them from the alliance.
  - **Auto-Sync:** Changes made on the web automatically update Discord roles via a background job queue.
  - **Custom Identity:** Customize Battlegroup colors to theming Web UI maps and Discord plan messages.
  - **Roster Explorer:** A dense, spreadsheet-style view (`/alliance/roster`) for filtering the entire alliance's champions. Now features **Advanced Logic Filters (AND/OR)** for Tags, Abilities, and Immunities. Clicking a champion reveals detailed source information, including specific synergies and ability origins.
- **Alliance Initialization:** Inviting CereBro to a Discord server automatically initializes the alliance by default.
- **Web Onboarding:** Users can also create an alliance on the web or request to join an existing one (`/alliance/onboarding`).
  - **Discord Linking (Fallback):** If the alliance was created on the web first, officers can connect it to Discord using a generated **Link Code** (`CB-XXXXXX`) and the `/alliance link` command. Includes intelligent server merging to prevent data duplication.
- **Role Sync:** Automatically maps Discord Roles to Database permissions (Officer, Battlegroup 1-3).
- **Channel Configuration:** Customizable Discord channels for specific battlegroup plans and general war video notifications.
- **AQ Management:** Scheduling and tracking for Alliance Quest timers.

---

## 🛠️ Technology Stack

| Category          | Technologies                                        |
| :---------------- | :-------------------------------------------------- |
| **Core**          | TypeScript (Strict), Node.js v18+                   |
| **Frontend**      | Next.js 15, React, Tailwind CSS, Konva (Canvas)     |
| **Bot Framework** | Discord.js v14                                      |
| **Data**          | PostgreSQL, Prisma, Redis (Caching)                 |
| **Cloud/API**     | Google Cloud Storage, Google Vision API, OpenRouter |
| **DevOps**        | Docker, Docker Compose, Railway (Hosting)           |

---

## 🚀 Deployment

CereBro is fully hosted on [Railway](https://railway.app/). This includes the PostgreSQL database, the Discord Bot service, and the Next.js Web Application. A continuous deployment pipeline is configured to automatically deploy updates to the `main` branch.

---

## 💻 Local Development

The project is fully containerized. You can spin up the entire stack (Bot + Web + DB) with a single command.

### Prerequisites

- Docker & Docker Compose
- Node.js v18+ (for local tooling)
- Discord Bot Token & Client Secret

### Directory Structure

```
CereBro/
├── prisma/             # Database Schema & Migrations
├── src/                # Discord Bot Application
│   ├── commands/       # Slash Command modules
│   ├── services/       # External API integrations (OpenAI, Google, etc.)
│   └── utils/          # Shared helpers
├── web/                # Next.js Web Application
│   ├── src/app/        # App Router pages
│   └── src/components/ # UI Components (shadcn/ui)
└── docker-compose.yaml # Orchestration
```

---

## 📄 Documentation

Documentation for individual commands is auto-generated from the source code.

- **In-Discord:** Run `/help` to see an interactive guide.
- **Web:** Visit the `/commands` page on the deployed web interface.

---

## ⚖️ License

CereBro is open-source software licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)**. 

The AGPL-3.0 is a strong copyleft license specifically designed for network-over-a-network software. If you run a modified version of CereBro on a server and let the public access it, you **must** make your source code available to your users.

See the [LICENSE](LICENSE) file for the full text.

---

## Developer Getting Started

1. Make sure you're using node >= 20.9.0

   ```bash
   node --version
   ```

   1. If you're not, install nvm to manage node versions

   ```bash
   # install nvm (if not installed)
   curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.5/install.sh | bash
   # load nvm for current shell (or restart terminal)
   export NVM_DIR="$HOME/.nvm"
   [ -s "$NVM_DIR/nvm.sh" ] && \. "$NVM_DIR/nvm.sh"

   # install the exact version and set default
   nvm install 20.9.0
   nvm alias default 20.9.0
   nvm use default
   ```

1. Install pnpm
   ```bash
   corepack enable
   corepack prepare pnpm@latest --activate
   # or
   npm install -g pnpm
   ```
1. Install dependencies (from repo root)
   ```bash
   pnpm install --frozen-lockfile
   ```
1. Run locally

   ```bash
   # start DB + services via Docker Compose
   docker-compose up --build
   ```

   ```bash
   # Or run just the web and bot during development
   pnpm --filter web dev
   pnpm --filter @cerebro/bot dev
   ```

_Built with ❤️ for the MCOC Community._
