---
feature_id: "F-009"
title: "Saved Carts"
epic_key: "CQA-51"
origin: "request"
kind: "spec"
status: "approved"
---

# Saved Carts

**Depends on:** Cart Calculation & Validation Engine (calc.js), Calculator Form

## 1. Summary
A shopper keeps named carts of priced lines (SKU, unit price, quantity), so a purchase can be prepared once and reused. Carts can be renamed, replaced, duplicated, archived, restored, deleted and shared read-only with other users. A manager sees every cart and a summary. Every change is recorded in a per-cart history. The whole feature is a small JSON API plus a "Saved carts" section in the existing page. Carts live in server memory only.

## 2. Current Behaviour
Not applicable (new capability). The calculator and the quotes API keep working exactly as they do today. Carts reuse the calculator's discount rule (10% off a subtotal of 100.00 or more, integer cents, half-up rounding).

## 3. Requirements
### P0 - Must Have
- **Caller identity**: Every cart API call identifies the caller with the headers `X-User` and `X-Role` (`shopper` or `manager`). There is no login.
  - Acceptance Criteria:
    - A missing or unknown role, or a missing `X-User`, returns HTTP 403 with `{"error": "Forbidden."}`.
    - Only a `manager` can use `GET /api/carts/summary`; a shopper gets HTTP 403 with `{"error": "Only a manager can do that."}`.
- **Creating a cart**: `POST /api/carts` creates a cart for the caller.
  - Acceptance Criteria:
    - The body is `{"name": "<string>", "lines": [...]}`; `lines` is optional and defaults to an empty list.
    - A new cart is returned with HTTP 201 and the status `active`.
    - Cart ids are sequential: `C-0001`, `C-0002`, and so on. An id is never reused, even after a delete.
    - The name is trimmed and must be 3 to 40 characters; otherwise HTTP 422 with `{"error": "Name must be 3 to 40 characters."}`.
    - A name must be unique among the caller's own non-archived carts, ignoring case; otherwise HTTP 409 with `{"error": "You already have a cart with that name."}`. Different users may use the same name.
    - A shopper can have at most 10 active carts; creating an 11th returns HTTP 409 with `{"error": "Active cart limit reached (10)."}`. Archived carts do not count.
- **Cart lines**: A line is `{"sku": "<string>", "price": "<string>", "quantity": <integer>}` in requests.
  - Acceptance Criteria:
    - A SKU is 1 to 20 characters of letters, digits and `-`; otherwise HTTP 422 with `{"error": "Invalid SKU."}`.
    - A price is a decimal string with at most 2 decimals, greater than 0 and at most 99999.99; otherwise HTTP 422 with `{"error": "Invalid price."}`.
    - A quantity is a whole number from 1 to 999; otherwise HTTP 422 with `{"error": "Quantity must be a whole number from 1 to 999."}`.
    - A cart holds at most 25 distinct lines; more returns HTTP 422 with `{"error": "A cart holds at most 25 lines."}`.
    - Two lines with the same SKU (ignoring case) are merged into one line whose quantity is the sum; a sum above 999 returns the quantity error above.
- **Totals**: The server computes all money.
  - Acceptance Criteria:
    - Each line returns `lineTotalCents`, its unit price in cents times its quantity.
    - `subtotalCents` is the sum of the line totals, in integer cents.
    - `discountCents` is 10% of the subtotal when the subtotal is 10000 cents (100.00) or more, rounded half up, and 0 below that.
    - `totalCents` is the subtotal minus the discount. `lineCount` is the number of distinct lines.
    - Any money value sent by a client is ignored.
- **Reading and listing**: Visibility depends on who asks.
  - Acceptance Criteria:
    - `GET /api/carts` returns `{"carts": [...]}`, ordered by id ascending. A shopper sees only their own carts; a manager sees the carts of everyone.
    - `GET /api/carts?status=active|archived|all` filters by status; the default is `active`. Any other value returns HTTP 422 with `{"error": "Invalid status filter."}`.
    - `GET /api/carts/:id` returns one cart to its owner, to any manager, and, while the cart is shared, to any other user.
    - A cart that the caller may not read, and an unknown id, both return HTTP 404 with `{"error": "Cart not found."}`.
- **Changing a cart**: Only the owner changes a cart.
  - Acceptance Criteria:
    - `PATCH /api/carts/:id` with `{"name": "<string>"}` renames the cart; the name rules above apply, and the cart's own current name does not clash with itself.
    - `PUT /api/carts/:id/lines` with `{"lines": [...]}` replaces all lines; the line rules above apply and the response is the whole cart.
    - A caller who can read a cart but does not own it (a manager, or a user of a shared cart) gets HTTP 403 with `{"error": "Only the owner can change a cart."}` on every change, including archive, restore, delete, duplicate, share and unshare.
    - Changing an archived cart (rename or replace lines) returns HTTP 409 with `{"error": "Cart is archived."}`.
    - `createdAt` never changes; `updatedAt` is set to the current time on every change.
- **Archiving and restoring**:
  - Acceptance Criteria:
    - `POST /api/carts/:id/archive` sets the status to `archived` and `archivedAt` to the current time; `archivedAt` is null for an active cart.
    - Archiving an archived cart returns HTTP 409 with `{"error": "Cart is already archived."}`.
    - `POST /api/carts/:id/restore` makes an archived cart `active` again and clears `archivedAt`.
    - Restoring an active cart returns HTTP 409 with `{"error": "Cart is not archived."}`.
    - A restore that would clash with another active cart's name returns HTTP 409 with `{"error": "You already have a cart with that name."}`; one that would exceed 10 active carts returns `{"error": "Active cart limit reached (10)."}`.
    - Archiving a shared cart also stops sharing it.
- **Deleting**:
  - Acceptance Criteria:
    - `DELETE /api/carts/:id` removes an archived cart and answers HTTP 204 with no body.
    - Deleting an active cart returns HTTP 409 with `{"error": "Archive the cart before deleting it."}`.
    - A deleted cart answers 404 afterwards, and its id is never reused.
- **Duplicating**:
  - Acceptance Criteria:
    - `POST /api/carts/:id/duplicate` creates a new active cart named `<name> (copy)` with the same lines, answering HTTP 201 with the new cart.
    - If that name is taken, or the 10 active carts limit is reached, the same 409 errors as creating a cart apply.
    - The new cart is not shared and has its own history.
- **Sharing**: A shared cart is readable by other users, never changeable.
  - Acceptance Criteria:
    - `POST /api/carts/:id/share` sets `shared` to true and `POST /api/carts/:id/unshare` sets it to false; both return the cart. An archived cart cannot be shared: HTTP 409 with `{"error": "Cart is archived."}`.
    - `GET /api/carts/shared` returns `{"carts": [...]}` with the active, shared carts of other users, ordered by id ascending, and never the caller's own.
    - After unsharing, other users get 404 for that cart again.
- **Summary**: `GET /api/carts/summary`, manager only.
  - Acceptance Criteria:
    - It returns `{"totalCarts", "activeCarts", "archivedCarts", "sharedCarts", "totalValueCents"}`, where `totalValueCents` is the sum of `totalCents` of the active carts.
- **History**: Every change is recorded.
  - Acceptance Criteria:
    - Each entry is `{"at", "actor", "action"}` with `at` an ISO time and `action` one of `created`, `renamed`, `lines_replaced`, `archived`, `restored`, `shared`, `unshared`.
    - A new cart (also a duplicate) starts with one `created` entry.
    - `GET /api/carts/:id/history` returns `{"history": [...]}`, oldest first, to the owner and to managers; every other caller gets 404.
    - The history is append-only: no API changes or deletes an entry.
- **API consistency**:
  - Acceptance Criteria:
    - Every error body has exactly one field, `error`.
    - Wrong role or not the owner: 403. Archived, clash, limit or state conflict: 409. Invalid input: 422. Unknown or unreadable cart: 404.
- **Saved carts screen**: A section on the existing page, reachable from the calculator view.
  - Acceptance Criteria:
    - A "Save cart" action stores the current calculator inputs as a one-line cart under a name the user types.
    - A list shows each cart's id, name, status, line count and total; money uses the same thousands-separated format as the calculator results.
    - Archive and Restore buttons appear only for the owner and match the cart's status.
    - The name error from the API is shown next to the name field.
    - Status is shown as text, never by colour alone.

### P1 - Should Have
- **History view**: A cart's detail view lists its history entries.
  - Acceptance Criteria: Entries appear oldest first with actor, action and time.

### P2 - Nice to Have
- None.

## 4. Acceptance Criteria
- A cart of 99.99 has no discount; a cart of 100.00 gets 10.00 off; 100.05 gets 10.01 off (half up of 10.005).
- A shopper never sees another shopper's unshared cart, in the list or by id.
- The 11th active cart of one shopper is refused, and works again after one is archived.
- A manager can read every cart but change none.
- Existing calculator behaviour is unchanged: results, validation messages, savings line, threshold hint, Clear button and focus handling. The quotes feature keeps working.
- The existing tests still pass and `npm test` still exits 0.

## 5. Technical Notes
- Stack as chartered: Node.js with Express and vanilla HTML, CSS and JavaScript. `express` stays the only runtime dependency.
- Routes live under `/api/carts`. Static serving of `public/` and the Content-Security-Policy `default-src 'self'` stay unchanged. The fixed paths `/api/carts/shared` and `/api/carts/summary` must win over `/api/carts/:id`.
- API surface (JSON in and out): `POST /api/carts`, `GET /api/carts`, `GET /api/carts/shared`, `GET /api/carts/summary`, `GET /api/carts/:id`, `PATCH /api/carts/:id`, `DELETE /api/carts/:id`, `PUT /api/carts/:id/lines`, `POST /api/carts/:id/archive`, `/restore`, `/duplicate`, `/share`, `/unshare`, `GET /api/carts/:id/history`.
- A cart is returned as `{id, name, owner, status, shared, lines, lineCount, subtotalCents, discountCents, totalCents, createdAt, updatedAt, archivedAt}`; a line is returned as `{sku, unitPriceCents, quantity, lineTotalCents}`. SKUs are returned upper-cased.
- `server.js` keeps its existing exports and also exports `createApp(options)`, where `options.now` is an optional clock function returning milliseconds, so tests can set the time. Each call to `createApp` starts with an empty cart store (and the existing quote store, if any, is also fresh).
- Carts are held in server memory and lost on restart. No database.
- The saved carts screen follows the existing design system (DESIGN.md) and tokens.
- Discount rounding and money formatting come from the existing calculation module; they are not rewritten.

## 6. Out of Scope
- Real authentication, accounts or sessions.
- Persistence, email or notifications.
- Converting a cart into a quote, ordering, taxes, shipping or currencies.
- Pagination or search of carts.
