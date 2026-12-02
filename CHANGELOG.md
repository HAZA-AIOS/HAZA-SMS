## 2026-12-02 — Archived fee statements and historical attendance
- Open and find campus-scoped archived and withdrawn fee statements without restoring students or offering collection actions.
- Post validated historical attendance summaries to student profiles, with duplicate protection and audit history. Do not create daily attendance records or change enrollments.

## 2026-11-16 — Migration identity and audited ledger corrections
- Allow unknown staff CNIC, birth date, gender and father name, and unknown student birth date/gender, to remain blank.
- Separate guardian identity from shared contact numbers; preserve explicit links and match bulk siblings by CNIC.
- Add reviewed staff-history corrections with mandatory reasons, immutable source references, before/after audit evidence and transaction rollback.
- Validate successive staff running balances with source credit-minus-debit convention before posting.
- Verified with 21 focused migration/admission/staff tests and TypeScript checks.

## 2026-11-15 — Role performance card visuals
- Give all role performance cards rich color gradients, original vector illustrations, percentage rings and real-data mini charts.
- Add filled academic/attendance charts and illustrated empty states; preserve scoped data and parent permissions.
- Adapt two-card staff layouts without creating artificial history or leave usage percentages.

## 2026-11-15 — Colorful financial cards
- Add eight rich gradient cards with vector icons and actual-data mini charts.
- Add posted-history monthly graphs and current balance distribution bars with unchanged access controls.
- Show imported fee activity in Overview when current cash activity is empty; keep historical amounts separate.

## 2026-11-15 — Dashboard financial summary
- Add campus and period controls, cash activity KPIs, financial-position and category tabs, and separate posted import totals to Home.
- Restrict the summary to school financial/payroll permissions; keep personal accounts isolated.
- Show incomplete accounting coverage and unavailable balances without fabricated health scores or profit ratios.

## 2026-11-15 — Historical import precision
- Preserve paisa in staff historical statements without creating payroll payments.
- Post only fully valid person-history batches; retain failed staging attempts for review.

## 2026-11-15 — Role performance dashboards

- Add main-dashboard style KPI cards and accessible attendance and academic-year charts to student, parent, staff, teacher and administrative Home views.
- Use published assessments and posted imported academic records, with weighted averages and honest missing-data states.
- Enforce linked student, guardian academic consent, personal staff and assigned teaching scope in the metrics endpoint.

## 2026-11-15 — Access Control live search and account tab

- Replace the overlapping account searches with one live, token-aware name and official-ID search.
- Include eligible school records without logins and distinguish possible name matches from exact results.
- Search the official linked name as well as the account display name.
- Move school-account creation into its own tab; keep Accounts empty until the user types.
- Enable live search on Roles and Permissions.

## 2026-11-15 — Complete person-history posting

- Post reviewed student ledgers, historical exam results, enrollment events and staff statements by exact HAZA ID with atomic audit trails and duplicate protection.
- Expose posted academic history in student profiles and separate salary/advance totals in staff profiles and Payroll.
- Replace the student-ledger native confirmation with the accessible application dialog.
- Preserve current enrollment and payroll runs; historical paid totals remain labelled summaries.

## 2026-11-14 — Student admission-number updates

- Allow authorized student editors to change admission numbers while retaining internal student links and existing login usernames.
- Remap staged student-history references in the same atomic update, retaining the original source number and recording an audit entry.
- Check number syntax and organization-scoped collisions.

## 2026-11-04 — Full-width tabbed student admission

- Replace the add-student popup with a full-width admission tab beside enrolled and left/archived lists. Register academic, personal, guardian, photo and fee fields from the reference.
- Save canonical student/guardian/enrollment/fee records atomically, with existing-guardian search, photo capture/upload, per-service timed discounts and permission-controlled concession approval.
- Keep profiles and fee generation connected to canonical assignments/concessions; preserve the existing theme and no-default-list search behavior.
- Add admission field mapping and isolated end-to-end tests through voucher calculation. No production test admissions were created.

## 2026-11-04 — Access Control layout corrections

- Stack account/role lists and creation forms at full workspace width; preserve theme and account permission behavior.
- Center account action icons and replace account/role removal browser confirmations with in-app dialogs.

## 2026-11-04 — Restrict cleanup to people and linked records

- Replace the dashboard cleanup action with a separate student/staff scoped endpoint. Preview and delete only students, guardians, staff, admissions, attendance registers and their dependent records.
- Preserve fee structures, accounts, expenses, reusable learning content, configuration, audit history and integration setup. Remove only related school login memberships and unreferenced person documents.
- Test real-schema fictional deletion, rollback, preserved learning content and cross-school isolation before the authorized live reset.

## 2026-11-04 — Repair operational cleanup

- Include newer LMS, migration, messaging history and device enrollment records; defer foreign key checks in one atomic transaction.
- Add a transaction-scoped, owner-and-backup-authorized path for immutable snapshot deletion. Ordinary deletion remains protected.
- Preserve school branding, identity access, academic configuration and integration setup. Report failed requests and file deletion failures truthfully, verify remaining operational row counts, and permit retries after a failed cleanup.
- Validate with an isolated fictional LMS database, rollback checks and cross-school isolation; no live cleanup executed during development.

## 2026-11-04 — Categorized sidebar navigation

- Group existing permitted modules under relevant headings. Preserve styling, routes, active states, collapsed navigation and role filtering; hide empty categories.

## 2026-11-04 — Restore voucher search field layout

- Scope the student search to a single full-width column with its label above the input. Preserve the existing voucher form structure and search behavior.

## 2026-11-04 — Searchable voucher student picker

- Replace the voucher student selector with a live name/admission search, newest student records first. Opening the field shows eligible students; typing filters immediately. Preserve active fee-package eligibility and campus scope, recipient preview and confirmation.

## 2026-11-04 — Fee forms and application dialogs
- Replaced fee voucher/delete confirmations and fee approval/reversal note prompts with accessible in-app dialogs; Cancel and Escape stop the action.
- Stacked fee form/register layouts and removed fixed form width caps across fee setup, voucher generation, assignments, accounts, concessions, installments, credit, corrections and reconciliation.
- Standardized popup title bars to muted plum; fee dialogs use about 70% desktop width and fit phone viewports.
- Kept financial posting and authorization rules intact; confirmation requests are cancelled if their originating module is left.

## 2026-11-03 — Keep zero-balance linked children visible
- Guardian name/CNIC searches retain every linked child in campus scope, including children with paid vouchers or no issued vouchers.
- Removed the all-zero early exit. Each child keeps an individual detail section; paid voucher history is visible with payment controls disabled.
- All-shown voucher totals retain prior paid amounts; the amount due for selected collectible vouchers remains separate. Read-only settled-invoice loading does not change payment posting rules.

## 2026-11-03 — Reference voucher collection workflow
- Added Single Invoice and Multiple Vouchers tabs with student, guardian name/CNIC/phone and voucher-number search selectors.
- Added per-student admission/class context, expandable voucher item breakdowns, recorded discount/paid/fine/balance columns, partial allocations and selected/grand totals.
- Added full-width payment details, Paid in full, Save, Save & Print and Cancel, using the existing campus-scoped consolidated payment/receipt backend.
- Kept fine adjustments in existing authorized controls; no separate scholarship amounts or screenshot sample values are invented. Existing whole-PKR and 50-voucher posting limits remain.

## 2026-11-03 — Student and guardian fee collection search
- Collect payment starts empty and searches while typing by student name/admission number or guardian name.
- Guardian results show actual linked children and outstanding vouchers in the selected campus, including transferred students with remaining campus debt.
- Right-side actions open a full-width reviewed collection form for one child or all linked outstanding vouchers, reusing consolidated allocation and receipt controls.
- Corrected guardian organization scoping in the existing consolidated collector queries; no payment is posted by opening search or a collection form.

## 2026-11-03 — Search-first staff and student directories
- Replaced staff cards with compact table rows matching the student directory, retaining profile access, selection and bulk tools.
- Both directories start empty and display records only for a nonempty text search; filters refine those results.
- Clearing search hides records and clears selections immediately. Debounced requests and stale-response guards keep earlier searches from repopulating the list.

## 2026-11-01 — LMS Sprint 23
- Added classification, image hotspot and diagram-labelling authoring, private keys and deterministic scoring.
- Added immutable bank-scoped teaching image/audio uploads with attempt-aware media access and range playback.
- Integrated new controls with runner autosave, frozen snapshots, review/publication, internal imports/exports and timing defaults.
- Added migration 0087 and advanced-format/media behavioral tests; WhatsApp billing remains paused.

## 2026-10-30 — LMS Sprint 22
- Added six scoped assessment, topic/objective, mastery, certificate and follow-up reports.
- Added paginated summaries, full bounded CSV and portrait print/PDF exports.
- Added aggregate-only handoff to the existing reviewed teacher AI editor; no automatic model calls or publication.
- Retained earlier delivery reports, current evidence validation and the WhatsApp billing pause.

## 2026-10-30 — LMS Sprint 21
- Replaced the broad Learning overview with scoped role workspaces, academic filters, action queues and current achievements.
- Added assessment preflight/marking shortcuts and selected-learner achievement navigation.
- Scoped submission rosters, feedback and attachments; hid private notes and unpublished marks from learners.
- Isolated saved browser views by user/organization/campus; preserved existing module navigation.
- WhatsApp billing remains paused.

## 2026-10-30 — LMS Sprint 20
- Added evidence-qualified subject completion certificates with immutable identity snapshots and unique references.
- Added authorized issuance, permanent revocation, authenticated validity checks and A4 portrait printing / Save as PDF.
- Preserved original TMS branding and scoped learner access; included certificate tables in backups.
- WhatsApp billing remains paused.

## 2026-10-30 — LMS Sprint 19
- Added scoped subject mastery badges, durable evidence/history, correction-aware eligibility and reviewer revocation.
- Registered badge cards in the component library and added Learning → Badges & achievements.
- Deferred WhatsApp billing setup and controlled financial sends at the owner's request.
- Added migration 0085 and isolated award/API regression coverage.

# Controlled fictional financial tests — 30 October 2026

- Add fixed clearly labelled voucher/receipt samples to controlled test messaging without accounting mutations.
- Require staff test consent, approval and confirmation; reserve attempt IDs to prevent duplicate sends.
- Record uncertain sends without automatic retry and replace misleading connection-only test guidance.
- Verify Meta templates active; live send currently blocked by missing valid payment method.

# Parent complaints and interim homework guidance — 30 October 2026

- Recognize common English, Roman Urdu and Urdu parent concerns, acknowledge and pause for staff.
- Flag high/urgent inbox priority with deduplicated unverified concern notes; preserve assignment.
- Direct homework enquiries to the existing school mobile app; retain submission receipts.
- Add app-access, leave/illness and thanks responses and menu options 8/9.

# WhatsApp menu and approved information — 30 October 2026

- Append one menu to every automatic response, including receipts and pause confirmations.
- Recognize map/directions requests; retain approved school-specific answer settings.
- Live approved fees updated to PKR 2,500 monthly, PKR 2,000 admission and PKR 5,000 annual funds, with full address and existing map pin.

# WhatsApp reply routing — 30 October 2026

- Preserve greeting menus and approved information answers, including A-O-A variants.
- Acknowledge homework/assignment submissions and supported attachments with a short receipt.
- Apply existing opt-out, handover, deduplication and rate limits to receipt replies.
- Add signed webhook and isolated reply regression coverage.

# Changelog

## WhatsApp public enquiry drafts — 2026-10-28

- Pre-fill an empty enquiry form with editable public school-information drafts and clear office confirmation for unknown charges.
- Preserve saved custom answers and require an explicit save to approve suggestions; do not enable replies on page load.
- Correct the enquiry form's field spacing and checkbox size.

## WhatsApp general enquiries — 2026-10-28

- Added configurable, approved public answers for fees, admissions, annual funds, courses, timings and contact details.
- Reply only to signed incoming text enquiries after explicit activation and verified connection; no unsolicited sends or AI calls.
- Added menu, private-record handoff, STOP/START preferences, rate limits and at-most-once send attempts.
- Fixed duplicate webhook processing so redelivery does not duplicate conversations, unread counts or replies.
- Added backed-up settings/reply records and execution tests for activation, access, duplicate delivery and failures.

## WhatsApp academic preview repair — 2026-10-28

- Fixed the Academic alerts result query to use the actual examination title column.
- Added a migrated-database preview test and a readable error when the server cannot return JSON.
- Recorded the owner's request-only messaging policy. No automatic sender or outbound messaging was enabled.

## Advanced LMS Sprint 18 — 2026-10-27

- Connected five-level topic and objective mastery to released, explicitly finalized assessment results and the timed challenge runner.
- Added scoped pathway creation, version replacement, prerequisites, retake waits, teacher review and student progress views.
- Recalculate after corrections and exclusions; preserve immutable snapshots and previous pathway evidence.
- Added additive, backed-up mastery tables and migrated-database assessment journey tests. Signed-in live acceptance remains a separate verification step.

## Advanced LMS Sprint 16 — 2026-10-26

- Added server-authoritative per-question, whole-test, combined, group and informational practice timers.
- Added one-question autosave/resume, acknowledged-answer expiry, reconnect/conflict recovery and forward-only progression.
- Added scoped timing defaults, approved accommodations and audited suspend/resume/restart controls.
- Preserved legacy attempts and protected grading/results; new runner submissions cannot bypass progression through bulk APIs.
- Added 18 execution tests for timing, recovery, concurrency, accommodations and grading integration.

## Advanced LMS Sprint 15 — 2026-10-26

- Added a five-step builder with assessment modes, manual/blueprint selection, pass marks, retries and scheduling.
- Added class/section and named-student assignments with server-side enrollment authorization.
- Added publication preview, required-topic/pool checks, immutable published versions and per-attempt frozen pool selection.
- Added untimed/unlimited practice, student preflight, revision-safe updates and protected delivery controls.
- Kept future mastery/certification modes gated and formal examination/gradebook records unchanged.
- Added 17 execution tests for builder, assignment, publication, legacy and concurrency behavior.

## Advanced LMS Sprint 14 — 2026-10-25

- Added nine essential question formats with shared author validation, accessible student controls and deterministic objective grading.
- Added draft/review/approval/publication controls, immutable question versions and safe concurrent edits.
- Extended question metadata, teacher preview/history, full-width filtering and bounded CSV/JSON import/export.
- Kept answer specifications private and loaded frozen content per selected attempt; preserved existing exam/grade records.
- Added 20 execution/registry regression tests for question types, versioning, permissions and data exchange.

## Advanced LMS Sprint 13 — 2026-10-25

- Enforced assessment enrollment, campus, teacher assignment and linked-parent access in API handlers.
- Added immutable new-attempt snapshots, fixed server deadlines, safe resume and replay-resistant submission.
- Hid unreleased/pending results, bounded manual grades against frozen marks and guarded concurrent grading.
- Added migrated SQLite execution coverage for authorization, privacy, expiry, legacy compatibility and concurrency.
- Preserved existing LMS navigation and formal examination records; advanced challenge features remain disabled.

## Learning layout refinement — 2026-10-24

- Replaced scrolling LMS navigation with a two-row desktop card grid and responsive wrapping.
- Made Resource Library entries full width with compact previews and a complete text-resource reader.
- Added keyboard-accessible reading and review-queue preview without changing storage or permissions.

## Academic AI long-draft saving fix — 2026-10-24

- Increased resource note capacity from 2,000 to 20,000 characters across the AI editor and resource write/edit/version paths.
- Replaced silent content truncation with explicit oversized-content errors.
- Added Paste an existing draft to restore copied teaching text without regenerating it.
- Added real SQLite save/reload/edit and boundary regression coverage.

## Advanced LMS Sprint 12 — 2026-10-24

- Activated LMS reports with scoped engagement, grade trends, lesson/syllabus coverage, objective evidence, portfolio and intervention reports.
- Added academic filters, whole-scope summaries, paginated registers, safe CSV export and branded print/PDF reports.
- Enforced tenant/campus/teacher/section/subject access on report reads and exports with metadata-only audit records.
- Added SQL-backed metric/isolation tests and API/export validation without changing existing schema or permissions.

## Advanced LMS Sprint 11 — 2026-10-24

- Added teacher-controlled Academic AI Assistance with six drafting tasks, privacy confirmation, permission checks, rate limits and metadata-only audit events.
- Added editable review, copy/discard and explicit save as a Resource Library draft.
- Configured the server-side OpenAI runtime secret; no credentials enter source or client bundles.


## Advanced LMS Sprint 10 — 2026-10-24

- Activate reusable Question Banks and LMS Assessments without replacing formal examinations.
- Add objective and teacher-marked question types with points, difficulty, Bloom level and explanations.
- Add assessment delivery controls for academic scope, scheduling, duration, maximum attempts and shuffling.
- Add student attempts, automatic objective scoring, teacher review, manual marking and feedback.
- Add complete CRUD, safe archiving, role/campus boundaries, auditing, throttling and backup coverage.

## Advanced LMS Sprint 9 — 2026-10-23

- Activate Progress Tracking & Interventions with live LMS achievement and completion indicators.
- Add clear on-track, attention and high-support signals based on published grades and missing work.
- Add complete intervention-plan CRUD with baseline, measurable goals, strategies, priority and review dates.
- Add follow-up history, progress ratings, next actions, outcomes and optional guardian visibility.
- Add due-review workflow, tenant/campus boundaries, auditing, throttling and backup coverage.

## Advanced LMS Sprint 8 — 2026-10-23

- Activate Digital Student Portfolios as a permanent academic-year learner growth record.
- Add portfolio profiles, introductions, learning goals, visibility and publication controls.
- Add evidence CRUD for projects, achievements, certificates, reflections, uploads and trusted links.
- Connect accepted LMS submissions and gradebook evidence directly to student portfolios.
- Add featured work, student reflection, review queues, teacher notes and approval controls.
- Add skills and growth targets, printable summaries, tenant/campus boundaries, auditing and backup coverage.

## Advanced LMS Sprint 7 — 2026-10-23

- Activate Rubrics & LMS Gradebook without replacing the formal examination result system.
- Add reusable rubric CRUD with weighted criteria, maximum points and four default performance levels.
- Assign rubrics to learning activities and score each submission criterion by criterion with feedback.
- Calculate raw scores, percentages and letter grades automatically in the activity gradebook.
- Add controlled moderation, documented score overrides and grade publication.
- Add student-restricted grade visibility, teacher ownership controls, CSV export, auditing and backup coverage.

## Advanced LMS Sprint 6 — 2026-10-23

- Activate Submissions & Teacher Feedback for Sprint 5 learning activities.
- Add student attempts, secure work uploads, submission timestamps, late indicators and controlled resubmission.
- Add teacher scoring, visible feedback, private notes, return-for-improvement and acceptance decisions.
- Add threaded student/teacher comments with student-visibility controls.
- Add teacher inbox and student views with activity, status and live student filters.
- Enforce student self-access, teacher ownership, campus/tenant boundaries, auditing, throttling and backup coverage.

## Advanced LMS Sprint 5 — 2026-10-23

- Activate Learning Activities as the unified delivery workspace while preserving the existing Homework and Assignments modules and records.
- Add reusable activity templates, multi-section delivery, optional individual-student targeting and safe duplicate/archive controls.
- Add activity types, priorities, availability scheduling, due dates, estimated duration, marks and late-submission rules.
- Link activities with multiple approved curriculum objectives and multiple resources from the Advanced Resource Library.
- Add activity register, live search, filters, delivery calendar, attachments and complete popup CRUD controls.
- Enforce teacher academic scope, campus/tenant authorization, auditing, throttling and backup coverage.

## Advanced LMS Sprint 4 — 2026-10-23

- Upgrade the existing Resource Library into a searchable collection-based workspace without creating a duplicate module.
- Add secure document, presentation, spreadsheet, image, audio and video uploads alongside trusted links, videos and interactive resources.
- Add complete CRUD controls for resources, collections and tags, plus non-destructive archiving and resource version history.
- Add audience, language, author, campus, grade, class, section and subject metadata with favourites and usage counters.
- Add submission, approval, change-request and publication controls with role-aware review permissions.
- Include all resource-library records in organization backups and preserve existing learning resources.

## Advanced LMS Sprint 3 — 2026-10-23

- Activate Units & Lesson Plans as a complete academic planning workspace.
- Add curriculum-aligned teaching units with academic scope, essential questions, schedules and expected periods.
- Add structured lesson plans covering intentions, success criteria, teaching sequence, differentiation, assessment, homework and resources.
- Add draft, submission, review, change-request, approval, completion and archive workflows with complete CRUD controls.
- Add teacher-assignment scope protection, an academic review queue and a planning calendar.
- Include unit and lesson objective mappings in organization backups and audit history.

## Advanced LMS Sprint 2 — 2026-10-23

- Activate Curriculum & Objectives with managed curriculum frameworks, domains and hierarchical strands.
- Add measurable learning objectives by grade and subject with success criteria, Bloom cognitive levels, difficulty and sequencing.
- Add complete create, edit, archive and approval controls with role-sensitive permissions and audit history.
- Align approved objectives with the existing academic curriculum map and terms, including priority and expected teaching periods.
- Add live search, framework/grade/subject filters, objective approval and alignment coverage indicators.
- Include all curriculum-objective records in organization backups.

## Advanced LMS Sprint 1 — 2026-10-23

- Rebuild Learning as a role-aware Advanced LMS workspace with persistent navigation and academic context filters.
- Add an academic overview with role-specific work queues, recent activity, syllabus coverage, resource and activity indicators.
- Preserve and integrate the existing Resource Library and Syllabus Coverage workspaces without duplicating records.
- Add organization LMS settings, teacher dashboard preferences, activity events and explicit LMS permissions.
- Reserve consistent navigation for the planned curriculum, lesson planning, activities, submissions, gradebook, portfolio, progress and reporting workspaces.
- Include LMS foundation data in organization backups and audit resource changes.

## Email Communication Sprint 1 — 2026-10-22

- Add an Email workspace inside the existing Communication Centre without changing the deferred WhatsApp implementation.
- Add authenticated sender and reply-to configuration, protected provider credentials, domain verification and daily/monthly safeguards.
- Add reusable CRUD email templates with HTML and plain-text variants for financial, academic, account and announcement messages.
- Add guardian and staff recipient preferences, opt-out controls, controlled test sending, delivery logs, failure visibility, retry actions and audit events.
- Keep outbound delivery locked until provider credentials and sender-domain verification are complete.

- Added HAZA‑SMS AI Assistant Sprint 1: a dashboard-wide contextual help drawer with active-module and campus awareness, role-sensitive AI guidance, English/Urdu support, module-specific suggested questions, permission-filtered navigation shortcuts, help-only safeguards and audited queries.

- Rebuilt Academic → Sections as the same structured register used by Classes / batches, with dedicated columns for section, grade level, class/batch, campus, enrollment/capacity, status and CRUD actions.

- Fixed the second Academic Sections data path: the `/api/academics` loader now joins grade levels exactly like the dashboard loader, preventing refreshed or API-loaded section cards from losing their grade names.

- Corrected Academic → Sections headings to include the full unique academic path—grade level, batch/class and section—so linked records display labels such as “Reception 1 – Starters”.

- Changed Academic → Sections card headings to the complete class/section label, for example “Reception 1 – Starters”, instead of showing only the section name.

- Fixed Academic → Sections so each section card shows its linked grade name, class, and campus, with a clear fallback for legacy classes that have no grade assigned.

- Persist the active dashboard module in the URL so saves, refreshes, campus changes and browser Back/Forward navigation return users to the module they were working in instead of Dashboard Home.
- Repair student document uploads with runtime-safe file validation, R2 and database error handling, visible in-dialog results, automatic return to the Documents tab and support for PDF, image, DOC and DOCX records up to 10 MB.
- Unified Overview, Guardians, Enrollment, Documents and Activity profile tabs on the dark dashboard palette, and automatically refresh the student directory on entry, focus, visibility return and every 15 seconds without requiring Ctrl+F5.
- Rebuilt student Create, View, Edit and Archive/Restore interactions as centered, accessible popup windows with internal scrolling, fixed controls and responsive mobile sizing.
- Reloaded the student directory from the uncached live API whenever the Students module opens, so dashboard snapshots cannot hide newly imported records.
- Refreshed the student directory and summary directly from the live API after a successful bulk import, preventing stale server-rendered records from remaining on screen.
- Accepted negative opening balances during student import as advance/credit amounts while continuing to require whole PKR values.
- Fixed student bulk import for school reports exported as HTML tables with a `.csv` filename, accepted `DD-MM-YYYY` dates, mapped legacy grade/batch titles to current classes, and allowed school-wide class definitions to import into the selected campus.

## Unreleased

- Rebuilt fee voucher creation around campus, grade/class and individual-student recipient modes with recipient review and campus-scoped validation.
- Improved the contextual dashboard assistant with cross-module intent detection, expanded quick navigation, and module-specific suggested questions after navigation.

- Replace student import/export with the approved 12-column register, including guardian, CNIC, batch, monthly-fee and balance fields.
- Add explicit View, Edit and safe Archive/Restore actions to the Student Directory and establish CRUD controls as the standard for all managed lists.
- Align the Students workspace with the full-width Dashboard and Admissions structure, remove internal phase labels and improve Admissions tab icon visibility.
- Prevent asynchronous dashboard forms from losing their form reference before reset, including direct messages and announcements.
- Repair school-managed account creation on Cloudflare by using its supported PBKDF2 iteration ceiling.
- Add categorized student, teacher, parent, staff, administrator and email account lists with search.
- Show default usernames and the required `username123` first-use credential rule to authorized administrators.
- Add edit, password-reset, enable, disable and access-removal actions while preserving official school records.
- Allow permission assignment changes on all roles except the protected Super Administrator role.
- Add a staff self-service dashboard with employee summary, personal attendance, leave, correction and communication access.
- Restrict staff attendance and leave data to the employee record linked to the signed-in account.

## 1.0.0 — 2026-09-29

- Certified HAZA-SMS for general availability after completing implementation Phases 0–20.
- Closed the phase-based implementation roadmap and established the post-GA operating model.
- Added a machine-readable certification manifest and automated release-certification gate.
- Centralized the runtime release identity and exposed the release channel through the health endpoint.
- Documented the exact certification boundary, recurring operational obligations and optional deferred OpenAI activation.

## 0.21.0 — 2026-09-29

- Completed school-managed accounts for students, parents, teachers, staff, accountants and administrators.
- Added username/password sign-in, lifecycle management, role rights and credential safety controls.

## 0.20.0 — 2026-09-29

- Added automated compliance evidence and executive risk reporting.
- Added governance controls and compliance-aware operational reporting.

## 0.19.0 — 2026-09-28

- Add seven tenant-scoped service-level objectives covering availability, request success, latency, backup readiness and recovery drills.
- Record compliance percentages, sample counts, target results and remaining error budgets in six-hour evaluation snapshots.
- Add deduplicated daily breach alerts for authorized monitoring users.
- Add continuity ownership for incident command, recovery, communications, data custody and executive approval with alternate assignees.
- Add configurable governance cycles, formal approval/action-required reviews and corrective-action records.
- Add audited objective configuration, CSV exports, print reporting and organization-backup coverage.
- Add Phase 19 migration, scoring, tenant-isolation, security-boundary and integration regression coverage.

## 0.18.0 — 2026-09-28

- Add four guided, non-destructive recovery drill templates for backup restore, deployment rollback, incident response and access continuity.
- Persist tenant-isolated drill policies, exercise schedules, checklist evidence, results, lessons and follow-up actions.
- Calculate exercise and overall recovery-readiness scores with missing, due and overdue status.
- Add configurable drill cycles and deduplicated in-app reminders for authorized operators.
- Add audited drill management, authorized CSV exports, print reports and organization-backup coverage.
- Add Phase 18 migration, tenant-isolation, safety-boundary, scoring and integration regression coverage.

## 0.17.0 — 2026-09-28

- Add tenant-scoped reliability scoring from service availability, incident response and measured request health.
- Calculate MTTA, MTTR, active priority incidents and daily availability trends across configurable 30–365 day periods.
- Add long-term daily performance aggregates while retaining detailed request samples for 30 days.
- Forecast D1 logical-data and tracked R2 storage growth, projected warning dates and operating-budget exhaustion dates.
- Compare recent and previous seven-day performance, rank slow endpoints and identify peak usage hours.
- Generate rules-based operational recommendations without sending private monitoring data to an external AI service.
- Add authorized CSV exports and print-ready PDF reporting from the Operations Command Centre.
- Add Phase 17 migration, tenant-isolation, forecasting, recommendation and integration regression coverage.

## 0.16.2 — 2026-09-15

- Add the floating, mobile-responsive HAZA School Assistant to the public landing page using the original school logo.
- Ground answers in the public school profile, campuses, curriculum, published news/events and public downloads without querying private dashboard records.
- Add English, Urdu and Roman Urdu assistance, suggested questions, microphone input and optional spoken answers.
- Add secure server-side OpenAI Responses API and recorded-audio transcription routes with same-origin checks, rate limits and bounded inputs.
- Fall back to verified school answers when an OpenAI credential or upstream service is unavailable.
- Add Phase 16A security, grounding, audio and integration regression coverage.

## 0.16.1 — 2026-09-15

- Complete Phase 15D with school-scoped D1 logical-data estimates, tracked R2 consumption, configurable operating budgets and capacity-warning incidents.
- Verify the latest backup against its stored R2 size and SHA-256 metadata, and record integrity state on new snapshots.
- Complete Phase 15E with end-to-end dashboard API samples, response status, average, p50, p95, failed-request and slow-module reporting.
- Add configurable capacity and slow-response thresholds plus filterable monitoring history.
- Add tenant-isolation, analytics and backup-integrity regression coverage.

## 0.16.0 — 2026-09-15

- Add configurable automated service checks at 5, 15, 30 or 60 minute intervals during active administrator sessions.
- Add one-to-three consecutive-failure thresholds to control alert sensitivity.
- Deliver tenant-scoped service and recovery alerts to authorized operators through the dashboard notification bell.
- Automatically open and recover platform incidents while preventing duplicate active alerts.
- Add automation policy persistence, audit history, backup coverage and operational documentation.

## 0.15.0 — 2026-09-15

- Add the protected Phase 15 Operations Command Centre with minute-by-minute refresh.
- Record operator-triggered application, D1 and R2 checks with response times.
- Add tenant-isolated incident creation, acknowledgement and resolution workflows.
- Automatically open a critical incident when a production service check is degraded.
- Add monitoring permissions, audit events, backup coverage and an operational response runbook.

## 0.14.4 — 2026-09-15

- Introduce one reusable purple authentication shell based on the approved sign-in design.
- Restyle plan selection, school registration, multi-school selection and subscription payment screens to match sign-in.
- Replace the legacy blue-and-white registration presentation with translucent purple controls, cards and responsive layouts.

## 0.14.3 — 2026-09-14

- Route “Register your school” to a dedicated plan-selection and registration page.
- Add a private seven-day demo workspace for new schools.
- Add monthly Rs. 5,000 and yearly Rs. 50,000 subscription plans.
- Block protected dashboards and APIs when a school has no active trial or approved subscription.
- Add manual bank, JazzCash and Easypaisa receipt upload with platform-administrator approval.
- Preserve existing schools with a grandfathered active legacy subscription.

## 0.14.2 — 2026-09-14

- Add a responsive branded email sign-in gateway based on the supplied visual reference.
- Preserve the original The Mentor School logo and clarify passwordless email authentication.
- Route new schools into the existing owner registration workflow after verified sign-in.
- Hide dashboard modules and home actions that are not available to the signed-in role.
- Add regression coverage for the authentication experience and role-filtered navigation.

## 0.14.1 — 2026-09-12

- Make strict TypeScript checking and linting release gates, and repair outstanding errors without disabling strict mode.
- Restore the academic-terms schema declaration to match the existing database migration.
- Bound health probes to five seconds, check database and storage independently, and retain partial results in the Release Control Centre.
- Handle timed-out, empty and invalid health responses with actionable messages.
- Expand organization snapshots to cover public content, promotion history, number sequences, bank accounts and permission links.
- Record snapshot scope, row counts and SHA-256 checksum, and verify stored size and checksum metadata before reporting completion.
- Add executable health and backup regression tests and a GitHub verification workflow.
- No database migration or changes to existing school data.

## 0.14.0 — Previous release

- Introduce Phase 14 Release Control Centre and rollout checklist.
- Improve public PDF thumbnail loading and scroll reveals.

### 2026-10-29 — WhatsApp existing-number signup and account diagnostics
- Added manager-only Embedded Signup launcher with approved Meta configuration.
- Added server-side transient code exchange, API account/expected-number checks,
  explicit webhook subscription and readback before saving identifiers.
- Added bound short-lived signup state, origin checks, rate limits and sanitized errors.
- Clarified legacy phone access verification does not verify incoming webhook setup.
- No unsolicited sends, number migration, runtime token replacement or new automation.
- Real owner onboarding and incoming/reply delivery remain live acceptance gates.

### 2026-10-29 — WhatsApp transport diagnostics

- Distinguish credential formatting, timeout, request construction, DNS, TLS and transport failures without exposing tokens or raw exceptions.
- Handle redirects manually and reject them without forwarding credentials.
- Preserve saved identifiers and avoid sends during account checks; real Meta connectivity still requires live verification.

## 2026-11-15 — Live Classes & Meetings
- Added a shared role-aware Live Classes workspace with colorful summaries, live search, dated class scheduling, selected-staff meetings, cancellation/completion and host access logs.
- Class visibility follows active enrollments and guardian academic consent; teaching assignments control hosts and teacher scheduling. Existing timetable management controls administrator scheduling.
- Added production Daily private-room integration with server-only school-scoped credentials, expiring meeting tokens and embedded video. Existing Meet, Zoom and Teams links work without provider API setup.
- Added migration 0099 and authorization/validation regression coverage. Link access remains separate from verified attendance. Embedded video requires a school-owned Daily connection and a two-device acceptance test.

## 2026-11-15 — Google Meet and school-specific Live Classes settings
- Defaulted new school setups to Google Meet meeting links, with no API key or card required; optional Zoom and Teams links can be enabled by each school.
- Added organization-isolated, audited Settings: provider allowlist/default, teacher scheduling, enable/disable, joining window, maximum scheduled duration, organizer email and participant instructions.
- Enforced school policies on the server and clarified external meeting host rights, provider limits and follow-up sessions. Added Google Meet link-creation shortcut and setup guidance.
- Removed Mentor School’s Daily runtime connection and disabled new Daily scheduling. Added migration 0100 and settings boundary tests.

## 2026-11-16 — Individual live lessons and one-day subject coverage
- Added whole-class or one-student audiences, a scoped searchable student picker and one-day All subjects sessions.
- Restricted individual lesson visibility and joining to its selected student/family, host and administrators; classmates and unrelated teachers cannot access it.
- Allowed school administrators to appoint an active host without changing permanent teaching assignments, retaining teacher scheduling restrictions.
- Clarified one-or-more staff invitations, added grade labels to class choices and refined overlap checks for individual audiences. Added migration 0101 and privacy/validation tests.

## 2026-11-16 — Editable sessions and optional school-owned Daily accounts
- Added Edit dialogs for scheduled classes and staff meetings, including rescheduling incorrectly dated sessions and correcting individual student/staff audiences.
- Preserved session IDs, access history and before/after revisions; added conflict checks, authorization, optimistic locking and atomic invitation replacement.
- Restored Daily as an optional school-specific provider with encrypted API-key storage, explicit connection testing, disconnect/replacement controls, private rooms and server-derived expiring tokens.
- Kept Mentor School on Google Meet with Daily disconnected. Added migration 0102, secure credential root secret and provider-mocked regression tests.
