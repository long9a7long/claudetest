---
feature_id: "F-005"
title: "[FE] Calculator UX Enhancements: Savings, Threshold Hint, Clear & Error Focus"
epic_key: "CQA-5"
origin: "prd"
kind: "stories"
---

# [FE] Calculator UX Enhancements: Savings, Threshold Hint, Clear & Error Focus: user stories

## Savings Highlight and Threshold Hint
Skill: `SKILL_001`

Show a 'You saved X.XX' line when a discount applies, or an 'Add X.XX more to get 10% off' hint when the subtotal is below 100.00, inside the aria-live results region, and cover both with jsdom tests including the 99.99 and 100.00 boundaries.

Acceptance criteria:
- After price 100 and quantity 1 is submitted, the results region contains 'You saved 10.00' and no threshold hint is present or visible
- After price 100.01 and quantity 1 is submitted, the savings line reads 'You saved 10.00' and no threshold hint is present or visible
- After price 99.99 and quantity 1 is submitted, the hint reads 'Add 0.01 more to get 10% off' and no 'You saved' text exists in the results region
- After price 19.99 and quantity 1 is submitted, the hint reads 'Add 80.01 more to get 10% off'
- After a successful calculation followed by an invalid submission, both the savings line and the hint are absent or hidden
- Both texts are set via textContent (no innerHTML for them in app.js) and both elements are descendants of the element with aria-live="polite"
- Opening the app, entering 50 and 2 and pressing Calculate shows 'You saved 10.00' on screen; entering 40 and 2 shows 'Add 20.00 more to get 10% off' on screen
- test/ux-enhancements.test.js covers the criteria above and passes under the existing npm test with zero failures

## Clear Button and Error Focus
Skill: `SKILL_002`

Add a secondary outlined Clear button that resets inputs, errors and results and focuses Price, and move focus to the first aria-invalid field after a failed calculation, with jsdom tests for both.

Acceptance criteria:
- The page contains a button with visible text 'Clear' and type="button" that does not submit the form
- After a successful calculation, clicking Clear leaves both inputs with value '' and the results region empty or hidden, with no savings line or threshold hint present
- After a failed calculation showing errors, clicking Clear removes all error text and removes aria-invalid from both inputs
- After clicking Clear, document.activeElement is the Price input
- Submitting with empty Price and valid Quantity makes document.activeElement the Price input; with valid Price and empty Quantity it is the Quantity input; with both invalid it is the Price input
- A successful calculation does not move focus away from the element that was focused at submit time
- The Clear button has a border set, a transparent background and a min width and height of 44px, distinct from the filled Calculate button
- The Clear and error-focus tests in test/ux-enhancements.test.js pass under the existing npm test with zero failures

Depends on: SKILL_001
