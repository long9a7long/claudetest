# TestClaudeQA

A small cart calculator: Node.js + Express serves a static, framework-free front end from `public/`. Price and Quantity go into a pure UMD module (`public/calc.js`) that returns totals, discount, and savings, or per-field validation messages. The app is being extended with an in-memory **quote approval workflow** (Epic CQA-38): a quote store, a lifecycle state machine with audit log, a header-role JSON API under `/api/quotes`, and a quotes section on the existing page. This file holds project-level rules. Task details come from the ticket you are given.

## Tech Stack (do not add to it)

- **Runtime:** Node.js with Express. `express` is the **only** runtime dependency.
- **Server:** `server.js` at the repo root. It exports `{ app, start }`, reads the port from `process.env.PORT` (default `4173`), serves static files from `public/`, and mounts the `/api/quotes` JSON routes.
- **Quote logic:** plain CommonJS modules `quotes/store.js` (in-memory store, server-computed totals) and `quotes/workflow.js` (state machine, approval rules, audit log). They reuse `public/calc.js` via `require`.
- **Persistence:** none. There is **no database**. All quote state lives in process memory and resets on restart. Do not add a database, ORM, file persistence, or cache layer. Ticket labels such as "database" or "config" are loose category tags; they do not change this.
- **Front end:** Vanilla HTML5, CSS3, and browser JavaScript using the DOM API and `fetch` against same-origin `/api/quotes`. No frameworks, no bundlers, no transpilers, no CDNs, no `@import`, no external or web fonts.
- **Shared logic:** `public/calc.js` is a UMD module. It attaches to `window.Calc` in the browser and uses `module.exports` in Node and tests.
- **Tests:** built-in `node:test` and `node:assert`. `jsdom` is allowed as a **devDependency only**, for DOM tests. Do not add other test runners or libraries (no Jest, Mocha, Playwright, supertest, etc.). Test the API with `fetch` against `start()` on an ephemeral port.
- Do not add any dependency without an explicit ticket requirement. If a task seems to need one, solve it with the platform first (for example `crypto.randomUUID` or a counter for ids).

## Repository Layout

```
server.js            Express app; exports { app, start }; mounts /api/quotes
package.json         scripts: start, test; express is the only dependency
quotes/
  store.js           in-memory quote store, cent totals computed server-side
  workflow.js        lifecycle state machine, approval rules, audit log
public/
  index.html         semantic app shell (single page, calculator + quotes section)
  styles.css         hand-written CSS, token-driven
  app.js             DOM wiring; consumes window.Calc and /api/quotes
  calc.js            pure UMD logic (no DOM, no I/O)
test/                node:test suites (server, API, calc, store, workflow, UI/jsdom, contrast)
README.md            run instructions plus accessibility/Lighthouse verification notes
```

Keep to this layout. Server-only code lives outside `public/` and must never be web-reachable. Do not put anything the server should expose outside `public/`, and do not serve the repo root. New quote-related UI code extends `public/app.js` and `public/styles.css` (split into additional files under `public/` only if a ticket asks).

## Commands

- Install: `npm install`
- Run: `npm start` (listens on `PORT` or `4173`)
- Test: `npm test` (runs `node --test`). Run it before declaring any task done, and report failures honestly with their output.

Keep `package.json` scripts working. If you add a test file, make sure `npm test` picks it up.

## Architecture Rules

### Server (`server.js`)
- Export `{ app, start }`. Importing the module must **not** start listening. Only `start()` (or direct `node server.js` execution) binds the port.
- `start(port)` honors an explicit port, then `process.env.PORT`, then `4173`. It must return something tests can close (the `http.Server` or a promise of it).
- Static files are served from `public/` only. Unknown non-API paths return 404.
- Send security headers on every response, API responses included (for example `X-Content-Type-Options: nosniff`, a restrictive `Content-Security-Policy` that allows only same-origin assets and same-origin `fetch`, `Referrer-Policy`, `X-Frame-Options`/`frame-ancestors`). Disable `X-Powered-By`. Never set cookies or sessions.
- Do not add middleware packages (no helmet, cors, compression, etc.). Set headers by hand. Use Express's built-in `express.json()` with a small body size limit for JSON bodies.
- Because CSP restricts to same origin, **no inline `<script>`, no inline event handlers, no inline `style` attributes**. Put code in `app.js` and styles in `styles.css`.
- Keep route handlers thin: parse and authorize the request, call the store/workflow, and map the result to a status code and JSON body. Business rules do not belong in handlers.

### Quotes API (`/api/quotes`)
- JSON in, JSON out. Always send `Content-Type: application/json` and a consistent error shape (for example `{ "error": "<message>" }`, plus per-field messages for validation failures). Use the same shape across every route.
- **Role comes from a request header**, not from cookies, sessions, or tokens. Define the header name once as a constant and reuse it in routes, UI, and tests. Roles are a small closed set. A missing or unknown role returns `401`/`403` as the ticket specifies. Check the role **before** touching state.
- Status codes are meaningful and consistent: `400` for invalid input, `401`/`403` for role problems, `404` for unknown quote ids, `409` for an illegal state transition, and `2xx` on success. Do not reveal stack traces.
- Never trust client-supplied totals, statuses, ids, timestamps, or audit entries. The server computes everything derived.

### Quote store (`quotes/store.js`)
- In-memory only. Export a factory (for example `createStore()`) so tests get isolated instances, plus a default instance for the app. State must never leak between tests.
- **Totals are computed on the server in integer cents** by reusing `Calc` (`public/calc.js`) so the quote page, the calculator, and the API can never disagree. Do not reimplement the discount, rounding, or parsing rules in the store.
- Return copies (or frozen objects) from the store so callers cannot mutate internal state.
- Ids and timestamps come from injectable sources (a clock function and an id generator with sensible defaults) so tests are deterministic.

### Quote workflow (`quotes/workflow.js`)
- A single explicit state machine. Define the states and the allowed transitions (including which role may perform each) in one frozen table. Nothing else decides legality. Illegal transitions throw or return a typed error that the API maps to `409`.
- Statuses include at least Draft/Submitted-style progress states and the terminal-looking outcomes **Approved**, **Rejected**, and **Expired**. Use the exact status strings from the ticket and keep them stable, since the UI and tests assert on them.
- Every successful transition appends an **audit entry** (who/role, from-status, to-status, timestamp, and the decision reason or comment if any). The audit log is append-only. Failed or rejected attempts do not mutate state or the log.
- Expiry is evaluated against the injected clock, never `Date.now()` scattered through the code.

### `calc.js`
- Pure and dependency-free. No DOM access, no `fetch`, no `Date`/randomness, no globals except the UMD attachment.
- Business constants are exposed as a **frozen** object (`Object.freeze`). Never hardcode those values elsewhere. Read them from `Calc`.
- **Money is integer cents.** Convert at the boundary, do all arithmetic in integers, and convert back only for formatting. Never accumulate floats. This applies to the store, the API payloads (cent integers, not formatted strings), and the UI.
- The discount is 10%, rounded **half-up** in cents. Test the rounding edges.
- Parsing is **strict**: reject empty strings, whitespace-only values, non-numeric text, `NaN`, `Infinity`, exponents or hex if the spec forbids them, and out-of-range values. Do not use lenient `parseFloat` or `Number()` coercion on its own.
- Validation returns per-field message strings. Keep the exact wording stable, since UI tests assert on it. Change a message only if the ticket says so.
- Formatting always yields exactly 2 decimals. Thousands grouping (for example `1,234.50`) is done in the shared formatter in `calc.js`, not ad hoc in the UI. Do not rely on locale-dependent `toLocaleString` unless the output is pinned and tested.
- Keep existing `Calc` exports backward compatible. Add new functions rather than changing the signatures the calculator UI already uses.

### `app.js` (UI wiring)
- Vanilla DOM only. Look up elements by `id`. Use `textContent`, never `innerHTML` with user-derived data (quote names, notes, audit reasons are all user-derived).
- Forms use `novalidate`. All validation goes through `Calc` (client side) and the API's per-field messages (server side). Do not duplicate parsing or math in the UI. Display the server-computed cent totals, formatted with the shared `Calc` formatter.
- Invalid input **clears stale results** so an old total is never shown beside an error.
- The UI calls `/api/quotes` with `fetch`, sends the role header, and handles non-2xx responses by showing the error message in the UI (never silently failing). While a request is in flight, disable the triggering button to prevent double submits. After a state-changing action, re-render from the server's response rather than guessing the new state.
- Keep DOM wiring testable under jsdom. Initialize on `DOMContentLoaded` or an exported init function, accept an injectable `fetch`, and do not depend on a real browser layout.

## Design & UI Conventions

Every UI change follows one visual language. Never ship unstyled default controls, and never introduce a second look. The quotes section **extends the existing calculator page**; it does not get its own theme.

### Tokens (single source of truth)
- All design values are CSS custom properties on `:root` in `public/styles.css`: colors, spacing scale, type scale, radius, font stack. Component rules use `var(--...)` and **never hardcode** hex values, pixel spacing, or font names outside the token block. Reuse existing tokens before adding new ones.
- **Spacing scale** is a 4px-based set of tokens (for example `--space-1: 0.25rem`, `--space-2: 0.5rem`, `--space-3: 0.75rem`, `--space-4: 1rem`, `--space-6: 1.5rem`, `--space-8: 2rem`). Use only these. Label→input→error spacing is consistent across all fields, and the gap between rows in a list is consistent across all lists.
- **Typography:** keep the existing system font stack (`system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`) and existing type scale. One `h1` for the page. The quotes section and its subsections use `h2`/`h3` in order. Label and body text about 1rem, helper and secondary text about 0.875rem, line-height about 1.5. Totals and money amounts are heavier than surrounding text. Use tabular numerals for money where supported so amounts align.
- **Color:** keep the existing restrained neutral palette plus **one** accent (primary button, focus ring, links). Keep the existing semantic tokens (such as the red error tone for invalid borders and messages). Status accents for quotes are restrained, muted tints built from semantic tokens. Do not add new hues ad hoc. All text/background pairs meet WCAG AA contrast (4.5:1 normal text, 3:1 large text and UI boundaries). The contrast test in `test/` must keep passing; extend it when adding tokens.

### Layout
- **Single-column, stacked layout.** The quotes section sits below the calculator in the same column and container width. No multi-column grids, sidebars, modals, or tab systems unless a ticket demands them.
- Group content with semantic sections (`<section>` with a heading) and consistent spacing between groups.
- The layout must **reflow on narrow screens** (down to 320px wide) with no horizontal scrolling and no fixed pixel widths. Use fluid widths, `rem`-based spacing, and wrapping flex rows. Touch targets are at least about 44px tall on buttons and selects.

### Components
- **Quote list:** a semantic `<ul>` of compact rows (`<li>`). Each row shows the quote identity, a status label, and a **clearly grouped money block** (for example subtotal, discount, total) with labelled amounts, right-aligned or aligned consistently, using the shared formatter. Rows are compact, with a subtle border or divider, not heavy cards.
- **Audit detail:** a semantic list (`<ol>` for chronological order, or `<ul>`) of audit entries. Each entry shows the transition (from → to as text), the actor role, the timestamp, and the reason if present. Use `<time>` for timestamps.
- **Status labels:** a small pill/badge for **Expired**, **Approved**, **Rejected** (and any other status) with a muted tint. Status is **never conveyed by color alone**: the label text always states the status, and an additional non-color cue (text or a plain symbol marked `aria-hidden`) is welcome. Do not rely on icons from external libraries.
- **Controls:** use standard `<button>`, `<select>`, `<input>`, `<textarea>` elements, styled via tokens. One primary button style (accent) and one secondary style (neutral/outlined). Destructive or terminal decisions (for example Reject) are clearly worded, not just colored. Do not replace native controls with custom div-based widgets.
- **Forms:** every control has a visible `<label>` bound with `for`/`id`. Helper text and error messages are linked with `aria-describedby`; invalid fields get `aria-invalid="true"`. Error text is concrete and sits directly under its field. Inline forms (for example a decision reason) appear in place within the row or detail, not in a popup.
- **Transitions and feedback:** state changes are communicated through **text** (for example "Quote approved", the updated status label, the new audit entry), announced via a polite live region (`role="status"` / `aria-live="polite"`) for success and `role="alert"` for errors. Avoid animation-dependent feedback. Respect `prefers-reduced-motion`.
- Empty and loading states are written out in text ("No quotes yet", "Loading quotes…"), not left blank.

### Accessibility bar
- Semantic HTML first (`main`, `section`, `h1`–`h3`, `ul`/`ol`, `label`, `button`). ARIA only where native semantics fall short.
- Everything is operable by keyboard with a logical tab order. Buttons are real `<button>` elements. After an action that re-renders content, keep or restore focus to a sensible element so keyboard users do not lose their place.
- **Visible focus states** on every interactive element (a clear `:focus-visible` outline using the accent token, never `outline: none` without a replacement).
- Every action button in a list has an accessible name that identifies its quote (for example visible text plus `aria-label` or visually-hidden text such as "Approve quote Q-12").
- Target a Lighthouse accessibility score of 100 on the page. Keep the README's verification notes current when the UI changes.

## Testing Expectations

- Every behavior change comes with tests in `test/`. Pure logic first: `calc`, `quotes/store`, and `quotes/workflow` are tested directly, with injected clock and id generator.
- **Workflow tests** cover every allowed transition, every disallowed transition, role restrictions, audit entry contents and ordering, and expiry boundaries.
- **API tests** start the server on an ephemeral port via `start(0)`, call it with `fetch`, and close it afterwards. Cover success paths, `400`/`401`/`403`/`404`/`409`, and the security headers on API responses.
- **UI tests** use jsdom with a stubbed `fetch`. Assert on text, roles, labels, `aria-*` attributes, list semantics, and focus handling, not on pixels. Money assertions use integer cents and the exact formatted string.
- Tests must be deterministic, isolated, and free of real network access beyond localhost. Don't leave servers listening after a test finishes.

## General Working Rules

- Make the smallest change that fully satisfies the ticket, and match the style of the surrounding code (CommonJS on the server, UMD in `calc.js`, no build step).
- Do not rewrite or reformat unrelated files. Do not change existing validation wording, exported names, or stable status strings without a ticket saying so.
- Never hardcode secrets, absolute paths, or ports. Never log request bodies containing user-entered text beyond what's needed.
- Update `README.md` when run instructions, the API surface, or accessibility verification steps change.
- If a ticket conflicts with this file, follow the ticket for that behavior and say so in your summary. If requirements are ambiguous, choose the simplest interpretation consistent with this file and state the assumption.
- When you finish, report what changed, which tests you ran, and the results. If something failed or was skipped, say so plainly.

## Current Epic: CQA-38 — Quote approval workflow

Context for sequencing work, not a task spec (the ticket you are given is authoritative). Build order follows dependencies:

1. **Quote store and totals** — `quotes/store.js`, server-computed cent totals reusing `Calc`.
2. **Lifecycle, approval and audit** — `quotes/workflow.js`, the transition table, and the append-only audit log.
3. **Quotes JSON API routes** — `/api/quotes` with header-role authorization, wired in `server.js`.
4. **Quotes screen and save** — the quotes section in `index.html`/`app.js`/`styles.css`: list rows, a save form, and server-fetched data.
5. **Quote actions and decisions UI** — per-quote actions (submit, approve, reject, and so on) with a decision reason form, driven by the allowed transitions for the current role.
6. **Quote audit detail view** — a semantic list of audit entries for a selected quote.

Later steps may assume earlier ones exist, but do not implement a later step's scope while working on an earlier ticket.

## Design system
`DESIGN.md` at the repo root is the binding design system for all UI work. Use only its tokens (no hardcoded colours or ad-hoc pixel values), build screens from its shared components and page templates, and implement its Foundation Tasks before feature UI. Phase 6 lints UI code against its token block.

