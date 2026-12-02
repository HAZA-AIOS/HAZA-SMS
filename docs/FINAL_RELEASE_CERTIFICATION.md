# HAZA-SMS v1.0.0 — Final Release Certification

**Certification date:** 29 September 2026  
**Release channel:** General availability  
**Certification status:** Certified for production

## Certified scope

This certification covers the HAZA-SMS implementation roadmap through Phases 0–20, the Account Management Completion Sprint, database migrations `0000` through `0046`, and the production web application for **دی منٹور سکول**.

The release includes the public website, school registration and subscription gates, role-specific dashboards, managed accounts, academic administration, attendance, payroll, security, monitoring, reliability, resilience, service-level governance, compliance reporting, and production operations controls.

## Release acceptance gates

| Gate | Acceptance evidence |
| --- | --- |
| Release identity | Package, runtime constant and certification manifest agree on `1.0.0`. |
| Database evolution | Migration numbering is continuous from `0000` through `0046`. |
| Type safety | Strict TypeScript validation passes. |
| Code quality | ESLint completes without errors. |
| Production build | The production application bundle builds successfully. |
| Regression coverage | The complete automated regression suite passes. |
| Tenant isolation | School and campus boundaries are enforced in data access and covered by regression tests. |
| Identity and permissions | Managed student, parent, teacher, staff, accountant, administrator and owner accounts are governed by role-based access control. |
| Operational readiness | Monitoring, backup reporting, incidents, recovery drills, SLOs and compliance evidence are implemented. |
| Release traceability | The machine-readable manifest and this certificate identify the exact release scope and deferred activation. |

The command `npm run verify` is the authoritative automated certification gate. A release must not be published when that command fails.

## Certification boundary

Automated verification proves the state of the source, migrations, build and regression controls. Recurring production actions remain operating duties and are not represented as permanently completed by a source-code test. Operators must continue to:

- maintain a recent verified backup;
- perform isolated restore drills on the approved schedule;
- run role-based production smoke tests after material deployments;
- review alerts, incidents, capacity and SLO status;
- monitor each release during its stabilization window.

## Deferred optional activation

The OpenAI-powered public assistant and audio transcription remain intentionally deferred until a server-side OpenAI Platform API key is approved and configured. The public assistant continues to provide its verified school-information fallback experience. No secret is stored in the browser or source repository, and this optional external activation does not block the certified core product.

## Release decision

HAZA-SMS v1.0.0 is approved for general availability after the automated certification gate passes and the resulting build is successfully deployed. Any future functional expansion belongs to the post-GA product backlog; routine operational controls continue under the production runbooks.
