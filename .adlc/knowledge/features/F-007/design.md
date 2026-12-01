---
feature_id: "F-007"
title: "[FE] Optional Enhancements: Thousands Formatting & Dark Mode"
epic_key: "CQA-7"
origin: "prd"
kind: "design"
---

# [FE] Optional Enhancements: Thousands Formatting & Dark Mode: design

## System overview
A small static frontend where public/app.js renders calculator results using the calc.js formatter with thousands grouping, and public/styles.css adds an automatic dark theme via CSS custom properties. Both are verified with node:test, using jsdom for DOM tests and a WCAG contrast check.

## Tech stack
- frontend: Vanilla JavaScript DOM rendering in public/app.js using the existing calc.js formatter, with plain CSS in public/styles.css
- other: node:test as the test runner, jsdom for DOM tests, CSS custom properties with a prefers-color-scheme media query for dark mode, WCAG contrast calculation via CSS token parsing in node:test

## Design direction
Token-driven theming: all colors are CSS custom properties on :root, with a @media (prefers-color-scheme: dark) block overriding them, so there is no JS toggle and no stored preference. The dark palette uses muted dark surfaces with light text, keeping the existing layout, spacing and typography unchanged. Accessibility bar is WCAG AA contrast (4.5:1 for text) enforced by automated tests, and money amounts use thousands separators for readability.

## Sub-tasks
- `SKILL_001` (database) Implement Grouped result amounts in UI with DOM tests
- `SKILL_002` (frontend) Implement Dark mode palette with contrast test
