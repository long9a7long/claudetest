---
feature_id: "F-004"
title: "[FE] Calculator Form, Validation Errors & Results Display"
epic_key: "CQA-4"
origin: "prd"
kind: "design"
---

# [FE] Calculator Form, Validation Errors & Results Display: design

## System overview
A client-side calculator page where a novalidate form submits Price and Quantity to calc.js, which returns results or per-field validation messages. The UI renders them accessibly, clears stale results on invalid input, and is verified with jsdom tests.

## Tech stack
- frontend: Static HTML5, CSS and vanilla JavaScript (DOM API) in public/index.html, public/styles.css and public/app.js, consuming the calc.js module
- other: jsdom for DOM-based UI tests, node:test as the test runner (test/ui.test.js)

## Design direction
Single centered card layout on the existing app shell, with a vertical form stack, consistent spacing between label, input and error text, and a results panel beneath the Calculate button. Neutral palette with a clear accent for the primary button and a distinct red error color for invalid fields and messages, using system sans-serif typography with readable label and helper sizes. Accessibility is the bar: visible labels, aria-invalid and aria-describedby linking inputs to their error containers, visible focus states, sufficient color contrast, and a layout that works on mobile and desktop widths.

## Sub-tasks
- `SKILL_001` (database) Implement Calculator form, submit handler and results display
- `SKILL_002` (config) Implement Field errors, accessibility states and jsdom UI tests (after SKILL_001)
