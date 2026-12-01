---
feature_id: "F-002"
title: "[BE] Express Static Server, Security Headers & Server Tests"
epic_key: "CQA-2"
origin: "prd"
kind: "stories"
---

# [BE] Express Static Server, Security Headers & Server Tests: user stories

## Static server with security headers
Skill: `SKILL_001`

Refactors server.js to export the Express app and a start function (port from process.env.PORT, default 4173), serves only the public/ directory with 404 for unknown paths, disables X-Powered-By, sets Content-Security-Policy: default-src 'self' on every response, and never sets cookies or exposes calculation/data APIs.

Acceptance criteria:
- require('./server.js') does not bind any port and does not keep the Node process alive after the script finishes
- The module exports the Express app and a start function; start(0) listens on an ephemeral port, returns an http.Server, and server.close() succeeds
- Running `PORT=5000 node server.js` accepts connections on port 5000, and running `node server.js` with PORT unset accepts connections on port 4173
- GET / returns status 200 with a Content-Type header containing text/html
- GET /nonexistent, GET /server.js, GET /package.json and GET /api/calculate each return 404, and GET /../package.json does not return the contents of package.json
- Responses to GET /, GET /styles.css and GET /nonexistent have header content-security-policy exactly equal to "default-src 'self'"
- Responses to GET / and GET /nonexistent have no x-powered-by header and no set-cookie header
- public/index.html contains no inline <script> bodies, inline style attributes or <style> blocks
- server.js contains no app.post/app.put/express.json()/session/cookie middleware and requires only express, path and node built-ins; package.json dependencies contains only express
- test/smoke.test.js still passes after the refactor

## Server tests with node:test
Skill: `SKILL_002`

Writes test/server.test.js using node --test to verify port handling, startup time within 3 seconds, static serving, 404, security headers, absence of cookies and the dependency policy.

Acceptance criteria:
- `node --test test/server.test.js` exits 0 on the completed server and runs at least 8 test cases
- A test asserts a spawned `node server.js` with PORT=5000 accepts a connection on port 5000, and another asserts the default port resolves to 4173 when PORT is unset
- A test asserts GET / returns 200 with a content-type containing text/html, and GET /nonexistent returns 404
- A test asserts the content-security-policy header equals "default-src 'self'", x-powered-by is absent, and set-cookie is absent
- A test asserts package.json dependencies keys equal ['express'] and no UI library names appear in dependencies or devDependencies
- A test measures the time from spawning `node server.js` to the first 200 response from GET / and asserts it is ≤ 3000 ms
- Temporarily removing the CSP middleware from server.js causes `node --test test/server.test.js` to exit non-zero
- The test process exits on its own without hanging (no open handles after after() hooks)

Depends on: SKILL_001
