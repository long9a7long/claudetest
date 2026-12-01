---
feature_id: "F-004"
title: "[FE] Calculator Form, Validation Errors & Results Display"
epic_key: "CQA-4"
origin: "prd"
kind: "stories"
---

# [FE] Calculator Form, Validation Errors & Results Display: user stories

## Calculator form, submit handler and results display
Skill: `SKILL_001`

Adds the accessible Price/Quantity form, Calculate button, per-field error containers and results panel skeleton to the app shell, and wires the submit event in app.js to read inputs, call calc.js and render Subtotal, Discount, Total and the discount note using textContent.

Acceptance criteria:
- public/index.html contains a <form> with input#price (type="text", inputmode="decimal") and input#quantity (type="text", inputmode="numeric")
- Each input has a visible <label> whose for attribute equals the input's id
- The form contains a button of type submit with the text 'Calculate'
- The results region has aria-live="polite" and is hidden in the initial HTML (hidden attribute or equivalent)
- The results region contains a <dl> with Subtotal, Discount and Total entries and a discount note element
- Each input has an associated empty error element with a unique id placed after the field
- Inputs and the Calculate button have a computed min-height of at least 44px and styles.css uses the existing design tokens and spacing scale for the form
- index.html contains no inline <script> and no external URLs
- Submitting the form calls event.preventDefault so no page navigation or reload occurs
- With price '50' and quantity '2', the results show Subtotal 100.00, Discount 10.00, Total 90.00 and the note '10% discount applied'
- With price '10' and quantity '5', the results show Subtotal 50.00, Discount 0.00, Total 50.00 and the note 'No discount applied'
- Pressing Enter in either field triggers the same calculation as clicking Calculate
- app.js contains no innerHTML, outerHTML or insertAdjacentHTML usage and writes values only with textContent
- app.js does not contain its own parsing or discount arithmetic and calls the calc.js API
- In the running app, opening / shows the form with Price and Quantity fields and a Calculate button and no results panel; entering 50 and 2 and pressing Calculate reveals the results panel showing 100.00, 10.00 and 90.00 without reloading the page

## Field errors, accessibility states and jsdom UI tests
Skill: `SKILL_002`

Renders the specific calc.js validation messages below each offending field with aria-invalid and aria-describedby, clears the results panel on invalid input and clears errors on success, and verifies the full UI behavior with jsdom tests against the real index.html, app.js and calc.js.

Acceptance criteria:
- Price '-5' with quantity '2' shows 'Price cannot be negative.' in the price error element and sets aria-invalid="true" on #price
- Price 'abc' and quantity 'x' show both field errors at the same time, each in its own error element
- An invalid input has aria-describedby referencing the id of its error element
- Error text includes a visible non-color prefix or icon character in addition to the message
- After a successful calculation, all error elements are empty and no input has aria-invalid="true"
- After a successful calculation followed by an invalid one, the results panel is hidden and its Subtotal/Discount/Total text is cleared; no total is displayed anywhere when either field is invalid
- In the running app, typing -5 in Price and 2 in Quantity then pressing Calculate shows the negative-price message under the Price field and no results panel
- test/ui.test.js exists and jsdom is listed only in devDependencies in package.json
- A jsdom test asserts initial state: results panel hidden and both error elements empty
- A jsdom test asserts 50 x 2 produces Subtotal 100.00, Discount 10.00, Total 90.00 and '10% discount applied', and 10 x 5 produces 50.00, 0.00, 50.00 and 'No discount applied'
- A jsdom test asserts price '-5' shows the negative-price message and aria-invalid="true" on #price, and price 'abc' with quantity 'x' shows two error messages simultaneously
- A jsdom test asserts a prior result is cleared after a subsequent invalid calculation
- A jsdom test asserts the dispatched submit event has defaultPrevented true (no reload)
- npm test runs test/ui.test.js and passes

Depends on: SKILL_001
