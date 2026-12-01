---
kind: "project-overview"
project: "TestClaudeQA"
---

# TestClaudeQA

## 1. Executive Summary

TestClaudeQA is a single-page web app where a shopper enters a unit price and a quantity, presses **Calculate**, and immediately sees their cart total. When the subtotal (price × quantity) is **100 or more**, a 10% discount is applied automatically. Below 100, no discount applies. Invalid input (empty, non-numeric, negative) produces a clear, specific error message instead of a result.

Shoppers often can't tell quickly whether they've crossed a discount threshold, and doing the math by hand is error-prone. This tool makes the threshold rule visible and the arithmetic reliable, with no sign-up or setup. It is also a small, tightly specified reference build: the logic is simple and fully testable, so it can be implemented and verified end to end by an AI coding agent.

Expected impact: users get a correct total in under 5 seconds from page load, and 100% of defined calculation and validation rules are covered by automated tests run with `npm test`.

## 2. Problem Statement

**Problem:** Shoppers who see "10% off orders of 100 or more" can't easily tell what they will pay. Manual math is slow, rounding mistakes are common, and the exact threshold behavior (is exactly 100 eligible?) is often unclear.

**Who is affected:** General-public shoppers on desktop and mobile browsers who want a quick, single-item total.

**Current pain points:**
- Mental or phone-calculator math for price × quantity, then a separate discount calculation.
- Uncertainty about whether the discount applies at exactly 100.
- Generic calculators give no feedback on bad input (e.g., negative numbers) and don't show the discount breakdown.
- Floating-point errors (e.g., `19.99 * 5`) can produce wrong cent values or wrong threshold decisions if implemented naively.

## 3. Goals & Success Metrics

| # | Goal (SMART) | KPI / Target | Measurement Method |
|---|---|---|---|
| G1 | Correct totals for all valid inputs by launch | 100% of calculation test cases pass, including boundary cases (99.99, 100.00, 100.01) | `npm test` in CI/local; zero failures |
| G2 | Invalid input always produces a clear message and never a result | 100% of invalid-input test cases show an error and no total | Automated unit tests plus DOM-level tests |
| G3 | Fast, instant-feeling interaction | Click-to-result render ≤ 100 ms; first contentful paint ≤ 1.5 s on a throttled "Fast 3G" profile | Lighthouse and manual DevTools performance check |
| G4 | Usable on desktop and mobile | No horizontal scroll at 320 px–1920 px widths; all touch targets ≥ 44×44 px | Manual check at 320, 375, 768 and 1280 px; automated viewport check if available |
| G5 | Accessible | Lighthouse Accessibility score ≥ 95; WCAG 2.1 AA contrast; fully keyboard operable | Lighthouse run; manual keyboard-only walkthrough |
| G6 | Simple to run | App starts with `npm start` on `PORT` (default 4173) in ≤ 3 s | Scripted start and `GET /` returns 200 |

## 4. User Personas

| Name | Role | Needs | Pain Points |
|---|---|---|---|
| Maya, 29 | Casual online shopper (mobile) | Quickly check whether adding one more item crosses the discount threshold | Fiddly phone calculator; unsure if exactly 100 qualifies |
| Daniel, 45 | Bulk buyer for a small household or club (desktop) | Confirm the total for a large quantity at one unit price | Rounding errors; no visibility into the savings amount |
| Priya, 62 | Occasional, less tech-confident shopper | A large, obvious form with plain-language errors | Small controls, cryptic validation, fear of "doing it wrong" |

## 5. Feature Requirements

### P0 - Must Have (launch blockers)

- **Price & Quantity Form**: A form with two labeled text inputs (Price, Quantity) and a **Calculate** button.
  - Acceptance Criteria:
    - Each input has a visible `<label>` associated via `for`/`id`.
    - Pressing the **Calculate** button or pressing Enter in either field triggers calculation without page reload.
    - Price uses `inputmode="decimal"`, Quantity uses `inputmode="numeric"`. Both are `type="text"` so non-numeric input can be detected and explained rather than silently blanked by the browser.

- **Subtotal Calculation**: subtotal = price × quantity.
  - Acceptance Criteria:
    - Calculation is done in integer cents to avoid floating-point error (e.g., price `19.99` × quantity `5` = `99.95` exactly).
    - Subtotal is displayed with exactly 2 decimals.

- **Automatic 10% Discount**: Apply 10% off when subtotal ≥ 100.00.
  - Acceptance Criteria:
    - Subtotal `100.00` → discount `10.00`, total `90.00` (threshold is inclusive).
    - Subtotal `99.99` → discount `0.00`, total `99.99`.
    - Subtotal `100.01` → discount `10.00`, total `90.01` (discount rounded to the nearest cent, half up).
    - The discount is evaluated on the subtotal before discount, never on the discounted total.

- **Result Display**: Show Subtotal, Discount (with a "10% discount applied" or "No discount" note), and Total.
  - Acceptance Criteria:
    - All three lines are shown after every successful calculation.
    - When no discount applies, the discount line reads `0.00` with the text "No discount applied".
    - Results are rendered in an element with `aria-live="polite"`.
    - Results are not shown on first load, and are cleared when a later calculation fails validation.

- **Input Validation & Error Messages**: Reject invalid input with a specific message next to the offending field.
  - Acceptance Criteria:
    - Empty field → "Enter a price." / "Enter a quantity."
    - Non-numeric (e.g., `abc`, `1e3`, `12,5`) → "Price must be a number." / "Quantity must be a whole number."
    - Negative value → "Price cannot be negative." / "Quantity cannot be negative."
    - Quantity with a decimal part (e.g., `2.5`) → "Quantity must be a whole number."
    - Price with more than 2 decimal places → "Price can have at most 2 decimal places."
    - Values above the limits (price > 1,000,000; quantity > 10,000) → "Price is too large." / "Quantity is too large."
    - When any field is invalid, no total is shown, the invalid input gets `aria-invalid="true"`, and the error is linked via `aria-describedby`.
    - Both fields are validated in one pass, so both errors can show at once.
    - Leading/trailing whitespace is trimmed before validation.

- **Server & Scripts**: Express server that serves the static page.
  - Acceptance Criteria:
    - `npm start` launches the server on `process.env.PORT`, defaulting to `4173`.
    - `GET /` returns the HTML page with status 200.
    - `npm test` runs the automated tests and exits non-zero on failure.
    - The calculation logic lives in a pure, dependency-free module usable in both the browser and Node tests.

### P1 - Should Have

- **Savings Highlight**: Show how much the user saved when a discount applies.
  - Acceptance Criteria: When discounted, a line such as "You saved 10.00" appears. It is absent when no discount applies.

- **Threshold Hint**: Help users see how close they are to the discount.
  - Acceptance Criteria: When the subtotal is below 100, show "Add 0.01 more to get 10% off" (the remaining amount to reach 100.00, 2 decimals).

- **Reset Control**: A secondary **Clear** button.
  - Acceptance Criteria: Clears both inputs, errors and results, and returns focus to the Price input.

- **Focus Management on Error**: Move focus to the first invalid field after a failed calculation.
  - Acceptance Criteria: After a failed submit, `document.activeElement` is the first field with `aria-invalid="true"`.

### P2 - Nice to Have

- **Thousands Formatting**: Display amounts with thousands separators (e.g., `1,234.50`) in results only.
  - Acceptance Criteria: Inputs are never reformatted while typing. Result amounts are grouped.
- **Dark Mode**: Respect `prefers-color-scheme: dark`.
  - Acceptance Criteria: Palette switches automatically and contrast stays ≥ 4.5:1 for text.
- **Persist Last Inputs**: Not part of v1 (no saved carts). Revisit only if requested.

## 6. Technical Constraints

**Stack & runtime**
- Frontend: plain HTML, CSS and vanilla JavaScript. No third-party UI libraries or CSS frameworks.
- Backend: Node.js with Express, used only to serve static files. All calculation runs client-side.
- Scripts: `npm start` (reads `PORT`, default `4173`) and `npm test` (Node's built-in test runner, `node --test`, is preferred to avoid extra dependencies).
- Suggested layout: `server.js`, `public/index.html`, `public/styles.css`, `public/app.js`, `public/calc.js` (pure logic, UMD-style export), `test/calc.test.js`, `test/server.test.js`.
- Only runtime dependency allowed: `express`.

**Business rules (single source of truth in `calc.js`)**
- Money is handled as integer cents. Price strings are parsed with a strict regex (`^\d+(\.\d{1,2})?$` after trim).
- `discountCents = round_half_up(subtotalCents × 0.10)` when `subtotalCents ≥ 10000`, otherwise `0`.
- `totalCents = subtotalCents − discountCents`.
- Assumptions (flagged for confirmation): zero is a valid price and quantity (total `0.00`); the discount rate and threshold are constants in one place; no currency symbol is shown (currencies are out of scope).

**Performance**
- Result renders ≤ 100 ms after click. Total page weight ≤ 50 KB uncompressed, with no external network requests (no CDN fonts or scripts).

**Security**
- Never use `innerHTML` with user input (use `textContent`).
- Express serves only the `public/` directory. Disable `X-Powered-By`, and set a Content-Security-Policy of `default-src 'self'`.
- No cookies, accounts, analytics or data storage.

**Design / UX direction**
- **Layout**: Single column, one centered card, max-width 420 px, vertically near the top (not full-screen centered, so the mobile keyboard doesn't hide it). Page padding 16 px on mobile and 32 px on desktop. Low density: one task per screen.
- **Spacing scale**: 4-px base (4/8/16/24/32). 16 px between fields, 24 px between form and results.
- **Typography**: System font stack (`system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`). Base size 16 px (never smaller, which also prevents iOS input zoom). Page title 24 px/600. Labels 14–16 px/500. The Total is the largest element at 32 px/700, with tabular numerals (`font-variant-numeric: tabular-nums`).
- **Color**: Light, neutral. Page background `#F6F7F9`, card `#FFFFFF`, text `#1A1A1A`, muted text `#5B6470`, primary action `#1F5EFF` with white text, error `#B42318`, discount/success `#067647`. All text/background pairs ≥ 4.5:1. Error and discount states must never rely on color alone (use text and an icon or prefix).
- **Components**: Flat card with a 1-px `#E3E6EB` border and a soft shadow (`0 1px 3px rgba(0,0,0,.08)`). Rounded corners: 12 px on the card, 8 px on inputs and buttons. Inputs are 48 px tall with a 1-px border, labels above the input (never placeholder-only), and the error text below the field in the error color. The primary button is full-width on mobile and 48 px tall. The secondary (Clear) button is outlined. The results panel is a definition-style list (label left, amount right-aligned), with the Total row separated by a divider.
- **Interaction states**: Visible 2-px focus ring (`#1F5EFF`, 2-px offset) on all interactive elements, a hover darkening of the primary button, and a red border on invalid inputs.
- **Responsiveness**: Mobile-first. Works from 320 px to 1920 px with no horizontal scroll. Content stays in the 420-px card on larger screens. Touch targets ≥ 44×44 px. Includes `<meta name="viewport" content="width=device-width, initial-scale=1">`.
- **Accessibility bar**: WCAG 2.1 AA. Semantic HTML (`<main>`, `<h1>`, `<form>`, `<label>`). Fully keyboard operable with a logical tab order. Errors use `role="alert"` or are linked via `aria-describedby`. Results sit in an `aria-live="polite"` region. Respect `prefers-reduced-motion` (no essential animation). Page `lang="en"`.
- **Copy tone**: Short, plain-language, no jargon, and errors say how to fix the problem.

## 7. Acceptance Criteria

**Calculation (unit tests on `calc.js`)**

| Price | Qty | Subtotal | Discount | Total |
|---|---|---|---|---|
| 10 | 5 | 50.00 | 0.00 | 50.00 |
| 19.99 | 5 | 99.95 | 0.00 | 99.95 |
| 33.33 | 3 | 99.99 | 0.00 | 99.99 |
| 50 | 2 | 100.00 | 10.00 | 90.00 |
| 33.34 | 3 | 100.02 | 10.00 | 90.02 |
| 100 | 1 | 100.00 | 10.00 | 90.00 |
| 0.01 | 10000 | 100.00 | 10.00 | 90.00 |
| 0 | 5 | 0.00 | 0.00 | 0.00 |
| 25 | 0 | 0.00 | 0.00 | 0.00 |

**Validation (unit tests)**
- Rejected with the specified message: `""`, `"   "`, `"abc"`, `"1e3"`, `"12,5"`, `"-1"`, `"-0.01"`, `"1.234"` (price), `"2.5"` (quantity), `"Infinity"`, `"NaN"`, `"1000000.01"` (price), `"10001"` (quantity).
- Accepted: `"0"`, `"10"`, `"10.5"`, `"10.50"`, `" 12 "`, `"1000000"`, `"10000"` (quantity).

**UI behavior (DOM or end-to-end tests)**
1. On first load, the form is visible and no result or error is displayed.
2. Entering price `50`, quantity `2` and pressing Calculate shows Subtotal `100.00`, Discount `10.00` with "10% discount applied", Total `90.00`.
3. Entering price `10`, quantity `5` shows Subtotal `50.00`, Discount `0.00` with "No discount applied", Total `50.00`.
4. Entering price `-5`, quantity `2` shows "Price cannot be negative." beside Price, shows no total, and sets `aria-invalid="true"` on Price.
5. Entering price `abc`, quantity `x` shows both errors simultaneously.
6. After a valid result, changing an input to an invalid value and pressing Calculate removes the previous result.
7. Pressing Enter inside either input triggers the same behavior as clicking Calculate, with no page reload.
8. The page makes no network requests other than loading its own static assets.

**Server and tooling**
9. `npm start` with no `PORT` set listens on 4173. With `PORT=5000` it listens on 5000.
10. `GET /` returns 200 with `text/html`. `GET /nonexistent` returns 404.
11. `npm test` exits 0 when all tests pass and non-zero when any fail.
12. `package.json` lists no UI libraries. `express` is the only runtime dependency.

**Non-functional**
13. Lighthouse Accessibility ≥ 95, Performance ≥ 90.
14. Layout verified at 320, 375, 768 and 1280 px widths with no horizontal scroll.
15. All interactive elements are reachable and operable by keyboard alone, with a visible focus indicator.

## 8. Out of Scope

- User accounts, authentication or profiles
- Payments, checkout or order submission
- Saving, loading or sharing carts, and any persistence of inputs
- Multiple items or line items per cart
- Taxes, shipping or fees
- Currencies, currency symbols or localization and number-format locales
- Configurable discount rates or thresholds in the UI
- Coupon codes or stacked discounts
- Backend calculation APIs or databases
- Analytics, tracking or third-party scripts
- Third-party UI libraries or CSS frameworks

Each feature's requirements are in `.adlc/knowledge/features/<feature id>/spec.md`.
