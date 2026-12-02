---
kind: "project-domain"
project: "TestClaudeQA"
---

# TestClaudeQA: domain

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
