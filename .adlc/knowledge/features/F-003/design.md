---
feature_id: "F-003"
title: "[FE] Cart Calculation & Validation Engine (calc.js)"
epic_key: "CQA-3"
origin: "prd"
kind: "design"
---

# [FE] Cart Calculation & Validation Engine (calc.js): design

## System overview
A pure, dependency-free UMD module (public/calc.js) shared by browser and Node. It provides frozen business constants, strict parsing and validation messages, integer-cent cart calculation with a half-up 10% discount, 2-decimal formatting, and node:test unit tests.

## Tech stack
- backend: Node.js (UMD module exports via module.exports for Node-side use and tests)
- frontend: Vanilla browser JavaScript via UMD module attached to window.Calc (public/calc.js), no framework or dependencies
- other: node:test, node:assert, Regular expressions for strict parsing

## Sub-tasks
- `SKILL_001` (backend) Implement Calc module: constants, strict parsing and validation messages
- `SKILL_002` (database) Implement Integer-cents calculation, 2-decimal formatting and unit tests (after SKILL_001)
