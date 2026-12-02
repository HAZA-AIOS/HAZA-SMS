# WhatsApp request-only communication

Confirmed by the school owner on 28 October 2026: do not automatically send fee vouchers, payment receipts, homework, results or attendance information unless someone requests it. Do not enable event-triggered sends, periodic reminders or bulk dispatch as part of connection troubleshooting.

The financial and academic workflows retain manual sending. Previewing or queueing an event is not authorization to dispatch it. The general-enquiry reply service described below never returns private school records. A request about one category is not blanket permission for future unsolicited notifications.

## General enquiries

Communication → WhatsApp → General enquiries stores school-approved public answers for monthly tuition, admission fees, annual funds, courses/classes, the admission process, timings and office contact/location. Amounts are not copied from private fee records or invented. Blank answers direct the enquirer to the school office. Replies use saved text without calling an AI provider.

An empty form is pre-filled with editable draft answers from the public school profile. The Mentor School suggestions reuse its existing published school-model information, with seasonal timing and availability caveats. Unknown monetary charges direct the enquirer to admissions; historical average fees are not treated as a current tariff. Suggestions are labelled as drafts and are not persisted or activated merely by opening the page. Saved nonempty answers are preserved. An authorized manager reviews and explicitly saves the answers.

The service is disabled by default. Enabling requires organization-wide WhatsApp management permission, a verified connection, protected credentials, at least one approved public answer, and an explicit settings save. It handles new signed text and supported media-message webhooks after the settings were saved. Status events, unauthenticated requests, expired messages and messages from other organizations do not trigger replies. Every reply goes only to the sender of that incoming message. No timers, campaigns or automatic reminder dispatcher are enabled.

Numeric menu choices and English, Urdu and Roman Urdu topic keywords select the approved answer. Greetings (including Hi, Hello, Assalamualaikum and A-O-A) retain the information menu. Homework/assignment submissions and image, document, video, audio or sticker messages receive a brief receipt without the menu or a bot pause. Explicit information questions in captions still select approved public answers; private-record questions go to staff. STAFF, unknown enquiries and requests about private records pause the bot for staff handling. STOP pauses automatic replies; START resumes. The service caps replies at five per number per five minutes. The school should publish a clear office contact in its approved answers as a human escalation path.

Each incoming message can cause at most one send attempt. An uncertain network outcome is retained for staff review and is not retried automatically. Webhook redelivery does not duplicate the inbox unread count, inbound entry or reply. Replies and delivery statuses appear in the existing inbox/message log. Live acceptance requires a real incoming enquiry after connection verification, content approval and activation; isolated execution tests do not prove that Meta has delivered a live message.

Current verification requirements: validate the saved Meta connection, reconcile actual template approvals, verify signed webhooks and inbound messages, then test a requested reply with an identified recipient. Protected credentials being configured does not prove these checks have passed. Do not send a test to guardians or staff without a specifically requested recipient and purpose.

## Academic preview repair

The result preview used `assessments.name`, but the actual column is `assessments.title`. This caused the Academic alerts endpoint to fail and the client to show a JSON parsing error. The query now uses the actual column. An execution test applies the real schema, reads a fictional published result and verifies that previewing does not create a queue entry or message log.

## Embedded Signup and API account checks (2026-10-29)

Approved public Meta identifiers: app `1770908334199526`, configuration
`2511852929304574`. Meta connection now offers an organization-manager-only
existing Business app signup launcher. SDK is loaded only after Prepare is clicked;
Connect opens the Meta popup synchronously from a user gesture. Meta-origin session
messages and the authorization-code callback can arrive in either order.

The server exchanges the code transiently, discovers the exact expected phone,
then verifies the ongoing protected runtime token has API access to that account.
It subscribes HAZA and reads the subscription back before saving identifiers with
an optimistic connection revision check. Existing runtime secrets are not replaced.
If onboarding grants access only to the transient token, ongoing credential setup
still requires the authorized system user to have access; the connection is not
silently switched to an unusable token. No token is stored in school records.

This integration does not establish Meta Tech Provider/coexistence eligibility.
Meta domain/login settings and eligible existing Business app onboarding must be
accepted in the actual owner's browser. The template configuration alone does not
establish that eligibility. Cancel any flow asking to delete/migrate the phone app.
No number migration or Cloud API registration is performed by this endpoint.

GET prepare is organization-wide/manager scoped, private no-store. POST requires
same Origin, rate limiting and manager scope. Signup state is HMAC-signed, bound to
user, organization and origin, expires in ten minutes. OAuth code is single-use at
Meta, kept only in memory and never logged. Raw Graph errors are not returned.
Read-only Check validates API account/phone membership and app subscription;
Subscribe is explicit, sends no messages, verifies expected number first. A callback
sample, readable phone ID or subscription success never claims real delivery.

Live acceptance pending: owner launches Prepare → Connect; complete the supported
existing Business app flow, then send a fresh incoming enquiry from another number
and confirm inbox + outbound delivery. Current inbox history is not imported by
this implementation. Historical replay remains subject to the existing fresh-event
and saved-enquiry activation gates.

## 30 October 2026 — Submission receipt routing

Submission receipts confirm receipt only, not grading, review or acceptance. Captions are classified as text without downloading media. Existing signature, organization, activation, freshness, STOP/START, handover, duplicate-claim and five-per-five-minute safeguards apply equally to receipts. No proactive sends or Meta setup changes.

## 30 October 2026 — Menu and approved fee update (supersedes receipt-only presentation)

The owner requested the menu with every automatic reply, including homework/media receipts, unknown enquiries, STAFF and STOP confirmations. Responses append it once. Paused senders still receive no further automatic replies until START; the menu explains this. Photos still receive a receipt as their main answer.

Approved live answers: monthly tuition PKR 2,500; admission fee PKR 2,000; annual funds PKR 5,000. Saved through the existing organization-manager settings form, preserving other topics and activation. Full school address and the existing public landing-page Google Maps coordinates (30.1125978, 72.5228161) are included in the contact/location answer. Map/directions keywords select this answer. The link opens Google Maps; no separate location message or media download is sent.

## 30 October 2026 — Parent concerns and interim homework app

Rule-based text/caption classification now handles English, Roman Urdu and Urdu complaint phrases before FAQ selection and media receipts. Categories: learning, staff conduct, fees, transport, facilities, general concern and child safety. Ordinary concerns raise inbox priority to high; safety terms raise it to urgent. Triage is unverified, preserves staff assignment, never lowers an urgent priority, adds one system note per inbound ID, and reopens the thread for staff review. It still flags fresh concerns when the sender is paused or the reply limit is reached. It does not send notifications to the principal or assert anyone has read the complaint. Staff must monitor the existing inbox. Media without a caption cannot be interpreted as a complaint; audio is not transcribed.

Complaints receive an empathetic acknowledgement in matched English, Roman Urdu or Urdu, conditionally requesting child name/class/details, then pause automatic replies. Child-safety acknowledgements include conditional immediate-danger guidance without judging allegations. STOP, START, rate limits and existing webhook verification still apply.

Homework enquiries (menu 8) direct parents to the school mobile app they already use, without inventing its name, link or credentials. Explicit submissions and captioned homework attachments retain receipt handling. Login problems ask parents not to share passwords and hand over to staff. Leave/illness messages acknowledge receipt without approving leave or modifying attendance. Menu 9 invites concerns. Thanks receives a brief response. All replies include the menu.

## Controlled financial delivery test

Test messaging supports approved fee_voucher and payment_receipt templates with fixed demo-only references, student labels and PKR 10 amounts. Staff consent must explicitly mention tests; confirmation is required. No invoices, payments or queue entries are written. A unique attempt reserves the outbound log and rejects duplicate attempts. Unknown variable templates are rejected. Meta approval does not prove delivery; billing eligibility can fail after initial acceptance. On 30 October, the basic test final status was failed (Business eligibility payment issue); Meta overview reported Missing valid payment method. Do not retry sends until billing is resolved.
