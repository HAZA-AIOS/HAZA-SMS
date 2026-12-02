# Academic session actions

Session rows use centered icon controls with accessible labels and hover titles: edit, activate/deactivate, set current and delete. The existing full-width form remains. Shared native confirmation dialogs explicitly use fixed viewport insets and automatic margins to override the global margin reset.

Normal sessions with linked records cannot be deleted. The generated learning-trial session (verified by organization-specific SHA-256 prefix) has a separate, explicit demo cleanup confirmation. This removes only generated, prefixed demo configuration and its prefixed junction links. Student, staff, guardian, account, file and audit records are never selected. Any retained/non-demo foreign-key dependent blocks the entire operation.

Demo cleanup requires organization-wide Super Administrator access and a completed recovery snapshot within 24 hours. If missing, the browser creates a snapshot through the existing permission-checked backup endpoint before retrying. Immutable assessment deletion uses the existing short-lived operational cleanup authorization, inside the same atomic transaction as its creation, deletion and removal; ordinary immutability remains unchanged. Concurrent new dependencies cause the transaction to fail rather than cascade into real data.

Verification includes complete fictional trial seeding, the existing person cleanup rehearsal, demo cleanup, normal-data preservation, expired/missing snapshot handling and empty temporary authorization table after success. No production demo data is removed during visual QA; final deletion is confirmed in the application by its administrator.
