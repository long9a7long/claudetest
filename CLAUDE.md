# TestClaudeQA

A small cart calculator: Node.js + Express serves a static, framework-free front end from `public/`. Price and Quantity go into a pure UMD module (`public/calc.js`) that returns totals, discount, and savings, or per-field validation messages. The app has two in-memory features on top of the calculator:

- **Quote approval workflow** (Epic CQA-38): quote store, lifecycle state machine with audit log, header-role JSON API under `/api/quotes`, and a quotes section on the page.
- **Saved Carts** (Epic CQA-51): in-memory cart store with owner-only mutations, per-cart history and a manager summary, exposed as a JSON API at `/api/carts` and a "Saved carts" section on the existing page.

This file holds project-level rules. Task details come from the ticket you are given. Read the existing code before adding to it, and follow the patterns already there.

## Tech Stack (do not add to it)

- **Runtime:** Node.js with Express. `express` is the **only** runtime dependency.
- **Server:** `server.js` at the repo root. It exports `{ app, start }`, reads the port from `process.env.PORT` (default `4173`), serves static files from `public/`, and mounts the JSON routers at `/api/quotes` and `/api/carts`.
- **Quote logic:** CommonJS modules `quotes/store.js` and `quotes/workflow.js`. They reuse `public/calc.js` via `require`.
- **Cart logic:** an Express **router** mounted at `/api/carts`, plus an in-memory **cart store module** that consumes `public/calc.js` for line and cart totals. Keep cart code in its own `carts/` directory, separate from `quotes/`.
- **Persistence:** none. There is **no database**. All quote and cart state lives in process memory and resets on restart. Do not add a database, ORM, file persistence, or cache layer. Ticket labels such as "database", "config", "integration" or "other" are loose category tags and do not change this. For example, "database: Saved carts section list" is a UI task, and "config: Cart visibility, listing and summary" is store/API logic.
- **Front end:** Vanilla HTML5, CSS3, and browser JavaScript using the DOM API and `fetch` against same-origin `/api/quotes` and `/api/carts`. No frameworks, no bundlers, no transpilers, no CDNs, no `@import`, no external or web fonts. The carts UI lives in the **existing** `public/index.html` page, not a new page.
- **Shared logic:** `public/calc.js` is a UMD module. It attaches to `window.Calc` in the browser and uses `module.exports` in Node and tests.
- **Tests:** built-in `node:test` and `node:assert`.
  - `jsdom` is allowed as a **devDependency only**, for DOM tests.
  - `supertest` is allowed as a **devDependency only**, for testing the `/api/carts` router and the exported `app` without binding a port.
  - Existing quote API tests may keep using `fetch` against `start()` on an ephemeral port.
  - Do not add other test runners or libraries (no Jest, Mocha, Playwright, etc.).
- Do not add any dependency without an explicit ticket requirement. If a task seems to need one, solve it with the platform first (for example `crypto.randomUUID` or a counter for ids).

## Repository Layout

```
server.js            Express app; exports { app, start }; mounts /api/quotes and /api/carts
package.json         scripts: start, test; express is the only runtime dependency
quotes/
  store.js           in-memory quote store, cent totals computed server-side
  workflow.js        lifecycle state machine, approval rules, audit log
carts/               saved-cart store (in-memory) and the /api/carts router
public/
  index.html         semantic app shell (single page: calculator, quotes, saved carts)
  styles.css         hand-written CSS, token-driven
  app.js             DOM wiring; consumes window.Calc, /api/quotes and /api/carts
  calc.js            pure UMD logic (no DOM, no I/O)
test/                node:test suites (server, API, calc, stores, workflow, UI/jsdom, contrast)
README.md            run instructions plus accessibility/Lighthouse verification notes
```

- Keep to this layout. If the repo already uses different file names inside `carts/`, follow what exists rather than renaming.
- Server-only code lives outside `public/` and must never be web-reachable. Do not serve the repo root.
- New UI code extends `public/app.js`, `public/index.html` and `public/styles.css`. Split into additional files under `public/` only if a ticket asks.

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
- Send security headers on every response, API responses included (for example `X-Content-Type-Options: nosniff`, a restrictive `Content-Security-Policy` allowing only same-origin assets and same-origin `fetch`, `Referrer-Policy`, `X-Frame-Options`/`frame-ancestors`). Disable `X-Powered-By`. Never set cookies or sessions.
- Do not add middleware packages (no helmet, cors, compression, etc.). Set headers by hand. Use Express's built-in `express.json()` with a small body size limit for JSON bodies.
- Because CSP restricts to same origin, **no inline `<script>`, no inline event handlers, no inline `style` attributes**. Put code in `app.js` and styles in `styles.css`. This also applies to elements built from JS: use classes, never `el.style` or `style=""`.
- Keep route handlers thin: parse and authorize the request, call the store/workflow, and map the result to a status code and JSON body. Business rules do not belong in handlers.

### Shared API conventions (`/api/quotes`, `/api/carts`)
- JSON in, JSON out. Always send `Content-Type: application/json` and one consistent error shape across every route (for example `{ "error": "<message>" }`, plus per-field messages for validation failures).
- **Identity comes from request headers**, not cookies, sessions, or tokens. Define each header name once as a constant and reuse it in routes, UI, and tests. Quotes use a role header. Carts need a user identity, plus a role for the manager summary. Reuse the same identity mechanism and the same user/role set as quotes. Do not invent a second auth scheme.
- Validate identity **before** touching state. A missing or unknown identity returns `401`/`403` as the ticket specifies.
- Status codes are meaningful and consistent: `400` invalid input, `401` missing/unknown identity, `403` identity known but not allowed (for example not the owner, not a manager), `404` unknown id (or a cart the caller may not see, if the ticket says visibility hides it), `409` illegal state transition, `2xx` on success. Never reveal stack traces.
- Never trust client-supplied totals, statuses, ids, owners, timestamps, or history/audit entries. The server computes everything derived.

### Quote store and workflow (`quotes/`)
- In-memory only. `store.js` exports a factory (for example `createStore()`) so tests get isolated instances, plus a default instance for the server.
- Money is computed server-side in **integer cents**, using `public/calc.js` rather than a re-implementation.
- `workflow.js` owns the lifecycle state machine, approval rules and audit log. Transitions not in the table are rejected (mapped to `409` by the route). Audit entries are append-only and written by the server.
- Do not change existing quote behavior or response shapes when working on carts.

### Cart store (`carts/`)
- In-memory only. Export a factory (for example `createCartStore()`) so each test gets an isolated instance, plus a default instance wired into the router. The router should be built from a store so tests can inject one.
- **Totals and lines:** a cart has an owner and a list of lines (price and quantity). Line and cart totals are computed server-side in integer cents via `public/calc.js`. Reject invalid lines with per-field messages. Never accept totals from the client.
- **Ownership:** only the owner may mutate a cart (rename, edit lines, archive/restore, delete, or whatever the lifecycle ticket defines). A non-owner gets `403`. Check ownership **before** applying any change.
- **Lifecycle:** carts have a status, `active` or `archived`. Mutations are gated by status as the ticket specifies, and an illegal action for the current status returns `409`. Keep the allowed transitions in one place in the store, not scattered across handlers.
- **Visibility and listing:** what a user sees in the list (own carts, others', manager view) is decided in the store. Filtering (for example by status) is applied after visibility, never before. Listing returns a stable, documented order.
- **History:** each cart has a per-cart change history. Entries are written by the store on every successful mutation (who, what, when) and are append-only. The client never submits history. Failed or rejected mutations do not write history.
- **Manager summary:** an aggregate over visible carts (for example counts by status and cent totals), restricted to the manager role. Compute it from the store, not in the UI.
- Return copies of cart objects, not live references into the store, so callers cannot mutate state.

### Front end (`public/`)
- `calc.js` stays pure: no DOM, no network, no globals beyond the UMD export.
- `app.js` wires the DOM. Keep API calls in small functions (for example one `fetch` helper that attaches the identity headers and parses the shared error shape), separate from rendering functions, so jsdom tests can stub `fetch`.
- Build DOM with `createElement`/`textContent`. **Never** use `innerHTML` with API or user data.
- **Saved carts section:** added below the existing calculator in `public/index.html`. It contains, in order, the **user/role picker** (reuse the one from the quotes screen, don't build a second), a status filter, a create form, the carts list, and a detail panel. Detail holds the editable lines table, action buttons, history, and (for managers) the summary.
- Every API failure shows a visible, distinct error message near the relevant control. Do not swallow errors or only `console.log` them.
- Disable action buttons the current user or cart status may not use (ownership and status gating). The server still enforces the rule, so the UI state is a convenience only.
- Re-render from server responses after each mutation. Do not keep a parallel client-side source of truth for totals or status.

## Design & UI Conventions

All UI work, including every Saved carts task, follows one visual language. **Reuse the existing `public/styles.css` tokens, classes and patterns first.** Do not ship unstyled elements, and do not introduce a second look.

**Tokens and spacing**
- Everything is driven by CSS custom properties in `styles.css`. Reuse the existing color, font, radius and spacing tokens. If a needed value has no token, add one to the token block, never a one-off literal inside a rule.
- Spacing uses a 4px-based scale: 4, 8, 12, 16, 24, 32. Use the same step for the same relationship everywhere (for example 16px between sibling controls, 24px between major panels). Do not use arbitrary pixel values.
- Layout of the Saved carts section is a **single-column stack**: picker, filter, create form, list, detail panel, with the same consistent vertical gap between each. No side-by-side master/detail on wide screens unless a ticket asks.

**Color and typography**
- Use the page's existing palette and font stack (system fonts only). Do not add colors, web fonts or icon fonts. Keep the existing type scale (headings for section titles, base size for body and table text, small size for hints and meta).
- Status must be clear but never conveyed by color alone: `active` and `archived` each get a distinct badge/class **and** a text label. Archived carts look visibly subdued (for example muted text/background tokens) while remaining readable.
- Error messages use the existing error color token, plus text (and an icon-free marker such as a "Error:" prefix or `role="alert"`). Distinguish error kinds (validation, forbidden, not found, conflict, network) with distinct, specific wording, not one generic "Something went wrong".
- Text and interactive-control contrast must meet WCAG AA (4.5:1 for text, 3:1 for UI boundaries and focus indicators). The repo has a contrast test, so extend it when you add color tokens or pairings.

**Components**
- **Buttons:** reuse the existing button classes. Primary for the main action in a form, secondary for the rest, and a clearly destructive variant for delete/archive. The disabled state needs a visibly different style (reduced emphasis, `not-allowed` cursor) in addition to the `disabled` attribute. Where a reason helps (not owner, archived), expose it as nearby text or `aria-describedby`, not only a tooltip.
- **Forms:** every input, select and textarea has a visible `<label>` bound with `for`/`id`. Show field-level validation messages next to the field, linked with `aria-describedby`, and set `aria-invalid="true"` on bad fields.
- **Lists:** carts render as a semantic list or table with the cart name, owner, status badge and total. The selected item has a visible selected state.
- **Lines table:** a real `<table>` with `<caption>` (or an accessible name), `<th scope>` headers, editable inputs labeled per row (for example "Quantity, line 2"), and add/remove buttons with accessible names that identify the line (for example `aria-label="Remove line 2"`). Totals are right-aligned in a footer row.
- **History and summary:** history is an ordered list, newest-first or as the ticket states, with the time in a `<time>` element. The summary is a compact definition list or small table. Both live in labeled regions.
- Money is always shown formatted from cents, in the same format as the calculator.

**Responsiveness and accessibility bar**
- Mobile-first. Layout must reflow at narrow widths (down to 320px) with **no horizontal page scroll**. The lines table may scroll horizontally inside its own container, or stack rows on narrow screens, but controls must stay reachable. Use relative units and media queries already established in `styles.css`.
- Semantic HTML: one `<h1>`, section headings in order, `<section>`/`<form>`/`<table>`/`<ul>` instead of generic `<div>`s, and buttons as `<button type="button|submit">`, never clickable `<div>`/`<span>`.
- Everything is keyboard-operable with a logical tab order and a visible `:focus-visible` style from the existing tokens. Never remove outlines without replacing them. No keyboard traps, and Enter submits forms.
- Announce dynamic changes: results of create/update/delete and error messages go in an `aria-live` region (polite for success, `role="alert"` for errors). After a destructive action, move focus somewhere sensible (for example the list heading or next item).
- Respect `prefers-reduced-motion`. Don't rely on animation to convey state.
- Keep the README's accessibility/Lighthouse notes accurate when you change the UI.

## Testing Expectations

- Every behavior change ships with tests in `test/`. Prefer small, isolated suites with a fresh store per test.
- **Cart store:** cover totals in cents, line validation, visibility/listing and filter order, owner-only mutation, status gating (`409`), history entries written only on success, and the manager summary.
- **Cart API (supertest against the exported `app`, or a router built from an injected store):** cover each route's success path and each of `400`, `401`, `403`, `404`, `409`, plus the error body shape, and that client-supplied totals, owner, status and history are ignored.
- **UI (jsdom + `node:test`, stubbing `fetch`):** cover rendering of the list, filter, create form, lines editing, disabled states for ownership and status, error messages, history and summary rendering, and key accessibility attributes (labels, `aria-live`, button names).
- Tests must not depend on a fixed port, the wall clock, or ordering between files. Inject or tolerate time and ids.
- Do not weaken or delete an existing test to make a change pass. If an existing test is genuinely wrong, say so in your summary.

## Epic CQA-38: Quote Approval Workflow

Quote store, lifecycle state machine with audit log, header-role `/api/quotes` API and quotes section. This is already built, so keep it working and treat its role picker and styles as shared building blocks.

## Epic CQA-51: Saved Carts

An in-memory Saved Carts store with owner-only mutations, per-cart history and a manager summary, exposed via a JSON API at `/api/carts` and a vanilla JS section on the existing page.

Planned subtasks, roughly in dependency order. Ticket category tags in parentheses are loose labels:

1. (backend) Cart store, lines and totals: store factory, line validation, cent totals via `calc.js`.
2. (config) Cart visibility, listing and summary: who sees which carts, status filter, manager summary.
3. (backend) Cart mutations and lifecycle: owner-only changes, `active`/`archived` gating, `409` on illegal transitions.
4. (other) Per-cart change history: append-only entries written by the store.
5. (frontend) Carts API identity, read routes: identity header handling, `GET` list/detail/summary/history routes under `/api/carts`.
6. (integration) Carts API change routes: create/update/line edit/lifecycle routes, status-code mapping.
7. (database) Saved carts section list: the section, picker reuse, filter and list rendering (UI only, still no database).
8. (frontend) Cart actions and line editing UI: create form, lines table with add/remove, action buttons with gating, error messages.
9. (frontend) Cart history and manager summary UI: history list and manager-only summary panel.

Implement only the subtask you are given, but build on the earlier pieces rather than duplicating them. If a prerequisite looks missing, implement the smallest compatible piece and say so in your summary.

## Working Agreements

- Make the smallest change that satisfies the ticket. Do not refactor unrelated code or reformat files you are not otherwise changing.
- Match the existing code style (CommonJS on the server, plain ES in the browser, no TypeScript, no build step). Keep functions small and name things for what they do.
- Use integer cents for money everywhere outside display formatting. Never do floating-point arithmetic on currency.
- Treat all request data as untrusted: validate type, range and length, and reject unknown or malformed fields with `400`.
- Do not commit secrets, add telemetry, or add network calls to anything outside the same origin.
- Before finishing: run `npm test`, confirm the server starts with `npm start`, and check that nothing you added requires a new dependency, inline script/style, or a file outside the layout above.
- In your final summary state what changed, which tests were added, the actual `npm test` result (with failures quoted if any), and anything you skipped or were unsure about.

## Design system
`DESIGN.md` at the repo root is the binding design system for all UI work. Use only its tokens (no hardcoded colours or ad-hoc pixel values), build screens from its shared components and page templates, and implement its Foundation Tasks before feature UI. Phase 6 lints UI code against its token block.

