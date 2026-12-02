# HAZA-SMS Email Communication Sprint 1

Transactional email is available under **Dashboard → Communication → Email**. WhatsApp remains unchanged and may be activated later.

## Activation

1. Verify `thementorschools.com` in the configured Resend account.
2. Add the provider-supplied SPF and DKIM DNS records. Do not replace the existing inbound MX records for `info@thementorschools.com`.
3. Paste the provider key into **Sender setup → Protected Resend API key** after protected encrypted storage has been enabled. The legacy `EMAIL_API_KEY` runtime secret also remains supported.
4. Save `دی منٹور سکول` as sender name, `notifications@thementorschools.com` as sender and `info@thementorschools.com` as Reply-To.
5. Select **Verify sender domain**, enable one controlled recipient and send the connection-test template.

## Controls

- Provider keys entered by an administrator are encrypted in D1 with a separate runtime wrapping secret; plaintext credentials never enter browser responses or audit logs.
- Sending requires `email.send`; configuration and template/recipient changes require `email.manage`.
- Every query is tenant-scoped and sending is blocked until domain verification succeeds.
- Disabled, bounced and complained recipients are excluded.
- Daily and monthly limits prevent accidental high-volume sends.
- Attempts, failures and administrative actions are retained for audit.

## Subsequent implementation

See [Email production automation](EMAIL_PRODUCTION_AUTOMATION.md) for the additive queue, rules, school-scoped sender configuration, signed delivery webhooks and authenticated background processor. Live credential, delivery and schedule acceptance are tracked separately.

## Originally deferred from Sprint 1

- Automatic event-driven vouchers, receipts, results, attendance and homework email.
- Delivery, bounce and complaint webhooks with automatic suppression.
- Bulk scheduling, secure document links, analytics and channel fallback rules.
- Two-way shared email inbox and staff assignment.
