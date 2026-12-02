# Touchline Coach

A pitch-side football coaching and tactical analysis web application (PWA) built for **7v7, 8v8, and 11v11** squads. Touchline Coach brings together session scheduling, live drill timing, squad fitness/benchmark tracking, multi-coach real-time sync, and an interactive AI-assisted tactical board in a high-contrast black, white, and slate interface.

---

## Key Features

### 1. Tactical Coach Board (`Tactics`)
- **Playbook & AI Mode (`7v7`, `8v8`, `11v11`)**:
  - **Interactive Pitch & Phantom Routes**: Drag player icons and semi-solid **phantom destinations** (`run`, `pass`, `press`, `cover`) with step-wave ordering and live execution preview playback.
  - **Squad-Aware Tactics & Playbook Library**: Automatically assigns and ranks plays using current player speed, agility, endurance, and technical profiles alongside historical tactical templates.
  - **AI Tactical Trainer**: Categorizes saved plays in `TacticalPlays` across `7v7`, `8v8`, and `11v11` formats and uses the Gemini API to propose phantom movement improvements backed by historical efficiency metrics.
  - **Pattern Movement Heatmap**: Toggleable thermal overlay rendering spatial movement density from saved plays, playbook references, and logged training drill results.
  - **Clean Opponent Layer**: Show/hide opponent markers on demand, rendered in low-clutter matte slate tones that dim automatically when overlapping squad runs.
- **General Tactic Board (Free Placement)**:
  - Searchable, position-filtered **Squad Player Pile** and **Opponent Marker Set**.
  - Drag-and-drop or click-to-place pieces freely anywhere on the pitch, draw phantom runs, or drop preset `7v7`/`11v11` shapes.
  - **Drag-Out Removal**: Drag any placed player or opponent marker outside the pitch border to remove it back to its pile/set.

### 2. Sessions & Activities (`Sessions`)
- Create and manage training sessions, matches, and testing drills with custom units and benchmarks (`higher_is_better`, `lower_is_better`, or level-shuttle scoring).
- Track squad attendance and log individual drill results with automatic Personal Best (`PB`) detection.

### 3. Live Pitch-Side Timer (`Timer`)
- Quick stopwatch and live multi-player drill timing designed for one-handed pitch-side use.
- Add sessions or activities directly from the timer workspace and sync recorded times straight to the **Sessions** tab.

### 4. Squad Management & Reports (`My Squad` & `Reports`)
- Manage multi-team rosters, positions, shirt numbers, medical/injury notes, and bulk archiving.
- Inspect per-player metric sparklines across recent sessions and import/export squad data via CSV.

### 5. Multi-Coach Sync & Chat (`Chat` & Cloud Sync)
- **Offline-First Storage**: Local browser storage + IndexedDB cache with an outbox delta-sync engine so pitch-side changes work offline and reconcile cleanly.
- **Staff Collaboration**: Share squad codes / QR codes to invite assistant coaches, collaborate via WebSockets, and share tactical plays directly into staff chat.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons, Motion, `vite-plugin-pwa`
- **Backend**: Node.js, Express, `ws` (WebSockets), `tsx`
- **Database & Auth**: PostgreSQL + Drizzle ORM, Firebase Authentication & Admin SDK
- **AI**: Google Gemini API (`@google/genai`) via server-side endpoints (`/api/tactics/*`)

---

## Getting Started

### Prerequisites
- Node.js 20+
- PostgreSQL database (for cloud squad sync)
- Gemini API key (for AI tactical generation and AI Tactical Trainer)

### Installation

```bash
npm install
```

### Environment Variables

Create a `.env` file based on `.env.example`:

```env
GEMINI_API_KEY="your_gemini_api_key"
APP_URL="http://localhost:3000"
```

### Running Locally

```bash
# Start full-stack dev server (Express + Vite + WebSockets on port 3000)
npm run dev
```

### Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the development server (`tsx server.ts`) |
| `npm run build` | Build the production frontend bundle (`vite build`) |
| `npm run start` | Start the production server (`tsx server.ts`) |
| `npm run lint` | Run TypeScript type checking (`tsc --noEmit`) |
| `npm test` | Run unit tests (`tsx --test src/utils/*.test.ts src/server/*.test.ts`) |
