---
kind: "learnings"
---

# Project learnings

Confirmed in the ADLC Hub. This file is a snapshot written by the Hub; change learnings there, not here.

- **convention** `store-caller-object-and-httperror`: Store methods take a caller object {user, role} (createCart takes the owner string) and throw HttpError(status, message); routers map any error with a numeric status to a single-field { error } body. (carts/store.js, carts/router.js)
- **convention** `testcases-yaml-format`: Extra test cases go in .adlc/testcases.yaml with module, export, args and an expect of equals, contains or throws {status, message}, marked as AI-proposed and human-approved. (.adlc/testcases.yaml)
