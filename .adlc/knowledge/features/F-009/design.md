---
feature_id: "F-009"
title: "Saved Carts"
epic_key: "CQA-51"
origin: "request"
kind: "design"
---

# Saved Carts: design

## System overview
A plain Node/Express app gains an in-memory Saved Carts store with owner-only mutations, history and manager summary, exposed via a JSON API at /api/carts and a vanilla JS section on the existing page.

## Tech stack
- backend: Node.js with Express router mounted at /api/carts, in-memory cart store module consuming calc.js, tested with supertest and node:test
- frontend: Vanilla JavaScript DOM scripting with fetch in the existing public/index.html page, tested with jsdom and node:test
- other: node:test, supertest, jsdom, calc.js (existing totals module)

## Design direction
Add a 'Saved carts' section below the existing calculator, reusing the page's current styles.css and the quotes screen's user/role picker, with a single-column stacked layout and consistent spacing between the picker, filter, create form, list and detail panel. Use the existing typography and color palette, with clear visual states for status (active/archived), disabled action buttons for ownership and status gating, and distinct error messages. Use semantic HTML with labeled form controls, an editable lines table with accessible add/remove buttons, keyboard-operable actions and a layout that reflows on narrow screens.

## Sub-tasks
- `SKILL_001` (backend) Implement Cart store, lines and totals
- `SKILL_002` (config) Implement Cart visibility, listing and summary (after SKILL_001)
- `SKILL_003` (backend) Implement Cart mutations and lifecycle (after SKILL_001, SKILL_002)
- `SKILL_004` (other) Implement Per-cart change history (after SKILL_003)
- `SKILL_005` (frontend) Implement Carts API identity, read routes (after SKILL_002)
- `SKILL_006` (integration) Implement Carts API change routes (after SKILL_003, SKILL_004, SKILL_005)
- `SKILL_007` (database) Implement Saved carts section list (after SKILL_005)
- `SKILL_008` (frontend) Implement Cart actions and line editing UI (after SKILL_006, SKILL_007)
- `SKILL_009` (frontend) Implement Cart history and manager summary UI (after SKILL_006, SKILL_007)
