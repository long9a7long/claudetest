---
feature_id: "F-008"
title: "Quote approval workflow"
epic_key: "CQA-38"
origin: "request"
kind: "spec"
status: "approved"
---

# Quote approval workflow

**Depends on:** Cart Calculation & Validation Engine (calc.js), Calculator Form, Validation Errors & Results Display

## 1. Summary
A shopper turns a cart calculation (unit price x quantity) into a saved quote and submits it for approval. Small quotes are approved automatically; large ones need a manager. Managers approve or reject submitted quotes, every state change is recorded in an audit log, and the whole workflow is available through a small JSON API and a quotes screen in the existing page. Quotes live in server memory only.

## 2. Current Behaviour
Not applicable (new capability). The calculator keeps working exactly as it does today; quotes reuse its discount rule (10% off a subtotal of 100.00 or more, integer cents, half-up rounding) and its money formatter.

## 3. Requirements
### P0 - Must Have
- **Quote lifecycle**: A quote has one status: `draft`, `submitted`, `approved`, `rejected` or `withdrawn`.
  - Acceptance Criteria:
    - A new quote starts as `draft`.
    - Allowed transitions are exactly: `draft -> submitted`, `submitted -> approved`, `submitted -> rejected`, `submitted -> withdrawn`. Nothing else is allowed.
    - `approved`, `rejected` and `withdrawn` are final: no further transition is possible.
    - Only the quote's owner can submit or withdraw it.
    - An invalid transition returns HTTP 409 with `{"error": "Invalid transition from <from> to <to>."}`.
- **Quote contents and totals**: A quote holds an owner, a unit price, a quantity and the computed subtotal, discount and total.
  - Acceptance Criteria:
    - Price and quantity are validated with the calculator's existing rules and messages; a failure returns HTTP 422 with `{"error": "<first message>"}`.
    - The server always computes subtotal, discount and total itself, in integer cents, with the existing discount rule. A total sent by the client is ignored.
    - Quote ids are sequential: `Q-0001`, `Q-0002`, and so on. An id is never reused.
- **Editing**: Only a `draft` quote can be edited.
  - Acceptance Criteria:
    - Editing a quote in any other status returns HTTP 409 with `{"error": "Quote is locked."}`.
    - Only the owner can edit a draft.
- **Submission and automatic approval**: Submitting decides whether a manager is needed.
  - Acceptance Criteria:
    - If the quote total after discount is 500.00 or more (exactly 500.00 included), the quote becomes `submitted` and waits for a manager.
    - If the total after discount is below 500.00, the quote becomes `approved` immediately, and the audit log shows the transitions `draft -> submitted` and `submitted -> approved`, with the actor `system` for the second one.
    - The comparison uses the total after discount, never the subtotal.
- **Roles**: Every API call identifies the caller with the headers `X-User` and `X-Role` (`shopper` or `manager`). There is no login.
  - Acceptance Criteria:
    - A missing or unknown role returns HTTP 403 with `{"error": "Forbidden."}`.
    - Only a `manager` can approve or reject; a `shopper` gets HTTP 403 with `{"error": "Only a manager can do that."}`.
    - A manager cannot approve or reject a quote they own: HTTP 403 with `{"error": "You cannot decide your own quote."}`.
- **Rejection reason**: Rejecting needs a reason.
  - Acceptance Criteria:
    - The reason is trimmed; it must be 10 to 200 characters long.
    - A shorter, longer or missing reason returns HTTP 422 with `{"error": "Reason must be 10 to 200 characters."}` and the quote stays `submitted`.
    - The reason is stored on the rejection entry of the audit log.
- **Expiry**: A `submitted` quote expires 7 days after it was submitted.
  - Acceptance Criteria:
    - Expiry is evaluated when a quote is read or acted on; no background job.
    - Approving or rejecting an expired quote returns HTTP 409 with `{"error": "Quote has expired."}`.
    - An expired quote is shown with the label `Expired` and has no Approve or Reject action. The owner can still withdraw it.
- **Open quote limit**: A shopper can have at most 20 open quotes, counting `draft` and `submitted` together.
  - Acceptance Criteria:
    - Creating a 21st open quote returns HTTP 409 with `{"error": "Open quote limit reached (20)."}`.
    - A quote that is approved, rejected or withdrawn no longer counts as open.
- **Audit log**: Every status change is recorded.
  - Acceptance Criteria:
    - Each entry holds `quoteId`, `from`, `to`, `actor`, `at` (ISO time) and, only for a rejection, `reason`.
    - The log is append-only: no API changes or deletes an entry.
    - `GET /api/quotes/:id/audit` returns the entries for one quote, oldest first.
- **API error codes**: The API answers consistently.
  - Acceptance Criteria:
    - Unknown quote id: 404 `{"error": "Quote not found."}`.
    - Wrong role or not the owner: 403. Invalid transition or locked or expired quote or limit reached: 409. Invalid input: 422.
    - Every error body has exactly one field, `error`.
- **Quotes screen**: A quotes section on the existing page, reachable from the calculator view.
  - Acceptance Criteria:
    - A "Save as quote" action turns a successful calculation into a draft.
    - A list shows each quote's id, status, total and submission time; money uses the same thousands-separated format as the calculator results.
    - A user picker switches the current user and role.
    - Approve and Reject appear only for a manager, only on a `submitted` quote that has not expired and that the manager does not own.
    - The reject form shows the exact reason error from the API and keeps the quote `submitted`.
    - Status is shown as text, never by colour alone.

### P1 - Should Have
- **Audit view**: A quote's detail view lists its audit entries.
  - Acceptance Criteria: Entries appear oldest first with actor, transition and time; a rejection shows its reason.

### P2 - Nice to Have
- None.

## 4. Acceptance Criteria
- Every transition in the lifecycle table works and every other one returns 409.
- A quote of exactly 500.00 after discount waits for a manager; one of 499.99 is approved at once.
- A subtotal of 520.00 (total 468.00 after the 10% discount) is approved automatically.
- A manager cannot decide their own quote, and a shopper cannot decide any quote.
- A reason of 9 characters is refused, a reason of 10 characters is accepted, and 201 characters is refused.
- An 8th-day-old submitted quote cannot be approved or rejected.
- The 21st open quote of one shopper is refused.
- Existing calculator behaviour is unchanged: results, validation messages, savings line, threshold hint, Clear button and focus handling.
- The existing tests still pass and `npm test` still exits 0.

## 5. Technical Notes
- Stack as chartered: Node.js with Express and vanilla HTML, CSS and JavaScript. `express` stays the only runtime dependency.
- This feature adds the first API routes under `/api/quotes`. Static serving of `public/` and the Content-Security-Policy `default-src 'self'` stay unchanged.
- API surface (JSON in and out). Create: `POST /api/quotes` with `{"price": "<string>", "quantity": "<string>"}` returns 201 and the quote. List: `GET /api/quotes` (a shopper sees their own quotes, a manager sees all). Read: `GET /api/quotes/:id`. Edit a draft: `PATCH /api/quotes/:id` with `{"price", "quantity"}`. Actions: `POST /api/quotes/:id/submit`, `/withdraw`, `/approve`, and `/reject` with `{"reason": "<string>"}`. Audit: `GET /api/quotes/:id/audit`.
- A quote is returned as `{id, owner, status, priceCents, quantity, subtotalCents, discountCents, totalCents, submittedAt, expired}`; `submittedAt` is null until submission and `expired` is true only for a submitted quote past its 7 days.
- `server.js` keeps its existing exports and also exports `createApp(options)`, where `options.now` is an optional clock function returning milliseconds, so tests can move time. Each call to `createApp` starts with an empty quote store.
- Quotes are held in server memory and lost on restart. No database.
- The quotes screen follows the existing design system (DESIGN.md) and tokens.
- Discount and money formatting come from the existing calculation module; they are not rewritten.

## 6. Out of Scope
- Real authentication, accounts or sessions.
- Persistence, email or notifications.
- Editing a quote after submission, reopening a rejected quote, or partial approvals.
- Multi-line quotes, taxes, shipping or currencies.
