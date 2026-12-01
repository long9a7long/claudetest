---
feature_id: "F-001"
title: "[SETUP] Project Setup & Foundation"
epic_key: "CQA-1"
origin: "prd"
kind: "design"
---

# [SETUP] Project Setup & Foundation: design

## System overview
A greenfield Node.js and Express app serving a static vanilla HTML/CSS/JS front end. The foundation provides the repo skeleton, a minimal static server, and a tokenized app shell for later features.

## Tech stack
- backend: Node.js with Express, serving static files from a minimal server.js (express is the only runtime dependency)
- frontend: Vanilla HTML5 and CSS3 app shell, no frameworks
- other: npm for package management and start script (node server.js), Git-ready repo skeleton with .gitignore and placeholder file layout

## Design direction
Single centered card container on a neutral page background, using a CSS custom-property token system (color, spacing scale, radius, shadow, font stack) defined in styles.css as the global baseline. Typography uses a system font stack with a clear h1 heading hierarchy and comfortable line height; palette is restrained with one accent color and high text contrast. Mobile-first responsive layout with a viewport meta tag, fluid card width with max-width, semantic main landmark, lang='en', and WCAG AA contrast and visible focus states.

## Sub-tasks
- `SKILL_001` (config) Implement Initialize repo and minimal Express static server
- `SKILL_002` (integration) Implement App shell HTML and CSS baseline (after SKILL_001)
