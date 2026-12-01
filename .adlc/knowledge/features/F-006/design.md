---
feature_id: "F-006"
title: "[FE] Visual Design, Responsiveness & Accessibility/Performance Compliance"
epic_key: "CQA-6"
origin: "prd"
kind: "design"
---

# [FE] Visual Design, Responsiveness & Accessibility/Performance Compliance: design

## System overview
A static, framework-free cart calculator front end where hand-written CSS and semantic HTML deliver the PRD visual design and responsive layout. Accessibility fixes and Lighthouse and keyboard verification are then recorded in the README.

## Tech stack
- frontend: Static semantic HTML (public/index.html) styled with hand-written mobile-first plain CSS (public/styles.css); no frameworks, CDNs, @import or external fonts
- other: Lighthouse CLI for accessibility/performance verification, WCAG 2.1 AA contrast calculation, README for recording Lighthouse and keyboard walkthrough results

## Design direction
Mobile-first single-column layout with CSS custom property design tokens from the PRD for color, spacing and type scale, a flat (no shadow) card container, and a system font stack with no web fonts. Form controls, a results list and Calculate/Clear buttons share consistent token-driven styling with no horizontal scroll at any viewport width. Accessibility bar is WCAG 2.1 AA contrast, visible focus rings, full keyboard operability and prefers-reduced-motion support.

## Sub-tasks
- `SKILL_001` (database) Implement Visual Design, Form Controls and Responsive Layout
- `SKILL_002` (frontend) Implement Accessibility, Focus States and Lighthouse Verification (after SKILL_001)
