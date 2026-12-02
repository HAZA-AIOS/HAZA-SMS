<div align="center">
  <img src="public/tms-original-logo-transparent.png" alt="دی منٹور سکول original logo" width="112" />

# HAZA-SMS

### Complete multi-tenant School Management System

**Production system for دی منٹور سکول — Education for life**

[![Release](https://img.shields.io/badge/release-v1.0.0-7c3aed)](CHANGELOG.md)
[![Status](https://img.shields.io/badge/status-production%20certified-16a34a)](docs/FINAL_RELEASE_CERTIFICATION.md)
[![Roadmap](https://img.shields.io/badge/phases%200--20-complete-0ea5e9)](docs/ROADMAP_CLOSURE.md)
[![Tests](https://img.shields.io/badge/regression%20tests-437%20passing-22c55e)](#quality-assurance)
[![Migrations](https://img.shields.io/badge/D1%20migrations-88-f97316)](#data-and-storage)
[![Runtime](https://img.shields.io/badge/runtime-Cloudflare%20Workers-f38020)](#technical-architecture)

[Live Website](https://www.thementorschools.com/) · [Sign In](https://www.thementorschools.com/login) · [Register a School](https://www.thementorschools.com/register) · [Release Notes](CHANGELOG.md)
</div>

---

## Release status

HAZA-SMS **v1.0.0** is production certified and generally available. The complete implementation roadmap—Phases 0 through 20—and the Account Management Completion Sprint are finished. Post-GA delivery now includes five Fee Enhancement sprints, dashboard-managed public content and staff profiles, four Biometric Attendance sprints, and Operational Readiness & Repair Sprint 1. The latest production build is deployed at [www.thementorschools.com](https://www.thementorschools.com/).

**Final Release Certification & Roadmap Closure:** Complete — v1.0.0 (historical core baseline, 29 September 2026)

| Release fact               | Current value                            |
| -------------------------- | ---------------------------------------- |
| Product version            | `1.0.0`                                  |
| Release channel            | General availability                     |
| Core certification status  | Historical core baseline; LMS acceptance pending                 |
| Completed roadmap          | Phases 0–20                              |
| Account management         | Complete                                 |
| Database migrations        | `0000`–`0087` — 88 continuous migrations |
| Automated regression tests | 437 passing                              |
| Production baseline Site version | 251                                      |
| Primary domain             | `www.thementorschools.com`               |

The historical core certificate records provider activation as it stood in September 2026. Current LMS acceptance is tracked separately below; WhatsApp billing and live financial-message testing remain paused.

## What HAZA-SMS is

HAZA-SMS is a secure school operating platform for independent schools and multi-campus school groups. It connects public admissions, student records, academic structures, staff, attendance, timetables, fees, examinations, learning, communication, portals, operational assets and production governance in one tenant-isolated system.

Each registered school receives its own organization workspace. Every protected record is isolated by school, and campus-specific information is additionally restricted by campus. Users see only the modules, records and actions allowed by their assigned role.

Every managed record list follows the HAZA-SMS CRUD convention: authorized users can create, view, edit and safely delete or archive records from the relevant module. Historical school records use Archive/Restore instead of irreversible deletion.

## Complete functionality

### 1. School registration, subscriptions and onboarding

- Dedicated school-registration experience matching the branded sign-in design.
- Secure organization and initial school-owner workspace creation.
- Main-campus creation during registration.
- Three onboarding choices: free seven-day demo, monthly and yearly.
- Subscription enforcement before access to protected dashboard functions.
- Payment-proof upload for bank transfer, JazzCash or Easypaisa.
- Protected platform-administrator receipt review and approval.
- Active, trialing, pending-review, pending-payment and expired subscription states.
- School, campus, institutional profile, branding and academic-year configuration.

| Plan           |           Price | Access rule                                |
| -------------- | --------------: | ------------------------------------------ |
| Seven-day demo |           Rs. 0 | Temporary private workspace for evaluation |
| Monthly        | Rs. 5,000/month | Dashboard activates after receipt approval |
| Yearly         | Rs. 50,000/year | Dashboard activates after receipt approval |

### 2. Identity and account management

- School-managed username/password accounts for users who do not have email addresses.
- Verified-email access for school owners and invited adult users.
- Administrator-created student, guardian, teacher, staff, accountant and administrator accounts.
- Explicit linking between an account and its official student, guardian or staff record.
- Administrator-visible default usernames and first-use passwords using `username123`, with compulsory first-login replacement.
- Account creation, editing, role changes, campus changes, password resets, suspension and reactivation.
- Avatar account menu with scrollable profile and picture settings, password/security access and sign-out.
- Immediate session revocation after password reset or suspension.
- School-scoped usernames, secure password derivation and lockout protection.
- No student or parent self-registration requirement.

### 3. Role-based dashboards and access control

| User type                          | Typical access                                                                                           |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------- |
| School owner / super administrator | Organization-wide configuration, campuses, accounts, governance and all authorized modules               |
| Principal / administrator          | Campus administration, admissions, students, staff, academics, approvals and reports                     |
| Teacher                            | Assigned classes, subjects, attendance, timetable, learning resources, marks and permitted communication |
| Accountant                         | Fee structures, invoices, payments, receipts, expenses, payroll and financial reports                    |
| Staff member                       | Assigned operational modules and personal/authorized staff functions                                     |
| Parent / guardian                  | Linked children only: attendance, fees, published results, assignments and school updates                |
| Student                            | Own published learning, attendance, results, timetable and notifications                                 |
| Auditor / monitoring operator      | Authorized audit, monitoring, incident, SLO and compliance evidence views                                |

Sidebar visibility is role-aware, but the sidebar is not the security boundary. Every protected read and write is authorized again on the server.

### 4. School, campus and academic configuration

- School profile, abbreviation, tagline, address and contact details.
- Multiple campuses with independent settings and user assignments.
- Academic years with one controlled current year.
- Academic terms, grade levels, classes/batches, sections and subjects.
- Curriculum mapping and teacher-coverage visibility.
- Campus-aware configuration overrides.
- Academic promotion rules and historical enrollment continuity.
- Audited edits throughout configuration and academic structures.

### 5. Admissions management

- Public online admission application with private photograph handling.
- Enquiry and application lifecycle.
- Guardian, contact, previous-school, medical and support information.
- Protected application documents and verification status.
- Admission assessments, scheduling, scores, outcomes and remarks.
- Configurable admission fee packages and discounts.
- Approval/rejection controls and decision notes.
- Atomic conversion of an approved application into student, guardian, documents and enrollment records.
- Printable admission application and confirmation letter.
- Admission reporting and controlled data access.

### 6. Student information system

- Student directory with search and campus-aware filtering.
- Complete personal, demographic and contact profile.
- Emergency, health, allergy, accessibility and educational-support information.
- Guardian and family relationships.
- Profile photograph and protected document storage.
- Document verification and notes.
- Enrollment, roll number, class, section and academic-year history.
- Archive/restore lifecycle without losing audit history.
- Validated bulk import and protected export.
- Edit controls wherever student records can be maintained.

### 7. Staff, teachers and payroll

- Staff directory and complete staff profiles.
- Profile photographs, documents, qualifications, experience and employment information.
- Protected compensation and financial fields.
- Teacher subject, class, section and class-teacher assignments.
- Daily staff attendance and monthly summaries.
- Attendance corrections with approval history.
- Leave request and approval workflow.
- Salary configuration, payroll periods, calculation and approval controls.
- Bulk import/export with tenant validation.
- Selection-based bulk campus transfers with mandatory draft-payroll clearance, atomic updates, linked-account campus reassignment and permanent transfer history.
- Edit and lifecycle controls for staff records.

### 8. Student attendance

- Daily class and section registers generated from active enrollments.
- Assigned-teacher and permission checks.
- Present, absent, late and leave statuses.
- Monthly summaries and attendance performance.
- Correction-request and approval workflow.
- Linked-parent visibility.
- Absence alert queues and audit history.
- Campus, class, section, date and academic-year reporting.

### 8A. Biometric attendance

- Separate, role-protected **Biometrics** dashboard module positioned beside the attendance modules.
- Staff face enrollment and recognition using a laptop or authorized browser camera.
- Guardian-consented student face enrollment and attendance capture.
- Three-sample encrypted face templates; raw photographs are not stored as biometric templates.
- On-device face detection and descriptor generation using the browser camera.
- Multi-campus device authorization, campus policies and individual staff shifts.
- Random left/right head-turn liveness challenges with signed, time-limited, one-use challenge tokens.
- Replay protection, failed-attempt tracking, configurable lockouts and administrator recovery controls.
- Low-confidence security incidents, review thresholds and incident resolution.
- Configurable biometric-template retention and secure removal of expired templates.
- Staff check-in/check-out integration and student attendance integration with audit history.
- More tolerant laptop-camera detection with a second low-light attempt and actionable capture errors.
- Operational limitation: browser head-turn checks are basic liveness controls, not certified presentation-attack detection; high-security deployments should use depth/IR hardware or a certified provider.

### 9. Timetable and scheduling

- Winter and summer campus schedules.
- School hours, working days, breaks and teaching periods.
- Class, section, subject, teacher and room allocation.
- Class and individual teacher weekly timetables.
- Workload summaries and free-period visibility.
- Teacher, class and room conflict prevention.
- Temporary substitutions.
- Examination schedules, rooms and invigilators.
- School-events calendar.

### 10. Fees, accounts and financial governance

- Fee categories and campus/class fee structures.
- Student fee assignments, concessions and discounts.
- Monthly invoice generation and outstanding balances.
- Payment collection and printable receipts.
- Late-fee policies.
- Expense recording and independent approval controls.
- Cash and bank account summaries.
- Monthly financial reporting.
- CSV exports and print-ready reports.
- Separate permissions for sensitive financial views, edits and approvals.
- Student balance register, smart family search and printable student statements.
- Scheduled-charge voucher generation and family multi-voucher allocation.
- Consolidated family receipts and controlled financial corrections, reversals and recovery.
- Reconciliation, reporting, period closing and closed-period protection.

### 11. Examinations, marks and results

- Written, oral, practical, project and mixed examination types.
- Class/section/subject assessments and weightage.
- Academic-year grading schemes.
- Validated non-overlapping percentage boundaries.
- Grade, grade point, pass/fail and remarks configuration.
- Enrollment-based marks-entry rosters.
- Student absence and teacher remarks.
- Automatic percentage, grade, grade-point and pass/fail calculation.
- Controlled submit, approve, publish and unpublish workflow.
- Published-result locking.
- School-branded A4 result cards.
- Class, subject, grade and student performance analytics.
- Rankings, learning-support indicators and controlled exports.

### 12. Learning resources and assignments

- Campus-targeted learning resources.
- Draft and published resource states.
- Class, section and subject assignments.
- Due dates, points and supporting resources.
- Protected R2 file delivery.
- Parent and student visibility limited to linked or self records.

### 13. Communication and notifications

- Campus-aware announcements.
- Audience and priority targeting.
- Secure direct messages.
- In-app notifications and read tracking.
- Delivery preferences.
- Operational alerts for authorized administrators.
- Parent feedback workflow.

### 14. Parent and student portals

- Parent switching between explicitly linked children.
- Child attendance, fees, published results and learning information.
- School announcements and notifications.
- Student access to the student’s own published assignments, resources, results and updates.
- Server-side link validation prevents access to unrelated students.

### 15. School operations and assets

- Library operations.
- School assets and asset assignments.
- Transport records.
- Visitor management.
- Service requests.
- Official documents.
- Medical and discipline records.
- School events.
- Campus-scoped operational reporting and audit history.

### 16. Public website and content management

- Responsive Tailwind-based landing page using the original دی منٹور سکول logo.
- Main Campus and Hadi Campus presentation.
- Curriculum, learning approach, school life and team sections.
- Mobile navigation, scroll animation and back-to-top behavior.
- Public online admission form.
- Dashboard-managed News & Events with create, edit and publish controls.
- Categorized public downloads.
- Image and PDF thumbnail previews.
- Resumable multipart R2 uploads for public files up to 5 GB.
- Range-aware public PDF delivery.
- School gallery, visitor counter and contact information.
- Dashboard-managed public staff profiles for Main and Hadi campuses.
- Staff profile photographs, biography, public role, group, ordering, publish/unpublish and campus controls.
- Landing-page staff sections automatically support additional published staff without source-code edits.

### 17. HAZA School Assistant

- Floating branded public assistant.
- Typed questions and suggested prompts.
- English, Urdu and Roman Urdu support.
- School-grounded answers for admissions, curriculum, timings, campuses, news and downloads.
- Browser voice recognition where supported.
- Optional spoken answers through browser speech synthesis.
- Secure server routes for optional OpenAI responses and recorded-audio transcription.
- Automatic fallback to verified public school information when OpenAI is not configured.
- Strict separation from student, parent, staff, payment and dashboard records.

### 18. Monitoring, reliability and governance

- Application, D1 and R2 health checks.
- Service-check history and automated refresh.
- Incident creation, acknowledgement, ownership, resolution notes and audit history.
- Configurable automatic checks and consecutive-failure thresholds.
- Capacity budgets and warnings for school-scoped logical D1 data and tracked R2 storage.
- Backup age, stored size, SHA-256 metadata integrity and failure history.
- API response-time telemetry with average, p50 and p95.
- Failed-request, slow-endpoint and slow-module analysis.
- Reliability score, MTTA, MTTR and availability trends.
- Capacity-growth projections and prioritized recommendations.
- Guided non-destructive backup restore, rollback, incident and access-continuity drills.
- Seven service-level objectives, error budgets and breach alerts.
- Continuity ownership, governance reviews and corrective actions.
- Automated compliance evidence, control freshness and completeness.
- Executive risk register, heat map, trends and assurance alerts.
- Authorized CSV and print reporting.

## End-to-end school workflow

```mermaid
flowchart TD
    A[Register school and select plan] --> B[Configure campuses and academic year]
    B --> C[Create academic structure and staff]
    C --> D[Review and approve admissions]
    D --> E[Enroll students and link guardians]
    E --> F[Run attendance, timetable and learning]
    F --> G[Manage fees, payroll and operations]
    G --> H[Enter, approve and publish results]
    H --> I[Review analytics, monitoring and governance]
```

## Account provisioning workflow

Students and many parents do not need email addresses. The school controls account creation:

1. Create the official student, guardian or staff record.
2. Open **Access Control → Accounts**.
3. Select the account type and link the official record.
4. Assign the correct role and campus scope.
5. Share the school code, default username and first-use password (`username123`).
6. The user signs in and must create a new password before accessing the dashboard.

Passwords are never stored as plain text. While a password change is still due, Access Control shows the deterministic first-use value to authorized administrators. If access is lost, an administrator resets it to `username123`; active sessions are revoked and another password change is required.

## Security model

```mermaid
flowchart TD
    A[Verified or managed identity] --> B[Server authorization]
    B --> C[Subscription gate]
    C --> D[Organization boundary]
    D --> E[Campus and record scope]
    E --> F[(Cloudflare D1)]
    E --> G[(Cloudflare R2)]
    B --> H[(Audit history)]
```

Key controls include:

- `organization_id` isolation on protected school records.
- Additional `campus_id` boundaries where the workflow is campus-specific.
- Granular server-side permissions for view, create, edit, approve, publish, export and sensitive actions.
- Explicit student, guardian and staff account links.
- PBKDF2-SHA-256 password derivation with per-account salt and the Cloudflare-supported 100,000-iteration limit.
- Random managed-session tokens stored only as SHA-256 hashes.
- Secure HTTP-only, same-site cookies.
- Five-attempt login lockout for 15 minutes.
- Same-origin enforcement and bounded request bodies.
- Rate limits for security-sensitive and public operations.
- Tenant-scoped D1 queries and R2 object paths.
- Audited high-value actions and denied access.
- Subscription gating for inactive schools.
- Version-controlled database migrations and backup coverage.

## Technical architecture

| Layer          | Technology                                           | Responsibility                                            |
| -------------- | ---------------------------------------------------- | --------------------------------------------------------- |
| Application    | React 19, Next.js 16, Vinext                         | Public website, server-rendered dashboard and workflows   |
| Language       | TypeScript 5                                         | Strict application and server types                       |
| Styling        | Tailwind CSS 4, responsive component CSS, AOS        | Branded responsive interface and public motion            |
| Build          | Vite 8                                               | Cloudflare-compatible production bundle                   |
| Runtime        | Cloudflare Workers                                   | API routes, authorization and application rendering       |
| Database       | Cloudflare D1, Drizzle ORM                           | Tenant records, schema migrations and indexed queries     |
| File storage   | Cloudflare R2                                        | Photos, documents, receipts, public resources and backups |
| Authentication | Verified-email identity plus school-managed accounts | Adult email access and username access without email      |
| Authorization  | Application RBAC                                     | Role, organization, campus and linked-record enforcement  |
| Operations     | Built-in monitoring and governance modules           | Health, incidents, capacity, SLOs, drills and compliance  |

## Data and storage

- The `drizzle/` directory contains 88 immutable migrations numbered `0000` through `0087`.
- D1 stores structured tenant, identity, academic, operational and governance records.
- R2 stores protected and public files under scoped object paths.
- Organization backups include current school tables while excluding live session secrets.
- Completed backups record size, checksum metadata, integrity status and verification time.
- Existing deployed migrations must never be edited; every schema change requires a new migration.

## Repository structure

```text
app/                         Pages, dashboard panels and protected API routes
db/                          Drizzle schema and D1 access helpers
drizzle/                     Ordered D1 migrations 0000–0087
lib/                         Authorization, security, monitoring and domain logic
public/                      Original school logo and public assets
release/certification.json   Machine-readable v1.0.0 certification manifest
scripts/                     Build, environment and certification tooling
tests/                       Registered regression and security-boundary tests
worker/                      Cloudflare Worker entry point
docs/                        Operations, security and release documentation
.openai/hosting.json         Sites bindings for D1 and R2
```

## Local development

### Requirements

- Node.js 22.13 or later
- npm
- Cloudflare-compatible local environment for D1/R2-backed workflows

### Install and start

```bash
npm ci
npm run dev
```

### Available commands

| Command                   | Purpose                                                               |
| ------------------------- | --------------------------------------------------------------------- |
| `npm run dev`             | Start the local development server                                    |
| `npm run typecheck`       | Run strict TypeScript validation                                      |
| `npm run lint`            | Run ESLint                                                            |
| `npm run build`           | Create the verified production build                                  |
| `npm run test:regression` | Run the current regression tests                                          |
| `npm run certify:release` | Validate release identity, migrations, documents and test inventory   |
| `npm run verify`          | Run the complete certification, type, lint, build and regression gate |
| `npm run db:generate`     | Generate a new Drizzle migration after an approved schema change      |

Do not commit `.env` files, API keys, production exports, payment evidence, or student/staff documents.

## Quality assurance

The v1.0.0 release gate requires all of the following to pass:

1. Release manifest consistency.
2. Strict TypeScript checking.
3. ESLint with zero errors.
4. Cloudflare-compatible production build.
5. All registered regression tests.
6. Continuous migration numbering from `0000` through `0087`.
7. Tenant- and campus-isolation assertions.
8. Role and linked-record authorization assertions.
9. Backup-table and secret-exclusion coverage.

Run the complete gate before every production release:

```bash
npm run verify
```

## Production operations

Source certification does not replace recurring operational work. Production operators must continue to:

- maintain a recent verified backup;
- run service checks after material deployments;
- review active incidents, failed requests and slow modules;
- monitor D1 and R2 planning budgets;
- complete isolated recovery drills on schedule;
- review SLO breaches, error budgets and continuity ownership;
- maintain fresh compliance evidence and assigned executive risks;
- run role-based smoke tests after significant releases.

## Recommended first data-entry order

After creating a school workspace, enter records in this order so dependent modules have the data they need:

1. School profile and campuses.
2. Academic year and terms.
3. Grade levels.
4. Classes/batches and sections.
5. Subjects and curriculum mapping.
6. Staff and teachers.
7. Teacher/class/subject assignments.
8. Fee structures and admission fee packages.
9. Students, guardians and enrollments—or process them through Admissions.
10. Timetable, attendance, examinations, learning and communication records.
11. Managed accounts after each person’s official record exists.

## Documentation

| Document                                                                  | Purpose                                                             |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| [Final Release Certification](docs/FINAL_RELEASE_CERTIFICATION.md)        | v1.0.0 acceptance scope and certification boundary                  |
| [Roadmap Closure](docs/ROADMAP_CLOSURE.md)                                | Formal closure of Phases 0–20                                       |
| [Account Management](docs/ACCOUNT_MANAGEMENT.md)                          | Managed accounts, passwords, linking and recovery                   |
| [Production Rollout](docs/PRODUCTION_ROLLOUT.md)                          | Deployment, smoke testing, backup and rollback procedures           |
| [Production Operations](docs/PRODUCTION_OPERATIONS.md)                    | Monitoring, incidents, capacity, telemetry and daily checks         |
| [Production Automation](docs/PRODUCTION_AUTOMATION.md)                    | Automated service checks and alert behavior                         |
| [Public AI Assistant](docs/PUBLIC_AI_ASSISTANT.md)                        | Assistant grounding, audio, security and optional OpenAI activation |
| [Reliability Analytics](docs/RELIABILITY_ANALYTICS.md)                    | Reliability scores, trends and capacity forecasting                 |
| [Resilience Drills](docs/RESILIENCE_DRILLS.md)                            | Recovery exercises and evidence requirements                        |
| [SLO & Continuity Governance](docs/SLO_CONTINUITY_GOVERNANCE.md)          | Objectives, error budgets, ownership and reviews                    |
| [Compliance & Executive Risk](docs/COMPLIANCE_EVIDENCE_RISK_REPORTING.md) | Evidence controls, executive risks and reporting                    |

## Completed roadmap

| Phase                                   | Delivery                                                                                         | Status                                        |
| --------------------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------- |
| 0                                       | Secure multi-tenant foundation                                                                   | Complete                                      |
| 1                                       | Student information system                                                                       | Complete                                      |
| 2                                       | Admissions management                                                                            | Complete                                      |
| 3                                       | Staff and payroll foundation                                                                     | Complete                                      |
| 4                                       | Academic structure and tenant isolation                                                          | Complete                                      |
| 5                                       | Attendance                                                                                       | Complete                                      |
| 6                                       | Timetables, substitutions and events                                                             | Complete                                      |
| 7                                       | Fees and financial controls                                                                      | Complete                                      |
| 8                                       | Examinations and results                                                                         | Complete                                      |
| 9                                       | Learning resources and assignments                                                               | Complete                                      |
| 10                                      | Communication and notifications                                                                  | Complete                                      |
| 11                                      | Parent and student portals                                                                       | Complete                                      |
| 12                                      | Operations and asset management                                                                  | Complete                                      |
| 13                                      | Advanced analytics and reporting                                                                 | Complete                                      |
| 14                                      | Production readiness and rollout                                                                 | Complete                                      |
| 15                                      | Production monitoring and operations                                                             | Complete                                      |
| 16                                      | Operational automation and service alerts                                                        | Complete                                      |
| 16A                                     | Public HAZA School Assistant                                                                     | Complete; optional OpenAI activation deferred |
| 17                                      | Reliability analytics and capacity planning                                                      | Complete                                      |
| 18                                      | Proactive resilience and recovery drills                                                         | Complete                                      |
| 19                                      | Service-level objectives and continuity governance                                               | Complete                                      |
| 20                                      | Automated compliance evidence and executive risk reporting                                       | Complete                                      |
| Completion Sprint                       | Managed account administration                                                                   | Complete                                      |
| Final Certification                     | Production certification and roadmap closure                                                     | Complete — v1.0.0                             |
| Fee Enhancement Sprints 1–5             | Balance register, vouchers, family allocation, corrections, reconciliation and closing controls  | Complete                                      |
| Public Landing Management               | Dashboard-managed events, downloads and staff profiles with photographs                          | Complete                                      |
| Biometric Attendance Sprints 1–4        | Staff pilot, multi-campus deployment, student attendance, anti-spoofing and operational security | Complete                                      |
| Operational Readiness & Repair Sprint 1 | Complete module audit, critical cleanup repair, recovery-gated organization reset                | Complete                                      |

## Release and development workflow

1. Create a focused branch for the approved change.
2. Implement database, server authorization, interface and audit behavior together.
3. Add or update tenant-, campus- and role-boundary tests.
4. Add a new migration when the data model changes.
5. Run `npm run verify`.
6. Update the changelog and affected documentation.
7. Commit, push, review and merge into `main`.
8. Publish the exact verified commit.
9. Run production service and role smoke checks.

## Support and school contact

- Website: [www.thementorschools.com](https://www.thementorschools.com/)
- Email: [thementorschool.info@gmail.com](mailto:thementorschool.info@gmail.com)
- Phone / WhatsApp: [0301 0763122](https://wa.me/923010763122)
- Location: Adda Machiwal, Vehari, Punjab, Pakistan

## Release closure

HAZA-SMS v1.0.0 is complete for its defined production scope. Future improvements are managed as versioned post-GA enhancements, security and dependency maintenance, customer-requested features, or optional third-party activations—not as unfinished work from the closed roadmap.

Copyright © دی منٹور سکول. No open-source license is currently included in this repository.


### LMS Sprint 24 acceptance

The September 2026 core certification is historical and does not certify subsequent LMS increments. Current scope: migrations 0000–0087. See [Sprint 24 evidence and remaining school checks](docs/LMS_SPRINT24_ACCEPTANCE.md) and `release/lms-acceptance.json`. Full LMS acceptance remains pending school-account, device, recovery and load sign-off. WhatsApp billing remains paused.

Fictional trial: see [section-by-section dataset and login setup](docs/LMS_FICTIONAL_TRIAL.md). Activate it in Learning → Settings. Samples stay labelled DEMO; school acceptance remains pending.

Teacher access review: see [role boundaries and verification](docs/TEACHER_ACCESS_AUDIT.md). Ordinary teachers use personal attendance/leave and assignment-scoped teaching data; administrative directories and bulk messaging are excluded.

Student role review: [Student access audit](docs/STUDENT_ACCESS_AUDIT.md).

Parent role review: [Parent access audit](docs/PARENT_ACCESS_AUDIT.md).
