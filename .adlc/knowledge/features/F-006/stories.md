---
feature_id: "F-006"
title: "[FE] Visual Design, Responsiveness & Accessibility/Performance Compliance"
epic_key: "CQA-6"
origin: "prd"
kind: "stories"
---

# [FE] Visual Design, Responsiveness & Accessibility/Performance Compliance: user stories

## Visual Design, Form Controls and Responsive Layout
Skill: `SKILL_001`

Applies the PRD design tokens, flat card, typography, results list, form controls and Calculate/Clear buttons in a mobile-first layout that has no horizontal scroll from 320px to 1920px.

Acceptance criteria:
- public/styles.css sets body background #F6F7F9 and text color #1A1A1A, and contains no @import, url(http...) or external font references
- The card rule has border 1px solid #E3E6EB, border-radius 12px, a box-shadow and max-width 420px; at 1280px the card is no wider than 420px and its top edge is within 120px of the viewport top
- The h1 computed style is font-size 24px and font-weight 600; the Total element has font-size 32px, font-weight 700 and font-variant-numeric: tabular-nums
- The discount amount uses color #067647 and its row also contains the text 'discount applied' or 'No discount applied'
- After a successful calculation, the results list shows labels on the left, amounts right-aligned and a divider line above Total
- Computed height of the Price input, Quantity input, Calculate button and Clear button is at least 48px; inputs have border-radius 8px and computed font-size of at least 16px; each label renders above its input
- The Calculate button has background-color #1F5EFF, white text and fills the full card content width; its :hover rule defines a darker background; the Clear button has a transparent background and a visible 1px border
- An input with aria-invalid='true' renders a #B42318 border and its error text element has color #B42318; submitting empty fields in the running app shows red-bordered inputs with red error text directly below each field
- index.html contains <meta name="viewport" content="width=device-width, initial-scale=1"> and styles.css uses min-width media queries rather than max-width queries for layout
- At viewport widths 320, 375, 768, 1280 and 1920px, document.documentElement.scrollWidth is not greater than window.innerWidth
- At 320px, the card has at least 8px of margin on each side, the Total amount '1,000,000.00' does not overflow the card, and every input and button has a bounding box of at least 44x44px

## Accessibility, Focus States and Lighthouse Verification
Skill: `SKILL_002`

Ensures semantic HTML, visible focus rings, reduced-motion support, WCAG 2.1 AA contrast and keyboard operability, and records Lighthouse and keyboard walkthrough results.

Acceptance criteria:
- index.html has <html lang="en">, a non-empty <title>, exactly one <main>, exactly one <h1> and a <form> element; each input has a <label> whose for attribute matches the input id
- No element has a tabindex greater than 0, and the keyboard tab order in the running app is Price, Quantity, Calculate, Clear with no keyboard trap
- styles.css has a :focus-visible rule giving inputs and buttons outline: 2px solid #1F5EFF and outline-offset: 2px, and no rule sets outline: none or outline: 0 on an interactive element without a replacement indicator
- A @media (prefers-reduced-motion: reduce) block sets transition and animation to none or a near-zero duration
- The computed contrast ratio is at least 4.5:1 for #1A1A1A on #F6F7F9, #5B6470 on white and on #F6F7F9, #B42318 on white, #067647 on white, and white on #1F5EFF
- Pressing Enter in the Price or Quantity field triggers the calculation, and every control can be operated by keyboard alone
- Lighthouse on / reports an Accessibility score of at least 95 with no failing color-contrast, label, lang or landmark audits, and FCP of at most 1.5 s on the Fast 3G profile
- README.md has a Verification section listing the Lighthouse Accessibility score, the FCP value and a pass result for each keyboard walkthrough step: Tab order, Enter-to-calculate, error focus on the first invalid field, and Clear returning focus to Price
- package.json runtime dependencies still contain only express, and `npm test` passes

Depends on: SKILL_001
