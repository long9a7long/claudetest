---
kind: "project-domain"
project: "TestClaudeQA"
---

# TestClaudeQA: domain

## Quotes

### Entities
- **Quote**: store record `{id, owner, priceInput, quantityInput, priceCents, quantity, subtotal, discount, total, description, customer, status, createdAt, updatedAt}`. Money fields `subtotal`, `discount` and `total` are integer cents (note: not named `*Cents`, unlike carts). `description` and `customer` are optional and default to `''`. Ids look like `Q-0001`, are sequential, and are never reused.
- **Status**: stored status is `draft`, `submitted`, `approved`, `rejected` or `withdrawn`. The workflow's `getQuote` reports a submitted quote past its expiry as status `expired`, which is a derived value that is never stored and has no outgoing transitions.
- **Caller**: `{user, role}` from the `X-User` and `X-Role` headers (`shopper` or `manager`). `X-Role` is matched case-insensitively; a missing or unknown role gives 403 `Forbidden.`. If `X-User` is missing or blank it defaults to the role name (`shopper` or `manager`). There is no login.
- **Audit entry**: `{quoteId, from, to, actor, at}` plus `reason` only on a rejection. Entries are frozen and append-only, kept per quote in the workflow.

### Rules the code enforces
- Transitions: `draft -> submitted`; `submitted -> approved | rejected | withdrawn`. Anything else throws 409 `Invalid transition from <from> to <to>.`. `approved`, `rejected` and `withdrawn` are final.
- Create: price and quantity go through `Calc.validateInputs`; a failure is 422 with the price message first, otherwise the quantity message. Subtotal, discount and total are computed by the server with the calculator's 10% half-up rule; a client-sent total is ignored. Validation runs before the open-quote limit check.
- Open quote limit: at most 20 quotes per owner with stored status `draft` or `submitted`; the 21st gives 409 `Open quote limit reached (20).`. A submitted quote that has expired is still stored as `submitted`, so it still counts as open until it is withdrawn.
- Edit (`store.updateQuote`): the owner only (403 `Not allowed to edit this quote.`), and only while `draft` (409 `Quote is locked.`); price and quantity are revalidated and totals recomputed. Fields not sent keep their previous input.
- Submit and withdraw are owner only (403 `Only the owner can do that.`).
- Submit sets the submission time, then auto-approves when `total < 50000` cents. A total of exactly 50000 stays `submitted` for a manager. The test is on the total after discount, never the subtotal. An auto-approval writes two audit entries, `draft -> submitted` by the owner and `submitted -> approved` with actor `system`.
- Approve and reject check, in order: the quote exists (404 `Quote not found.`), the caller is a manager (403 `Only a manager can do that.`), the caller is not the owner (403 `You cannot decide your own quote.`), the transition is valid (409), the quote has not expired (409 `Quote has expired.`), and for reject only, the reason.
- Reject reason: trimmed, 10 to 200 characters, otherwise 422 `Reason must be 10 to 200 characters.`; the trimmed text is stored on the audit entry.
- Expiry: a submitted quote is expired once `clock() - submittedAt >= 7 days` (exactly 7 days counts as expired). It is evaluated on read and on action, with no background job. An expired quote can still be withdrawn by its owner.
- Reads: the router shown applies no owner filter. Any caller with a valid role can list all quotes, read any quote and read its audit entries (oldest first). The audit route returns 404 `Quote not found.` for an unknown id.
- Unknown paths or unsupported methods under `/api/quotes` return 404 `Not found.`.

## Saved carts

### Entities
- **Cart**: `{id, name, owner, status, shared, lines, lineCount, subtotalCents, discountCents, totalCents, createdAt, updatedAt, archivedAt}`. Ids look like `C-0001`, are sequential, and are never reused (even after delete). `status` is `active` or `archived`. `archivedAt` is null unless archived.
- **Line**: `{sku, unitPriceCents, quantity, lineTotalCents}`. SKUs are stored upper-case. Request lines use `{sku, price (decimal string), quantity (integer)}`.
- **Caller**: `{user, role}` taken from the `X-User` and `X-Role` headers (`shopper` or `manager`). There is no login.
- **History entry**: `{at, actor, action}` plus an optional `detail`. Entries are append-only and are dropped only when the cart itself is deleted.

### Rules the code enforces
- Money is integer cents. Prices are parsed from strings (no float multiplication). A price is greater than 0 and at most 99999.99 (9999999 cents) with at most 2 decimals.
- Totals: `subtotalCents` is the sum of line totals. The discount comes from `Calc.calculate(subtotalCents, 1)`, the same 10% half-up rule at 10000 cents or more as the calculator. Client-sent money is ignored.
- Limits: name 3-40 characters after trimming; at most 25 distinct lines; quantity 1-999 per line (a merged sum above 999 is rejected); at most 10 active carts per owner.
- Lines with the same SKU (case-insensitive) are merged and their quantities summed. The first occurrence's price is kept; a later duplicate's price is ignored.
- A name must be unique, ignoring case, among the owner's non-archived carts. Renaming excludes the cart itself. Restore re-checks both the name clash and the active-cart limit, excluding the cart being restored.
- Visibility: the owner, any manager, and anyone while the cart is `shared` can read a cart. Anyone else gets 404 `Cart not found.` (same as an unknown id).
- Changes (rename, replace lines, archive, restore, delete, duplicate, share, unshare) are owner-only. A reader who is not the owner gets 403 `Only the owner can change a cart.`
- Archived carts cannot be renamed, have lines replaced, or be shared (409 `Cart is archived.`). Archiving also sets `shared` to false. Only archived carts can be deleted (409 `Archive the cart before deleting it.`).
- Duplicate creates an active, unshared cart named `<name> (copy)` with the same lines and its own history, and applies the same name-clash and limit checks as create. The duplicate's name is not re-checked against the 40-character limit.
- Share and unshare are idempotent: they write a history entry only when the flag actually changes.
- History is readable only by the owner and by managers. A user who can read a shared cart still gets 404 for its history.
- Summary (manager only, else 403 `Only a manager can do that.`): `totalCarts`, `activeCarts`, `archivedCarts`, `sharedCarts` (counts every cart with `shared` true), and `totalValueCents` (sum of `totalCents` over active carts).
- List filter: `status` is `active` (default), `archived` or `all`; any other value gives 422 `Invalid status filter.` Results are ordered by id ascending. A non-manager's list includes their own carts and carts that are readable to them (see F-009 notes).
- History actions written: `created`, `renamed` (detail `old -> new`), `lines_replaced`, `archived`, `restored`, `shared`, `unshared`, and `duplicated` (written on the source cart, detail is the new cart id).
