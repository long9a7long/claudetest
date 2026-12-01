---
feature_id: "F-005"
title: "[FE] Calculator UX Enhancements: Savings, Threshold Hint, Clear & Error Focus"
epic_key: "CQA-5"
origin: "prd"
kind: "design"
---

# [FE] Calculator UX Enhancements: Savings, Threshold Hint, Clear & Error Focus: design

## System overview
A client-side vanilla JS calculator page that computes totals and discounts via calc.js helpers. It adds a savings/threshold hint in an aria-live region, plus a Clear button and error focus management, tested with node:test and jsdom.

## Tech stack
- frontend: Vanilla JavaScript with direct DOM manipulation (public/index.html, app.js, styles.css), no framework
- other: calc.js savings/remaining helper functions, node:test test runner, jsdom for DOM testing

## Design direction
Compact single-column form layout with consistent vertical spacing; results region shows a savings line and a threshold hint as secondary text lines beneath the total. Neutral palette with one primary accent for Calculate, a secondary outlined Clear button, a distinct positive tone for savings text and a red error tone for invalid fields, all system-font typography with a clear size hierarchy. Accessibility bar is high: aria-live='polite' results, aria-invalid/aria-describedby on errors, programmatic focus management (Price on clear, first invalid field on failure), visible focus rings, sufficient contrast, and a layout that reflows on small screens.

## Sub-tasks
- `SKILL_001` (frontend) Implement Savings Highlight and Threshold Hint
- `SKILL_002` (frontend) Implement Clear Button and Error Focus (after SKILL_001)
