# Live Classes & Meetings — school configuration

Updated 15 November 2026. Google Meet meeting links are the default for new schools. Each school has separate configuration keyed by its authenticated organization ID. No provider API key, Google OAuth connection or payment card is required for this workflow.

## School settings

Live Classes → Settings is available only to organization-wide administrators with `settings.edit`; personal student/parent accounts cannot access it. Administrators choose enabled/disabled service, allowed link providers (Google Meet, Zoom, Microsoft Teams), default provider, teacher scheduling permission, join-early window (0–60 minutes), maximum scheduled duration (5–480 minutes), optional organizer contact email and joining instructions. Saves are audited and cannot target another organization through a submitted ID. Missing settings use Google Meet only, teacher scheduling enabled, 15-minute join window and 60-minute maximum duration. Invalid stored settings fail closed.

Provider changes apply to new sessions. Existing links remain in their historical records. Disabling the whole module stops scheduling and new join-link requests. It cannot terminate a call already open at an external provider. Duration is a scheduling limit, not an upgrade to the provider’s actual plan limits.

## Google Meet workflow

Teachers use their Google accounts at https://meet.google.com/ → New meeting → Create a meeting for later. They paste the link when scheduling a class in HAZA-SMS. The Google account that created the link controls admission and host rights; assigning a HAZA-SMS host does not transfer Google permissions. Use a separate link per class/staff meeting. The organizer email setting is for staff reference; it does not sign into Google or create invitations.

Classes require matching active host teaching assignments and year/class/section/subject. Students see active enrolled classes; parents require academic consent and review schedules without requesting join links. Administrators can create selected-staff meetings with active campus employees. Teachers can schedule only assigned classes when school policy permits. Existing timetable management rights govern administrative scheduling; dated live sessions do not alter the recurring timetable.

Joining opens the provider’s website or mobile app. Teachers should use provider admission controls. HAZA-SMS controls schedule visibility and join-link issuance, but a copied external link is governed by Google/Zoom/Teams. A class longer than the free provider limit requires a fresh link and a follow-up HAZA-SMS session. No automatic Google event/link creation, email invitations, recordings or verified attendance are claimed. Access logs record join-link requests, not actual attendance/duration; official daily attendance remains separate.

## Pricing and previous integration

Google Meet free group calls: 100 participants, 60 minutes. Zoom Basic: 100 participants, 40 minutes. Teams Free: 100 participants, 60 minutes. Provider policies may change; review current plans before a large class.

Mentor School selected Google Meet and declined Daily billing. Its default remains Google Meet and it has no connected Daily key. Daily remains an optional self-service provider for schools that choose to connect their own accounts. No subscription or card is added by HAZA-SMS.

Official references:
- https://support.google.com/meet/answer/9302870
- https://workspace.google.com/products/meet/
- https://www.zoom.com/en/products/virtual-meetings/
- https://www.microsoft.com/en-us/microsoft-teams/free-video-conferencing

## Verification

Automated route/schema tests cover school settings authorization and isolation, forged organization IDs, audits, disabled scheduling/joining, provider allowlists and mismatches, validation, active enrollments, parent academic consent, invited staff, CSRF origin, closed sessions and access logs. Two-device media remains a school acceptance test using the selected provider.

## Individual sessions — 16 November 2026

Class sessions can target either the whole class/section or one active enrolled student. The student picker searches metadata only within the authorized campus/year/class/section, with 25-result pages. Individual sessions are visible only to the selected student, that student’s academically authorized parent, the active host and authorized administrators. Classmates, other families and non-host teachers cannot obtain the session or its join link.

Choose a single subject or All subjects · one day. All-subject sessions must stay within one Pakistan calendar day and the school’s configured duration limit. This represents coverage for one dated session; it does not promise an uninterrupted all-day call. For multiple lessons, schedule separate sessions with suitable provider links.

School administrators may appoint an active staff member to a live session without adding or altering permanent teaching assignments. Teachers scheduling their own sessions remain bound to their existing class/section/year assignments; an all-subject session requires assignment in that class. One-to-one staff meetings use the existing selected-staff invitation list; select just one employee or several.

Conflict checks account for individual audiences: different hosts can teach different individual students concurrently, but a host, the same student, or an overlapping whole-class audience cannot be double-booked. Existing whole-class sessions remain unchanged.

## Scheduled-session editing

Authorized administrators and assigned hosts can open Edit from session cards. The edit dialog loads the complete existing setup: title, agenda, campus, host, date/time, provider/link, academic scope, individual student or selected staff. Dates use Pakistan time. A wrongly dated scheduled session can be moved to a future start time; completed/cancelled records remain protected. Teacher changes still require their own host identity and teaching scope; an appointed staff host may edit their own staff meeting without gaining class scheduling rights.

Save revalidates active records, school policies, campus/year/class relationships, individual enrollments, provider allowlists and overlaps while excluding the edited session itself. Optimistic revision tokens reject stale submissions. Updates and replacement invitations are guarded by a unique revision token in a transactional D1 batch. Before/after revision snapshots, audit attribution and existing access logs are retained under the same session ID. Cancelling the dialog performs no mutation. A changed external link/audience must also be secured at its provider; HAZA-SMS cannot revoke a copied Google/Zoom/Teams URL.

## Optional Daily connection for every school

Live Classes → Settings now includes Daily in the provider choices and a dedicated connection panel with Save/Replace API key, Test Daily connection and Disconnect Daily. Defaults stay Google Meet. Connecting a key does not automatically enable Daily, change the default provider, buy a plan or start a call. Daily billing and permissions belong to each school’s own provider account. Enable Daily in allowed providers after configuring it.

Credentials use AES-256-GCM with random per-save nonces and authenticated organization-bound context. The platform stores only the root `LIVE_CLASSES_ENCRYPTION_KEY` as a production secret. Each school’s key is encrypted in its own database record, never returned to browser responses or stored in settings JSON/audit metadata. There is no global Daily account-key fallback. Settings and connection operations require school-wide settings rights and same-origin requests. Connection tests are explicit read-only API requests and report sanitized errors, including billing restrictions. Replacing/disconnecting keys is blocked while upcoming Daily sessions exist; unjoined sessions can be cancelled without a working provider connection.

Daily rooms are private and bounded to the school’s join window and session end. Tokens are generated server-side for the authenticated account, room, role and expiry. Participant recordings are disabled in the integration. Editing rotates the room name and expires previously accessed rooms so old tokens cannot authorize a revised audience. Joining rechecks current session status/revision before releasing a link. Provider-confirmed attendance and recordings remain outside this release.

Provider documentation checked: https://docs.daily.co/reference/rest-api/rooms/update-room and https://docs.daily.co/reference/rest-api/rooms/list-rooms . Automated tests use mock provider responses; a real Daily two-device call requires a school-supplied key and provider-enabled account.
