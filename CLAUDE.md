# CLAUDE.md — Founder Finder

This file provides guidance for AI assistants working in this repository.

## Project Overview

**Founder Finder** is a simple full-stack web application that looks up company founders by querying the Wikipedia API based on a website domain name. Users enter a website (e.g. `stripe.com`), the backend strips it to the company name, searches Wikipedia, extracts the founder from the infobox or first paragraph, stores the result in SQLite, and returns it to the frontend.

---

## Repository Structure

```
founder-finder/
├── public/
│   └── index.html       # Single-page frontend (vanilla HTML/CSS/JS)
├── server.js            # Express backend — all API routes + Wikipedia logic
├── package.json         # Dependencies and npm scripts
├── package-lock.json    # Locked dependency tree
├── render.yaml          # Render.com deployment configuration
└── founders.db          # SQLite database (created at runtime, not committed)
```

There is no build step. The project is intentionally minimal — one backend file, one frontend file.

---

## Tech Stack

| Layer      | Technology                              |
|------------|-----------------------------------------|
| Runtime    | Node.js >= 18.0.0                       |
| Backend    | Express 5.x (CommonJS, `require`)       |
| Database   | SQLite via `better-sqlite3` (sync API)  |
| Scraping   | `cheerio` for HTML parsing              |
| HTTP       | Native `fetch` (Node 18+, no axios)     |
| Frontend   | Vanilla JS, no framework, no bundler    |
| Deployment | Render.com (`render.yaml`)              |

**Installed but not yet wired up in `server.js`:** `e2b` and `@e2b/code-interpreter` — these are in `package.json` but unused in current code.

---

## Running Locally

```bash
npm install
npm start          # Starts server on http://localhost:3000
```

The server reads `PORT` from the environment and defaults to `3000`. No `.env` file is required to run locally — the only env var used is `PORT`.

`founders.db` is created automatically on first run in the project root.

---

## API Endpoints

### `POST /api/search`
Search for a company founder.

**Request body:**
```json
{ "website": "stripe.com" }
```

**Response:**
```json
{
  "id": 1,
  "website": "stripe.com",
  "founder": "Patrick Collison, John Collison",
  "searched_at": "2026-02-25T10:00:00.000Z"
}
```

- Returns `400` if `website` is missing.
- Returns `500` on unexpected errors.
- `founder` is `null` if Wikipedia lookup fails.

### `GET /api/searches`
Returns up to 50 most recent searches, ordered newest first.

### `DELETE /api/searches/:id`
Deletes a search record by integer ID. Returns `{ "success": true }`.

### Static assets
Express serves everything in `public/` as static files. `/` returns `public/index.html`.

---

## Database Schema

File: `founders.db` (SQLite, created at runtime)

```sql
CREATE TABLE IF NOT EXISTS searches (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  website     TEXT NOT NULL,
  founder     TEXT,
  searched_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

`better-sqlite3` uses a **synchronous** API — all DB calls in `server.js` are blocking (no `await` needed for DB operations).

---

## Founder Detection Algorithm

The core logic lives in two functions in `server.js`:

### `searchWikipedia(companyName)` (lines 66–133)
1. Calls `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=<name>+company` to get up to 5 candidate pages.
2. For each candidate, fetches the full parsed HTML via `action=parse`.
3. **Method 1 (infobox):** Iterates `.infobox tr` rows looking for a `<th>` whose text contains `"founder"` or `"founded by"`, then reads the `<td>` value.
4. **Method 2 (first paragraph):** Runs a regex against the first `<p>` tag looking for patterns like `"founded by John Smith"` or `"founded in 1998 by John Smith"`.
5. Returns the first match found, or `null` if nothing is found across all candidates.

### `cleanFounderName(text)` (lines 135–154)
- Strips Wikipedia citation markers (`[1]`, `[2]`, etc.)
- Collapses whitespace and newlines.
- Removes parenthetical asides.
- Splits on commas/newlines, trims each part, and returns up to **4 founders** joined by `", "`.

---

## Frontend Behaviour (`public/index.html`)

- On page load, `loadHistory()` fetches `/api/searches` and renders the history list.
- `findFounder()` POSTs to `/api/search`, shows a loading/success/error state, then calls `loadHistory()` to refresh.
- `deleteSearch(id)` calls `DELETE /api/searches/:id`, then refreshes history.
- The Enter key on the input triggers `findFounder()`.
- **No framework, no bundler, no transpilation** — plain ES2020+ browser JS using `async/await` and template literals.

---

## Development Conventions

- **Module system:** CommonJS (`require`/`module.exports`). Do not mix in ES module `import` syntax in `server.js`.
- **No TypeScript.** Do not add a `tsconfig.json` or `.ts` files unless explicitly requested.
- **No linter/formatter config.** Keep code consistent with the existing style (2-space indentation, single quotes).
- **No test framework.** The `test:e2b` script references `test-e2b.mjs` which does not currently exist.
- **Database interactions are synchronous** (`better-sqlite3`). Do not wrap them in `await` or Promises.
- **Outbound HTTP uses native `fetch`** (Node 18+). Do not add `node-fetch` or `axios`.
- **Do not commit `founders.db`** — it is a runtime artifact and should be in `.gitignore` (add one if missing).

---

## Deployment

Deployed on **Render.com** via `render.yaml`:

```yaml
services:
  - type: web
    name: founder-finder
    runtime: node
    buildCommand: npm install
    startCommand: npm start
    envVars:
      - key: NODE_ENV
        value: production
```

No Docker, no CI pipeline, no build step — Render runs `npm install` then `npm start` directly.

---

## Known Limitations / Areas to Be Aware Of

- **No input sanitisation on the frontend** — `search.website` and `search.founder` are rendered as raw `innerHTML` in history items; this is an XSS risk if the stored data contains HTML.
- **Wikipedia rate limits** — no retry/backoff or caching between requests; heavy use could be rate-limited.
- **`founders.db` is ephemeral on Render** — Render's free tier does not persist the filesystem between deploys, so search history is lost on each deploy.
- **`e2b` / `@e2b/code-interpreter` dependencies are unused** — they add install time; remove or wire them up as appropriate.
- **No `.gitignore`** — `founders.db` and `node_modules` should be ignored.
