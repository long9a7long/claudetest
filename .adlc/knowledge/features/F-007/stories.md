---
feature_id: "F-007"
title: "[FE] Optional Enhancements: Thousands Formatting & Dark Mode"
epic_key: "CQA-7"
origin: "prd"
kind: "stories"
---

# [FE] Optional Enhancements: Thousands Formatting & Dark Mode: user stories

## Grouped result amounts in UI with DOM tests
Skill: `SKILL_001`

Renders Subtotal, Discount, Total, and the savings and threshold-hint amounts with thousands separators via the existing calc.js formatter's grouping option, leaves Price and Quantity input values untouched, and locks the behavior in with jsdom tests.

Acceptance criteria:
- Submitting price '1000000' and quantity '10000' renders Subtotal '10,000,000,000.00', Discount '1,000,000,000.00' and Total '9,000,000,000.00'
- Submitting price '1234.50' and quantity '1' renders Subtotal '1,234.50' and Total '1,234.50'
- Submitting price '19.99' and quantity '5' renders '99.95' with no separator, and exactly 100.00 renders Subtotal '100.00', Discount '10.00', Total '90.00'
- When a discount applies on a large subtotal, the 'You saved' line shows a grouped amount (e.g. '1,000.00'), and a small amount such as '10.00' has no separator
- The threshold hint for 99.99 reads 'Add 0.01 more to get 10% off' with no separator
- Price and Quantity input values are identical before and after Calculate (e.g. '1000000' stays '1000000'), and dispatching input events while typing '1234567' leaves the field value '1234567'
- After an invalid submission the results stay hidden, no amounts are shown, and field errors appear as before
- With 1000000 × 10000 calculated at 320px viewport width, the page has no horizontal scrollbar (document.scrollWidth <= window.innerWidth)
- The new test file passes under npm test and all existing tests still pass

## Dark mode palette with contrast test
Skill: `SKILL_002`

Adds an automatic prefers-color-scheme: dark palette by overriding the existing CSS custom properties, and verifies with an automated test that every dark text/background pair meets WCAG AA contrast.

Acceptance criteria:
- public/styles.css contains an @media (prefers-color-scheme: dark) block that redefines the color custom properties on :root, and declares color-scheme: light dark
- No component rule outside the :root and dark blocks uses a hard-coded hex/rgb color for text, background or border (all use var(--...))
- Emulating prefers-color-scheme: dark in the browser gives a dark page background and card with light body text, while the light scheme appearance is unchanged
- In dark mode the form, inputs, Calculate button, Clear button, error messages and results are all legible, with no light-on-light or dark-on-dark elements
- A test under test/ runs under npm test and fails if any dark text/background pair (body, muted, error, discount/savings, button label) has contrast below 4.5:1
- The same test asserts the focus ring and input border have at least 3:1 contrast against their adjacent background, and the focus ring is visible on inputs and buttons in dark mode
- public/ total page weight is at most 50 KB and styles.css contains no url() to external hosts
