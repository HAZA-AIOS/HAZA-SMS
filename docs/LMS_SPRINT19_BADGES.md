# Sprint 19 — badges and achievements
Implemented 2026-10-30. WhatsApp billing setup and controlled financial sends are paused at the owner's request; existing replies are unchanged.

## Delivered
Learning → Badges & achievements offers five level badges and a subject-pathway completion achievement. Learners and academic guardians see their scoped evidence; authorized teachers and managers select enrolled learners in their own scope. Organization-wide reviewers may revoke an award with a reason.

Check earned badges reconciles durable awards against current finalized, released mastery evidence. This is an explicit check, not a scheduled automatic award worker. Duplicate and concurrent checks cannot create duplicate awards or earned events. Every read recomputes eligibility, so corrections do not leave an invalid award displayed as earned. Reconciliation records invalidation/restoration; revocation is permanent for that pathway. Historical first-earned dates and evidence references are retained. Retired pathways cannot issue new awards.

No grades are modified, certificates are not issued, and these internal badges do not claim Open Badges interoperability. Backups include both new tables. No production learner results or fictional awards are seeded.

## Validation
Isolated SQLite migration and API tests cover concurrent/idempotent issuance, corrections, restoration, hidden results, retirement, student/tenant boundaries and authorized revocation. Existing mastery finalization journey tests run alongside badge tests. Real role acceptance with the school's configured five-level pathways remains an operational follow-up.

## Remaining roadmap
Sprints 17–18 scoring and mastery are existing implementations. Sprint 19 supplies the internal achievement engine. Certificates, consolidated workspaces, advanced reports/AI, optional advanced formats/standards, and final school-wide end-to-end acceptance remain later increments per the Sprint 13 roadmap; their exact grouping is not changed here. WhatsApp payment eligibility and controlled voucher/receipt delivery resume after the billing issue is resolved.
