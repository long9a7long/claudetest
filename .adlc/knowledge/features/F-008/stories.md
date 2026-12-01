---
feature_id: "F-008"
title: "Quote approval workflow"
epic_key: "CQA-38"
origin: "request"
kind: "stories"
---

# Quote approval workflow: user stories

## Quote store and totals
Skill: `SKILL_001`

Provides an in-memory quote store module that creates, reads and edits draft quotes with server-computed integer-cent totals, sequential ids and the open-quote limit.

Acceptance criteria:
- Creating a quote with price '120.00' and quantity '1' stores subtotal 12000, discount 1200, total 10800 in integer cents
- A total field supplied by the caller is ignored and the stored total is computed by the server
- The first three created quotes get ids Q-0001, Q-0002, Q-0003 and an id is never reused after a quote is withdrawn
- Invalid price or quantity produces an error with status 422 whose message equals the first calc.js validation message
- Creating a 21st quote while the owner has 20 draft/submitted quotes fails with status 409 and message 'Open quote limit reached (20).'; approved, rejected or withdrawn quotes do not count
- Editing a quote whose status is not draft fails with 409 'Quote is locked.' and editing someone else's draft fails with 403
- A new quote has status 'draft'
- The store module uses calc.js exports and does not contain its own 10% / 10000-cent discount constants

## Lifecycle, approval and audit
Skill: `SKILL_002`

Implements quote state transitions, auto-approval threshold, manager decisions, rejection reason validation, 7-day lazy expiry and an append-only audit log.

Acceptance criteria:
- Submitting a draft with total 49999 cents results in status 'approved' and two audit entries: draft->submitted by the owner and submitted->approved by actor 'system'
- Submitting a draft with total exactly 50000 cents results in status 'submitted' with one audit entry
- A quote with subtotal >= 50000 but discounted total < 50000 (e.g. subtotal 52000? no: 10% off gives 46800) is auto-approved, proving the total is compared and not the subtotal
- Transitions approved->submitted, rejected->approved, withdrawn->submitted and draft->approved each throw status 409 'Invalid transition from <from> to <to>.'
- A non-owner submitting or withdrawing gets 403; a shopper approving gets 403 'Only a manager can do that.'; a manager approving their own quote gets 403 'You cannot decide your own quote.'
- Rejecting with a reason of 9 characters, 201 characters, only whitespace, or missing returns 422 'Reason must be 10 to 200 characters.' and the quote stays submitted
- A valid rejection stores the trimmed reason on the rejection audit entry and only that entry has a reason field
- With the injected clock advanced 7 days past submission, approve and reject fail with 409 'Quote has expired.', the quote reads as expired, and the owner can still withdraw it
- Audit entries contain exactly quoteId, from, to, actor, at (ISO string) plus reason only for rejections, are returned oldest first, and the module exposes no function to modify or delete an entry

Depends on: SKILL_001

## Quotes JSON API routes
Skill: `SKILL_003`

Exposes the quote workflow as an Express JSON API with header-based roles and consistent error responses, with integration tests.

Acceptance criteria:
- A request with no X-Role header or X-Role 'admin' returns 403 with body exactly {"error":"Forbidden."}
- GET /api/quotes/Q-9999 returns 404 {"error":"Quote not found."}
- POST /api/quotes with price and quantity as a shopper returns 201 with id Q-0001, status 'draft' and server-computed subtotal, discount and total
- POST /api/quotes with an invalid price returns 422 with a body whose only key is 'error'
- A shopper POSTing approve returns 403 'Only a manager can do that.'; a manager approving their own quote returns 403 'You cannot decide your own quote.'
- Submitting an already approved quote returns 409 {"error":"Invalid transition from approved to submitted."}
- Rejecting with a short reason returns 422 {"error":"Reason must be 10 to 200 characters."} and a following GET shows status 'submitted'
- GET /api/quotes/:id/audit returns the entries oldest first and there is no PUT/PATCH/DELETE route for audit entries (returns 404)
- Static files from public/ and the existing security headers still work after the router is mounted

Depends on: SKILL_002

## Quotes screen and save
Skill: `SKILL_004`

Adds a quotes section to the existing page with a user/role picker, a Save as quote action after a successful calculation and a quote list with grouped money amounts.

Acceptance criteria:
- Opening the app shows a Quotes section reachable from the calculator view with a user picker offering shopper and manager roles
- After a successful calculation, clicking 'Save as quote' makes the new quote appear in the list with id Q-0001, status text 'Draft' and its total
- A failed calculation leaves 'Save as quote' unavailable and sends no request
- Switching the user picker causes subsequent requests to carry the new X-User and X-Role headers
- A total of 1234.50 renders in the list as '1,234.50' using the calc.js formatter
- Each list row shows status as text, not only by colour
- The quotes section uses the same CSS custom properties and spacing as the calculator card and introduces no horizontal scroll at 360px width
- Existing calculator tests still pass unchanged

Depends on: SKILL_003

## Quote actions and decisions UI
Skill: `SKILL_005`

Adds per-quote Submit, Withdraw, Approve and Reject actions to the quotes screen with role/ownership/expiry gating, the reject reason form and the Expired label.

Acceptance criteria:
- A manager viewing another user's submitted, unexpired quote sees Approve and Reject buttons; a shopper does not
- A manager viewing their own submitted quote sees no Approve or Reject buttons
- An expired submitted quote shows the text 'Expired', has no Approve or Reject buttons, and still shows Withdraw for the owner
- Clicking Submit on a draft with total below 500.00 updates the row to status text 'Approved'
- Submitting a reject form with a 5-character reason shows 'Reason must be 10 to 200 characters.' below the field and the quote row still reads 'Submitted'
- Rejecting with a valid reason updates the row to status text 'Rejected'
- In the running app, switching the picker to a manager and approving a submitted quote created by a shopper changes its status to Approved
- Action buttons are native buttons reachable by keyboard and use the same button styles as Calculate and Clear

Depends on: SKILL_004

## Quote audit detail view
Skill: `SKILL_006`

Adds a quote detail view listing the quote's audit entries oldest first with actor, transition, time and rejection reason.

Acceptance criteria:
- Clicking a quote row's details control shows its audit entries without leaving the page
- An auto-approved quote shows 'draft -> submitted' followed by 'submitted -> approved' with actor 'system' on the second entry
- A rejected quote's audit entry displays the stored reason text
- Entries are rendered in oldest-first order matching the API response
- The detail view can be opened and closed using only the keyboard

Depends on: SKILL_005
