# HAZA-SMS source and release workflow

Use GitHub `main` as the record of completed, reviewed source changes. For each release, put the implementation, tests and schema migrations into a pull request. Verify it against the current `main`, merge it once checks pass, and record the GitHub commit and the corresponding ChatGPT Sites version and source commit in the release handoff. Verify both independently before reporting the release complete. If the hosting service uses a separate Git remote, synchronize the reviewed source rather than assuming the remotes mirror each other.

A GitHub source sync does not deploy the app. Production publishing, database changes, and any rollbacks are separate operations. Never commit live school records, credentials, or production exports to GitHub.

## Verification during the v424 source reconciliation

The full regression suite and build remain required. `npm run lint` still reports all findings. `npm run lint:ci` blocks every lint error except the specific legacy explicit-`any` sites in `release/lint-baseline.json`. The gate prints those findings, does not exempt whole files, and requires removal of obsolete baseline entries. Do not add findings to the baseline to make a new change pass.
