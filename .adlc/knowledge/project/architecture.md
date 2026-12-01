---
kind: "project-architecture"
project: "TestClaudeQA"
---

# TestClaudeQA: architecture

## Tech stack
- backend: Node.js with Express, serving static files from a minimal server.js (express is the only runtime dependency)
- frontend: Vanilla HTML5 and CSS3 app shell, no frameworks
- other: npm for package management and start script (node server.js), Git-ready repo skeleton with .gitignore and placeholder file layout
- backend: Node.js with Express (server.js exporting { app, start }, port from process.env.PORT defaulting to 4173, serving only public/)
- other: node:test runner (node --test), node:assert/strict, node:http and built-in fetch for tests
- backend: Node.js (UMD module exports via module.exports for Node-side use and tests)
- frontend: Vanilla browser JavaScript via UMD module attached to window.Calc (public/calc.js), no framework or dependencies
- other: node:test, node:assert, Regular expressions for strict parsing
- frontend: Static HTML5, CSS and vanilla JavaScript (DOM API) in public/index.html, public/styles.css and public/app.js, consuming the calc.js module
- other: jsdom for DOM-based UI tests, node:test as the test runner (test/ui.test.js)
- frontend: Vanilla JavaScript with direct DOM manipulation (public/index.html, app.js, styles.css), no framework
- other: calc.js savings/remaining helper functions, node:test test runner, jsdom for DOM testing
- frontend: Static semantic HTML (public/index.html) styled with hand-written mobile-first plain CSS (public/styles.css); no frameworks, CDNs, @import or external fonts
- other: Lighthouse CLI for accessibility/performance verification, WCAG 2.1 AA contrast calculation, README for recording Lighthouse and keyboard walkthrough results
- frontend: Vanilla JavaScript DOM rendering in public/app.js using the existing calc.js formatter, with plain CSS in public/styles.css
- other: node:test as the test runner, jsdom for DOM tests, CSS custom properties with a prefers-color-scheme media query for dark mode, WCAG contrast calculation via CSS token parsing in node:test
- backend: Node.js with Express, in-memory quote store and workflow modules (quotes/store.js, quotes/workflow.js) reusing public/calc.js, tested with node:test
- frontend: Vanilla JS DOM scripts extending the existing single-page calculator UI, fetching /api/quotes, tested with jsdom
- other: node:test for unit and HTTP integration tests, jsdom for UI tests, Header-based auth (X-User, X-Role) with no login, Integer-cent money handling with lazy 7-day expiry and append-only in-memory audit log
- backend: Node.js with Express router mounted at /api/carts, in-memory cart store module consuming calc.js, tested with supertest and node:test
- frontend: Vanilla JavaScript DOM scripting with fetch in the existing public/index.html page, tested with jsdom and node:test
- other: node:test, supertest, jsdom, calc.js (existing totals module)

## Design direction
- Single centered card container on a neutral page background, using a CSS custom-property token system (color, spacing scale, radius, shadow, font stack) defined in styles.css as the global baseline. Typography uses a system font stack with a clear h1 heading hierarchy and comfortable line height; palette is restrained with one accent color and high text contrast. Mobile-first responsive layout with a viewport meta tag, fluid card width with max-width, semantic main landmark, lang='en', and WCAG AA contrast and visible focus states.
- Single centered card layout on the existing app shell, with a vertical form stack, consistent spacing between label, input and error text, and a results panel beneath the Calculate button. Neutral palette with a clear accent for the primary button and a distinct red error color for invalid fields and messages, using system sans-serif typography with readable label and helper sizes. Accessibility is the bar: visible labels, aria-invalid and aria-describedby linking inputs to their error containers, visible focus states, sufficient color contrast, and a layout that works on mobile and desktop widths.
- Compact single-column form layout with consistent vertical spacing; results region shows a savings line and a threshold hint as secondary text lines beneath the total. Neutral palette with one primary accent for Calculate, a secondary outlined Clear button, a distinct positive tone for savings text and a red error tone for invalid fields, all system-font typography with a clear size hierarchy. Accessibility bar is high: aria-live='polite' results, aria-invalid/aria-describedby on errors, programmatic focus management (Price on clear, first invalid field on failure), visible focus rings, sufficient contrast, and a layout that reflows on small screens.
- Mobile-first single-column layout with CSS custom property design tokens from the PRD for color, spacing and type scale, a flat (no shadow) card container, and a system font stack with no web fonts. Form controls, a results list and Calculate/Clear buttons share consistent token-driven styling with no horizontal scroll at any viewport width. Accessibility bar is WCAG 2.1 AA contrast, visible focus rings, full keyboard operability and prefers-reduced-motion support.
- Token-driven theming: all colors are CSS custom properties on :root, with a @media (prefers-color-scheme: dark) block overriding them, so there is no JS toggle and no stored preference. The dark palette uses muted dark surfaces with light text, keeping the existing layout, spacing and typography unchanged. Accessibility bar is WCAG AA contrast (4.5:1 for text) enforced by automated tests, and money amounts use thousands separators for readability.
- Extend the existing calculator page with a quotes section using a simple single-column stacked layout, consistent spacing, and a compact list of quote rows with clearly grouped money amounts. Keep the existing typography and color palette, using restrained status accents (e.g. distinct Expired, Approved, Rejected labels that never rely on color alone) and standard button, select and inline form components. Meet a keyboard-accessible, semantic-HTML bar: labelled form controls, semantic lists for quotes and audit entries, visible focus states, text-based transitions, and a layout that reflows on narrow screens.
- Add a 'Saved carts' section below the existing calculator, reusing the page's current styles.css and the quotes screen's user/role picker, with a single-column stacked layout and consistent spacing between the picker, filter, create form, list and detail panel. Use the existing typography and color palette, with clear visual states for status (active/archived), disabled action buttons for ownership and status gating, and distinct error messages. Use semantic HTML with labeled form controls, an editable lines table with accessible add/remove buttons, keyboard-operable actions and a layout that reflows on narrow screens.

## Parts of the system
- [SETUP] Project Setup & Foundation: A greenfield Node.js and Express app serving a static vanilla HTML/CSS/JS front end. The foundation provides the repo skeleton, a minimal static server, and a tokenized app shell for later features.
- [BE] Express Static Server, Security Headers & Server Tests: A Node.js Express server refactored to export its app and a start function, serving only the public/ directory with security headers and 404 handling. A dependency-free node:test suite verifies port handling, startup time, static serving, headers, and cookie absence.
- [FE] Cart Calculation & Validation Engine (calc.js): A pure, dependency-free UMD module (public/calc.js) shared by browser and Node. It provides frozen business constants, strict parsing and validation messages, integer-cent cart calculation with a half-up 10% discount, 2-decimal formatting, and node:test unit tests.
- [FE] Calculator Form, Validation Errors & Results Display: A client-side calculator page where a novalidate form submits Price and Quantity to calc.js, which returns results or per-field validation messages. The UI renders them accessibly, clears stale results on invalid input, and is verified with jsdom tests.
- [FE] Calculator UX Enhancements: Savings, Threshold Hint, Clear & Error Focus: A client-side vanilla JS calculator page that computes totals and discounts via calc.js helpers. It adds a savings/threshold hint in an aria-live region, plus a Clear button and error focus management, tested with node:test and jsdom.
- [FE] Visual Design, Responsiveness & Accessibility/Performance Compliance: A static, framework-free cart calculator front end where hand-written CSS and semantic HTML deliver the PRD visual design and responsive layout. Accessibility fixes and Lighthouse and keyboard verification are then recorded in the README.
- [FE] Optional Enhancements: Thousands Formatting & Dark Mode: A small static frontend where public/app.js renders calculator results using the calc.js formatter with thousands grouping, and public/styles.css adds an automatic dark theme via CSS custom properties. Both are verified with node:test, using jsdom for DOM tests and a WCAG contrast check.
- Quote approval workflow: An Express/Node app with no database gains an in-memory quote approval workflow: a store with server-computed cent totals, a state machine with audit log, a header-role JSON API, and a vanilla JS quotes UI with actions and audit detail.
- Saved Carts: A plain Node/Express app gains an in-memory Saved Carts store with owner-only mutations, history and manager summary, exposed via a JSON API at /api/carts and a vanilla JS section on the existing page.
