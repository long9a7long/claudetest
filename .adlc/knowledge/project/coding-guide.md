---
kind: "project-coding-guide"
project: "TestClaudeQA"
---

# TestClaudeQA: coding guide

## Commands
- `npm start` runs `node server.js`; `npm test` runs the node:test suite (`node --test`) and must exit 0.

## Conventions
- Every Node file starts with `'use strict'`.
- Browser modules in `public/` are UMD (`module.exports` for Node/tests, a global such as `CartsUI`, `CartHistorySummary` or `Calc` in the browser) and use ES5-style `var` and `function`. Server modules under `quotes/` and `carts/` use CommonJS with modern syntax.
- Server stores are factories (`createCartStore(options)`) that take an injectable clock `options.now` (a function returning milliseconds) and also export a default singleton. Test-only hooks are prefixed with an underscore (`_setStatus`, `_setShared`).
- Domain errors are thrown as `HttpError(status, message)`. Routers turn any error with a numeric `status` into `{ error: message }` with that status, and everything else into 500 `Internal error.`. Every error body has exactly one field, `error`.
- Money is integer cents. Parse price strings by splitting on `.`, never by multiplying floats. Reuse `public/calc.js` for discount rules and formatting instead of rewriting them.
- Store methods that change or read on behalf of a user take a caller object `{ user, role }`; the exception is `createCart(owner, input)`, which takes the owner's user name string.
- Returned records are deep copies (`JSON.parse(JSON.stringify(record))`), so callers cannot mutate store state.
- The identity headers `X-User` and `X-Role` and the valid roles are defined once in `quotes/routes.js` and imported by `carts/router.js`; reuse them rather than redefining.
- Browser DOM modules build elements with `createElement` and `textContent` (no `innerHTML`) and show status as text, not colour alone.

## Testing
- Tests use `node:test` with `node:assert/strict`. HTTP tests use `supertest` against `createApp({ now })` with a fake clock that advances in fixed steps; store tests build a fresh store per test.
- `.adlc/testcases.yaml` holds declarative cases: `name`, `kind`, `skill_id`, `epic_key`, `module`, `export`, `args`, and `expect` (`equals`, `contains`, or `throws: {status, message}`). New AI-proposed cases are appended there with the comment `AI-proposed, human-approved`.
