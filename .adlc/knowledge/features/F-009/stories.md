---
feature_id: "F-009"
title: "Saved Carts"
epic_key: "CQA-51"
origin: "request"
kind: "stories"
---

# Saved Carts: user stories

## Cart store, lines and totals
Skill: `SKILL_001`

Provides an in-memory cart store module that creates and reads carts with validated names and lines, sequential never-reused ids, the 10-active-cart limit and server-computed integer-cent totals.

Acceptance criteria:
- createCart with name '  Weekly  ' stores the name 'Weekly', status 'active', id 'C-0001', archivedAt null and ISO createdAt/updatedAt
- The second cart created gets id 'C-0002'. After a cart is deleted, the next created cart still gets a higher id and never reuses the deleted one
- A name shorter than 3 or longer than 40 characters after trimming throws status 422 with 'Name must be 3 to 40 characters.'
- A second cart named 'weekly' for the same owner (case-insensitive) throws status 409 with 'You already have a cart with that name.', while a different user can use the same name; an archived cart's name does not clash
- Creating an 11th active cart for one shopper throws status 409 with 'Active cart limit reached (10).', and archived carts are not counted
- Invalid SKU, price (0, 100000, 3 decimals, non-numeric) and quantity (0, 1000, 1.5) throw 422 with 'Invalid SKU.', 'Invalid price.' and 'Quantity must be a whole number from 1 to 999.' respectively
- 26 distinct lines throw 422 with 'A cart holds at most 25 lines.'
- Lines 'ab-1' qty 2 and 'AB-1' qty 3 merge into one line with qty 5; a merged sum above 999 throws the quantity error
- A cart with lines 40.00x2 and 30.00x1 returns lineTotalCents 8000 and 3000, subtotalCents 11000, discountCents 1100, totalCents 9900 and lineCount 2
- A subtotal of 9999 cents gives discountCents 0, a subtotal of 10000 gives 1000, and a subtotal of 10005 gives discountCents 1001 (half-up)
- A client-supplied totalCents or lineTotalCents in a line is ignored and the server value is returned

## Cart visibility, listing and summary
Skill: `SKILL_002`

Adds store functions that decide who can read a cart, list carts by status ordered by id and produce the manager summary.

Acceptance criteria:
- listCarts for a shopper returns only that shopper's carts ordered by id ascending; for a manager it returns the carts of every user
- listCarts defaults to active carts. 'archived' returns only archived carts and 'all' returns both
- listCarts with status 'bogus' throws 422 with 'Invalid status filter.'
- getReadableCart succeeds for the owner and for a manager. It fails with 404 'Cart not found.' for another shopper while the cart is not shared and succeeds for that shopper once it is shared
- getReadableCart for an unknown id throws the same 404 'Cart not found.'
- getSummary called by a shopper throws 403 with 'Only a manager can do that.'
- getSummary called by a manager returns counts that equal the number of carts per status in the store, and a total equal to the sum of the active carts' totalCents

Depends on: SKILL_001

## Cart mutations and lifecycle
Skill: `SKILL_003`

Implements owner-only rename, line replacement, archive, restore, delete, duplicate, share and unshare operations in the cart store.

Acceptance criteria:
- renameCart by the owner changes the name, and renaming a cart to its own current name (any case) succeeds. A clash with another of the owner's non-archived carts gives 409 'You already have a cart with that name.'
- replaceLines swaps all lines, returns the whole cart with recomputed totals, and applies the line validation errors
- A manager or a user of a shared cart who calls any of rename, replaceLines, archive, restore, delete, duplicate, share or unshare gets 403 'Only the owner can change a cart.'
- Renaming or replacing lines on an archived cart throws 409 'Cart is archived.'
- archiveCart sets status 'archived' and a non-null archivedAt. Archiving again throws 409 'Cart is already archived.', and archiving a shared cart also sets it to not shared
- restoreCart makes an archived cart active with archivedAt null. Restoring an active cart throws 409 'Cart is not archived.'
- Restoring when another active cart has the same name throws 409 'You already have a cart with that name.', and restoring with 10 active carts throws 409 'Active cart limit reached (10).'
- deleteCart on an archived cart removes it so a later read gives 404, while deleting an active cart throws 409 'Archive the cart before deleting it.'
- duplicateCart creates a new active cart with a new sequential id owned by the caller that has the same lines and totals as the original, and respects the name and limit rules
- shareCart makes the cart readable by other users, and unshareCart makes it return 404 for them again
- createdAt is unchanged after any change and updatedAt differs from the previous value after a change (with a controllable clock)

Depends on: SKILL_001, SKILL_002

## Per-cart change history
Skill: `SKILL_004`

Records an append-only history entry for every cart change and exposes a read function for a cart's history.

Acceptance criteria:
- Creating a cart yields one history entry with action 'create' and the creating user as actor
- Renaming a cart from 'Weekly' to 'Monthly' appends an entry with action 'rename' whose detail contains both names
- Archive, restore, replace lines, duplicate, share and unshare each append one entry with their own action, and a duplicate also logs on the new cart
- A rejected change (for example a 409 'Cart is archived.') does not add an entry
- getHistory returns entries in chronological order (oldest first), each with actor, action and ISO timestamp
- getHistory by a user who cannot read the cart throws 404 'Cart not found.', while the owner, any manager and a user of a shared cart can read it
- Returned history objects cannot be used to mutate the stored log (modifying the returned array leaves the next getHistory result unchanged)

Depends on: SKILL_003

## Carts API identity, read routes
Skill: `SKILL_005`

Exposes caller identity checking and the create, list, read and summary endpoints of the carts JSON API with consistent errors.

Acceptance criteria:
- A request to any /api/carts route without X-User, or with X-Role 'admin' or no role, returns 403 with body {"error":"Forbidden."}
- POST /api/carts with {"name":"Weekly"} as a shopper returns 201 with status 'active', id 'C-0001' and an empty lines list with zero totals
- POST /api/carts with a 2-character name returns 422 {"error":"Name must be 3 to 40 characters."}, and a duplicate name returns 409 {"error":"You already have a cart with that name."}
- The 11th active cart POST for one shopper returns 409 {"error":"Active cart limit reached (10)."}
- GET /api/carts returns {"carts":[...]} ordered by id ascending: a shopper sees only their own carts and a manager sees all of them
- GET /api/carts?status=bogus returns 422 {"error":"Invalid status filter."}
- GET /api/carts/summary returns 200 for a manager and 403 {"error":"Only a manager can do that."} for a shopper
- GET /api/carts/C-9999 returns 404 {"error":"Cart not found."}, and so does another shopper's unshared cart
- Existing quotes API and static-server tests still pass

Depends on: SKILL_002

## Carts API change routes
Skill: `SKILL_006`

Adds the rename, replace-lines, archive, restore, delete, duplicate, share, unshare and history endpoints to the carts JSON API with integration tests.

Acceptance criteria:
- PATCH /api/carts/:id with {"name":"Monthly"} as the owner returns 200 with the renamed cart and a newer updatedAt, and PUT /api/carts/:id/lines returns the whole cart with recomputed totals
- As a manager or as another user of a shared cart, each of PATCH, PUT lines, archive, restore, DELETE, duplicate, share and unshare returns 403 {"error":"Only the owner can change a cart."}
- PATCH or PUT lines on an archived cart returns 409 {"error":"Cart is archived."}
- POST archive returns the cart with status 'archived' and non-null archivedAt; a second archive returns 409 {"error":"Cart is already archived."}
- POST restore on an active cart returns 409 {"error":"Cart is not archived."}, and a restore that clashes with another active cart's name returns 409 {"error":"You already have a cart with that name."}
- DELETE on an archived cart returns 204 with an empty body and a following GET returns 404; DELETE on an active cart returns 409 {"error":"Archive the cart before deleting it."}
- After POST share, a different shopper's GET /api/carts/:id returns 200, and after POST unshare or archive it returns 404
- POST duplicate returns 201 with a new id and the same lines as the source
- GET /api/carts/:id/history returns the entries oldest first including a 'create' entry, and returns 404 'Cart not found.' for a user who cannot read the cart
- Every change is visible afterwards in the history response in the same order the requests were made

Depends on: SKILL_003, SKILL_004, SKILL_005

## Saved carts section list
Skill: `SKILL_007`

Adds a 'Saved carts' section to the existing page with a user/role picker, a status filter, a create-cart form and a cart list showing server-computed totals.

Acceptance criteria:
- Opening the app shows a 'Saved carts' heading with the picker, the status filter, the create form and the list in the page
- Submitting a valid name as a shopper creates a cart and it appears in the list with id 'C-0001', status 'active' and a total of 0.00 without reloading the page
- Submitting a 2-character name shows the API message 'Name must be 3 to 40 characters.' in the live region and the list is unchanged
- Changing the filter to 'archived' or 'all' reloads the list with the matching carts
- Switching to a different user shows only that user's carts, and switching to the manager role shows all carts
- A cart with a server total of 123456 cents renders as '1,234.56'
- The section's inputs and buttons use the same CSS variables, padding and button classes as the calculator form, and the page has no horizontal overflow at 320px width
- Existing calculator and quotes UI tests still pass

Depends on: SKILL_005

## Cart actions and line editing UI
Skill: `SKILL_008`

Adds per-cart actions (edit lines, rename, duplicate, archive, restore, delete, share, unshare) to the Saved carts section with ownership and status gating.

Acceptance criteria:
- Opening a cart as its owner shows the lines editor and enabled Rename, Duplicate, Archive and Share buttons; opening the same cart as a manager or as another user of a shared cart shows it read-only with no change buttons
- Saving edited lines in the UI sends PUT /api/carts/:id/lines and the list and detail show the server's new total
- Clicking Archive on an active cart makes it disappear from the default 'active' list and appear under 'archived', where Restore and Delete are offered and Archive is not
- Delete asks for confirmation and, once confirmed, removes the archived cart from the list; no Delete button is offered on an active cart
- Clicking Share lets a second shopper open that cart read-only from the 'all' list or by id, and Unshare or Archive removes that access
- A server error such as 'Active cart limit reached (10).' on restore is shown in the live region and the cart state is unchanged
- Every action button is reachable and operable with the keyboard and has a visible focus ring

Depends on: SKILL_006, SKILL_007

## Cart history and manager summary UI
Skill: `SKILL_009`

Shows each cart's change history and the manager-only summary in the Saved carts section.

Acceptance criteria:
- Opening a cart's History shows one row per history entry, oldest first, each with the actor, action and a formatted time
- After renaming then archiving a cart in the UI, its History lists 'create', 'rename' and 'archive' in that order
- With role 'manager' selected, the Saved carts section shows a summary panel with the counts and total returned by /api/carts/summary
- With role 'shopper' selected, the summary panel is not rendered and no request is sent to /api/carts/summary
- The summary total for 123456 cents is displayed as '1,234.56'
- History and summary use the same card, spacing and typography variables as the rest of the page and do not cause horizontal scrolling at 320px

Depends on: SKILL_006, SKILL_007
