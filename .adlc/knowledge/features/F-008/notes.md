---
feature_id: "F-008"
title: "Quote approval workflow"
epic_key: "CQA-38"
kind: "notes"
---

# F-008: Quote approval workflow: notes

Built in six PRs (CQA-45 to CQA-50): store, workflow, JSON API, quotes screen with actions, and audit detail view.

## What was built and where
- `quotes/store.js`: `createStore({ clock })` and a default singleton. `createQuote(input, user)`, `getQuote`, `listQuotes({ owner, status })`, `updateQuote(id, patch, user)`, `countOpenQuotes`, `_setStatus`, `_reset`, plus `OPEN_QUOTE_LIMIT` (20). Validation and totals come from `Calc.validateInputs` and `Calc.calculate`.
- `quotes/workflow.js`: `createWorkflow({ store, clock })` with `submit`, `approve`, `reject`, `withdraw`, `getAuditLog`, `getQuote`; constants `AUTO_APPROVE_THRESHOLD_CENTS` (50000) and `EXPIRY_MS`. It holds the audit log and the submission times, and changes status through `store._setStatus`.
- `quotes/routes.js`: Express router mounted at `/api/quotes` in `server.js` (before the static middleware). Routes: `GET /`, `POST /`, `GET /:id`, `GET /:id/audit`, `POST /:id/submit|approve|reject|withdraw`. Exports `ROLE_HEADER`, `USER_HEADER`, `VALID_ROLES`, `_reset`.
- `public/quotes.js` (global `QuotesUI`, factory `createQuotesUI`, helper `getAvailableActions`), a Quotes section in `public/index.html`, and `calc:success` / `calc:error` events dispatched from `public/app.js`.
- README sections "Quotes API" and "Quotes screen" describe the API and UI; the accessibility section's tab order now ends with the quotes user picker.
- Tests: `test/quotes-store.test.js`, `test/workflow.test.js`, `test/quotes-api.test.js`; extra cases in `.adlc/testcases.yaml` for `createQuote` and `getAvailableActions`.

## Decisions and where the code differs from the spec
- Quote money fields are `subtotal`, `discount`, `total` (integer cents), not `subtotalCents`, `discountCents`, `totalCents` as the spec's API shape says. `POST /api/quotes` returns the raw store record, which also carries `priceInput`, `quantityInput`, `description`, `customer`, `createdAt`, `updatedAt`.
- The returned quote has no `submittedAt` or `expired` field in the code shown. The workflow's `getQuote` instead reports a submitted quote past 7 days as status `expired`; the UI accepts either `status === 'expired'` or `expired === true`.
- `store.updateQuote` exists (owner only, draft only) but `quotes/routes.js` has no `PATCH /:id` route, so editing a draft is not available over HTTP. The router answers `PATCH` on a quote with its 404 `Not found.`.
- `GET /api/quotes` returns every quote to every valid role (no owner filter for shoppers), as `{ quotes: [...] }`. The audit route returns `{ entries: [...] }`.
- `X-User` is optional and defaults to the role name; the spec treats both headers as required.
- The quotes list row shows subtotal, discount and total and the creation time (`createdAt`), not the submission time the spec asks for.
- The user picker offers only two fixed identities, `shopper-1` and `manager-1`, so one shopper and one manager exist in the UI. A manager cannot decide their own quote only if the quote owner is `manager-1`.
- `createApp(options)` with an injectable `now` is not part of these diffs. The router creates one store and workflow at module load, so the quotes API has no injectable clock at the HTTP level and the expiry tests use the factories directly.
- Expiry is checked after the transition check, and a reject reason is validated after both; a quote that is not `submitted` therefore gives 409 before any reason error.

## Lessons for later work
- Expiry state is split: `submittedAt` lives in the workflow, status lives in the store. A workflow built on a different store than the one the quote was created in will not know when a quote was submitted.
- Expired quotes stay `submitted` in the store, so they keep counting toward the open-quote limit until withdrawn.
- Because the router holds one shared store and workflow per process, API tests must call `quotesRouter._reset()` before each test.
- Ids in the audit and list UI are derived from `Q-` ids, and the client re-fetches the audit entries after an action on a quote whose Details panel is open.
