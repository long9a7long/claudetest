---
feature_id: "F-009"
title: "Saved Carts"
epic_key: "CQA-51"
kind: "notes"
---

# F-009 Saved Carts: notes

## What was built and where
- `carts/store.js`: `createCartStore({ now })` plus `HttpError`. Store functions: `createCart(owner, input)`, `getCart(id)` (unchecked), `listCarts(caller, status)`, `getReadableCart(caller, id)`, `getSummary(caller)`, `renameCart`, `replaceLines`, `archiveCart`, `restoreCart`, `deleteCart(actor, id)`, `duplicateCart`, `shareCart`, `unshareCart`, `getHistory(caller, id)`, and the test hooks `_setStatus` and `_setShared`. A default singleton store's methods are also re-exported from the module.
- `carts/history.js`: `ACTIONS` and `createHistoryLog()` (`append`, `read`, `remove`). `append` freezes the stored entry; `read` returns copies and includes `detail` only when set.
- `carts/router.js`: `createCartsRouter({ store })`. Identity middleware (403 `Forbidden.`) runs before the JSON body parser (10kb limit), and unmatched paths fall to a router-level 404 `Not found.`.
- `public/carts.js`: `CartsUI.init(doc, fetchImpl)` plus the pure `getCartPermissions(cart, user)`. It needs these DOM ids: `cart-list`, `cart-create-form`, `cart-name`, `cart-name-error`, `cart-status-filter`, `cart-open-form`, `cart-open-id`, `cart-detail`, `cart-detail-heading`, `cart-detail-body`, `carts-status`, `carts-error`, and reuses `#quote-user`. `init` returns null if `cart-list`, `cart-create-form` or a fetch function is missing.
- `public/cart-history-summary.js`: history list and manager summary panel rendering. Time is shown as a UTC string (`YYYY-MM-DD HH:MM:SS UTC`) so tests do not depend on timezone.
- Tests: `test/carts.visibility.test.js`, `test/cart-history.test.js`, `test/carts-change-routes.test.js`; `supertest` was added as a devDependency. Extra cases live in `.adlc/testcases.yaml`.

## Where the code differs from the spec
- **Shopper list includes shared carts.** `listCarts` first filtered non-managers to `owner === caller.user`; a later change (PR 29) switched it to `isReadable`, so a shopper's `GET /api/carts` also returns other users' shared carts (still filtered by status). The spec says a shopper sees only their own carts there.
- **Extra history data.** `ACTIONS` has an eighth action, `duplicated`, written on the source cart when it is duplicated (detail = new cart id). Rename entries carry `detail` (`old -> new`). The spec lists seven actions and entries of exactly `{at, actor, action}`.
- **History access is narrower than read access.** The first version let anyone who could read a cart read its history; PR 28 introduced `canReadHistory` (owner or manager only), matching the spec. Tests assert that a shared-cart user gets 404 for history.
- **`lines` is not required to be an array on create.** A non-array `lines` gives 422 `Invalid lines.` (message not in the spec). An omitted `lines` becomes an empty list, also for `PUT /:id/lines`, so a PUT without `lines` empties the cart.
- **`GET /api/carts/shared` is not visible** in the router or store diffs available at the time of writing; check `carts/router.js` before relying on it. If it is added, it must be registered before `/:id`.
- Check order: create validates name, then lines, then name clash, then the active limit. Rename checks archived state before validating the new name. All owner-only operations go through `loadOwned` (404 if unreadable, 403 if not the owner), so a manager gets 403 on any change.
- `duplicateCart` does not reject archived sources, and does not re-validate the `(copy)` name length.

## Lessons
- Keep readability rules in one place per concern: cart read access (`isReadable`) and history access (`canReadHistory`) differ on purpose, and changing `isReadable` also changes who appears in list results.
- Restoring and duplicating exclude the cart itself when counting active carts or checking name clashes; keep that when touching those helpers.
- A single-argument `getHistory(id)` form exists that skips the access check; use the two-argument form for anything user-facing.
