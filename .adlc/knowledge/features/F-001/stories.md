---
feature_id: "F-001"
title: "[SETUP] Project Setup & Foundation"
epic_key: "CQA-1"
origin: "prd"
kind: "stories"
---

# [SETUP] Project Setup & Foundation: user stories

## Initialize repo and minimal Express static server
Skill: `SKILL_001`

Create the greenfield repo skeleton (package.json with express as the only runtime dependency, start script, .gitignore, placeholder file layout) and a minimal server.js that serves public/ on process.env.PORT (default 4173) and can be started by tests on an ephemeral port.

Acceptance criteria:
- package.json lists `express` as the only key under dependencies and no other runtime dependency
- `npm install` succeeds from a clean checkout and creates package-lock.json
- package.json scripts.start equals `node server.js`
- Files server.js, public/index.html, public/styles.css, public/app.js, public/calc.js exist and the test/ directory exists
- `.gitignore` contains the entries node_modules and .env
- `npm start` starts the server and logs the listening port; with no PORT set it listens on 4173, and `PORT=5050 npm start` makes it respond on http://localhost:5050/
- `GET /` returns HTTP 200 and `GET /styles.css` returns HTTP 200 with a CSS content type
- `require('./server.js')` does not bind a port on import and exposes the app so a test can listen on port 0

## App shell HTML and CSS baseline
Skill: `SKILL_002`

Build the real index.html app shell (card container, h1, semantic main) and the global styles.css baseline with design tokens.

Acceptance criteria:
- index.html contains `<html lang="en">`, a `<meta name="viewport">` tag, a `<main>` element and exactly one `<h1>` with non-empty text
- index.html contains the card container element (e.g. `#card`) inside `<main>` and references styles.css, calc.js and app.js via link/script tags
- Opening http://localhost:4173 shows the h1 and a centered card near the top of the page, not a default or framework starter page
- styles.css defines `:root` custom properties for the color palette and spacing scale and sets html font-size to 16px with a system font stack
- The card has max-width 420px and body/page padding is 16px at mobile width and 32px at desktop width (via media query)
- At 320px viewport width the page has no horizontal scroll

Depends on: SKILL_001
