---
feature_id: "F-002"
title: "[BE] Express Static Server, Security Headers & Server Tests"
epic_key: "CQA-2"
origin: "prd"
kind: "design"
---

# [BE] Express Static Server, Security Headers & Server Tests: design

## System overview
A Node.js Express server refactored to export its app and a start function, serving only the public/ directory with security headers and 404 handling. A dependency-free node:test suite verifies port handling, startup time, static serving, headers, and cookie absence.

## Tech stack
- backend: Node.js with Express (server.js exporting { app, start }, port from process.env.PORT defaulting to 4173, serving only public/)
- other: node:test runner (node --test), node:assert/strict, node:http and built-in fetch for tests

## Sub-tasks
- `SKILL_001` (config) Implement Static server with security headers
- `SKILL_002` (backend) Implement Server tests with node:test (after SKILL_001)
