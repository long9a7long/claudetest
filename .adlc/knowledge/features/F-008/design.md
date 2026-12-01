---
feature_id: "F-008"
title: "Quote approval workflow"
epic_key: "CQA-38"
origin: "request"
kind: "design"
---

# Quote approval workflow: design

## System overview
An Express/Node app with no database gains an in-memory quote approval workflow: a store with server-computed cent totals, a state machine with audit log, a header-role JSON API, and a vanilla JS quotes UI with actions and audit detail.

## Tech stack
- backend: Node.js with Express, in-memory quote store and workflow modules (quotes/store.js, quotes/workflow.js) reusing public/calc.js, tested with node:test
- frontend: Vanilla JS DOM scripts extending the existing single-page calculator UI, fetching /api/quotes, tested with jsdom
- other: node:test for unit and HTTP integration tests, jsdom for UI tests, Header-based auth (X-User, X-Role) with no login, Integer-cent money handling with lazy 7-day expiry and append-only in-memory audit log

## Design direction
Extend the existing calculator page with a quotes section using a simple single-column stacked layout, consistent spacing, and a compact list of quote rows with clearly grouped money amounts. Keep the existing typography and color palette, using restrained status accents (e.g. distinct Expired, Approved, Rejected labels that never rely on color alone) and standard button, select and inline form components. Meet a keyboard-accessible, semantic-HTML bar: labelled form controls, semantic lists for quotes and audit entries, visible focus states, text-based transitions, and a layout that reflows on narrow screens.

## Sub-tasks
- `SKILL_001` (backend) Implement Quote store and totals
- `SKILL_002` (config) Implement Lifecycle, approval and audit (after SKILL_001)
- `SKILL_003` (integration) Implement Quotes JSON API routes (after SKILL_002)
- `SKILL_004` (frontend) Implement Quotes screen and save (after SKILL_003)
- `SKILL_005` (database) Implement Quote actions and decisions UI (after SKILL_004)
- `SKILL_006` (frontend) Implement Quote audit detail view (after SKILL_005)
