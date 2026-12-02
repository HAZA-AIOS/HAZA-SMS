# School transactional email automation

## Domain and inbound mail

Resend authenticates outgoing `notifications@thementorschools.com` messages.
Replies go to `info@thementorschools.com`. Existing ImprovMX MX records and root SPF,
Brevo records, DMARC and site records are preserved. Resend receiving stays off.
The existing `info` → Gmail forwarding is independent of this feature.

## Protected configuration

- `EMAIL_API_KEY`: optional legacy runtime credential. Administrators can instead paste the dedicated sending-only key under Communication → Email → Sender setup → Protected Resend API key.
- `EMAIL_CREDENTIAL_ENCRYPTION_KEY`: a dedicated 32-byte base64 AES-256-GCM wrapping key in protected runtime configuration. Do not rotate it without re-encrypting saved credentials.
- `EMAIL_SENDER_DOMAIN`: provider-verified sender domain, set by the platform administrator.
- `EMAIL_SENDER_ORGANIZATION_ID`: exact school owning that domain. The global key cannot send for other registered schools.
- `EMAIL_WEBHOOK_SECRET`: Resend/Svix signing secret for `/api/communications/email/webhook`.

A sending-only key cannot list provider domains. Sender verification in the app checks
the runtime attestation established after live Resend verification; actual acceptance
is verified by a controlled connection test. Provider credentials entered in the dashboard are stored in D1 as AES-256-GCM ciphertext with a fresh 96-bit nonce and school-specific authenticated context. The wrapping key stays only in runtime secrets. Credentials are never returned by application endpoints, audit records or the browser after saving. A copied or corrupted ciphertext fails closed. The administrator may replace a key, but cannot reveal a saved key. Secrets need a saved-version deployment to become effective.

## Operations and timing

Communication → Email → Automatic emails has per-school rules for:

- Fee vouchers: new invoices, immediately or on due date at 09:00 Pakistan time.
- Payslips: approval, never draft generation; immediately or on pay date at 09:00 Pakistan time.
- Assignments/homework: published non-template records, held until available-from and
  assigned-on. Explicit student/section/class targets take precedence over fallback class.

Enable official recipient preferences first. Financial guardians must also have
`receives_financial`; academic guardians must have `receives_academic` and active
matching enrollment. Staff receive their own payslip; subject teachers must have a
matching active allocation. Students receive class work through the school portal;
email recipients in the current schema are guardians and staff.

Rules start disabled and activation records a timestamp. Historical demo and school
records are not backfilled. Templates can be edited and disabled in the existing register.
Messages contain sign-in notifications, not public document attachments, salary amounts
or unauthenticated financial links. The role-authorized portal provides printing.

Successful fee/payroll/assignment transactions run a bounded background pass using
Worker waitUntil. The original school transaction does not wait for email delivery.
Pending source events are discovered durably, so an interrupted background pass can
be recovered by the next pass. New scheduled/retry work also requires the unattended
processor below. Opening the dashboard is not a scheduler.

## Unattended processor

The Site-hosted MCP tools require school-wide email.manage AND email.send on every
call. `school_email_queue_status` returns counts/readiness only;
`process_school_email_queue` collects and dispatches due records for the authenticated
administrator's school. No public service token or unauthenticated queue endpoint exists.

After publishing the mcp capability, connect the provisioned Site plugin, exercise both
tools through that connection, and then attach an hourly Asia/Karachi Sites cloud task.
Do not call a saved schedule production-ready before its authenticated writer has been
verified. Hourly processing means date-scheduled delivery/retries may be up to one hour
late; immediate sends also run on the triggering transaction. If the owner belongs to
multiple schools, a supported unambiguous school context must be established rather
than bypassing membership checks.

## Delivery safety

- Unique school/event/source/recipient jobs; persisted rendered bodies.
- Per-school lease; atomic per-job claims; batches bounded to 20 sends/pass.
- Same Resend idempotency key across retries. Ambiguous deliveries stop for review
  after 23 hours (inside the provider's 24-hour idempotency lifetime).
- Opt-outs, active relationships, current source publication/approval and disabled
  rules/templates are checked before dispatch. Postponed assignments stay held.
- Daily/monthly caps use Pakistan dates; provider limits still apply.
- HMAC-SHA256 webhook verification of raw bytes, five-minute clock tolerance,
  deduplicated events, irreversible bounce/complaint suppression, tenant-isolated backup.
- A delayed/failed delivery event is recorded without blindly re-sending an accepted email.

## Acceptance

Run focused email tests, the full regression suite, typecheck and verified build.
Publish the additive 0096 and 0097 migrations. The wrapping key must be deployed before dashboard key entry is available. Saving a school API key through the dashboard takes effect without a further deployment and resets sender verification. Confirm live sender verification; create the
restricted credential and signed webhook; deploy secrets; send a connection test to
the signed-in administrator and verify provider acceptance plus inbox arrival.
Enable rules only after confirming recipient preferences. Verify the background
connection and saved cadence. Do not mark unknown delivery, webhook or scheduling
checks as passed. WhatsApp remains unchanged.
