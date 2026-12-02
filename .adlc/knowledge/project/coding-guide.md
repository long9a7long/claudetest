---
kind: "project-coding-guide"
project: "TestClaudeQA"
---

# TestClaudeQA: coding guide

## Commands
- `npm start` runs `node server.js`; `npm test` runs the node:test suite (`node --test`) and must exit 0.

## Conventions
- Every Node file starts with `'use strict'`.
- Browser modules in `public/` are UMD (`module.exports` for Node/tests, a global such as `CartsUI`, `CartHistorySummary`, `QuotesUI` or `Calc` in the browser) and use ES5-style `var` and `function`. Server modules under `quotes/` and `carts/` use CommonJS with modern syntax.
- Server stores are factories (`createCartStore(options)`) that take an injectable clock `options.now` (a function returning milliseconds) and also export a default singleton. Test-only hooks are prefixed with an underscore (`_setStatus`, `_setShared`, `_reset`). The quotes modules use a different option name and clock type: `createStore({ clock })` expects a function returning a `Date`, while `createWorkflow({ store, clock })` expects a function returning milliseconds.
- Domain errors are thrown as `HttpError(status, message)`. Routers turn any error with a numeric `status` into `{ error: message }` with that status, and everything else into 500 `Internal error.`. Every error body has exactly one field, `error`. The quotes modules do not use `HttpError`; they throw plain `Error` objects with a numeric `status` set (local `makeError` and `httpError` helpers), and `quotes/routes.js` maps them the same way (500 body there is `Internal server error.`).
- Money is integer cents. Parse price strings by splitting on `.`, never by multiplying floats. Reuse `public/calc.js` for discount rules and formatting instead of rewriting them.
- Store methods that change or read on behalf of a user take a caller object `{ user, role }`; the exceptions are `createCart(owner, input)`, which takes the owner's user name string, and the quote store and workflow, whose methods take the user name string (and `role` as a separate argument where a role check is needed).
- Returned records are deep copies (`JSON.parse(JSON.stringify(record))`), so callers cannot mutate store state.
- The identity headers `X-User` and `X-Role` and the valid roles are defined once in `quotes/routes.js` and imported by `carts/router.js`; reuse them rather than redefining.
- Browser DOM modules build elements with `createElement` and `textContent` (no `innerHTML`) and show status as text, not colour alone.
- Browser modules that talk to the API take `document` and `fetch` as injected arguments (`createQuotesUI({ document, fetch, formatMoney })`, `CartsUI.init(doc, fetchImpl)`) so jsdom tests can supply them. The calculator talks to other page modules through `document` CustomEvents (`calc:success`, `calc:error`), not direct calls.

## Testing
- Tests use `node:test` with `node:assert/strict`. HTTP tests use `supertest` against `createApp({ now })` with a fake clock that advances in fixed steps; store tests build a fresh store per test. The quotes tests differ: `test/quotes-api.test.js` starts the real server with `start(0)` and calls `fetch`, resetting state with `quotesRouter._reset()` in `beforeEach`; `test/workflow.test.js` builds a store and workflow pair around one shared fake clock.
- `.adlc/testcases.yaml` holds declarative cases: `name`, `kind`, `skill_id`, `epic_key`, `module`, `export`, `args`, and `expect` (`equals`, `contains`, or `throws: {status, message}`). New AI-proposed cases are appended there with the comment `AI-proposed, human-approved`.
