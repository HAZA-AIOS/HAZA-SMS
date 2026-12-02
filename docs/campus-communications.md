# Campus communications

## Scope
- The campus comes from the authenticated workspace and active campus membership, never from a submitted recipient or campus ID.
- A standalone campus administrator can configure only the campus assigned to that administrator. The same rule works for any active campus, including sub-campuses. Personal student, parent, teacher and staff portals have no provider settings.
- Organization administrators select the campus before configuring its connections. The existing school-wide tools remain available to organization administrators in Main or All campuses; branches do not inherit those credentials.
- Campus sender keys and webhook credentials are not returned to the browser. Encryption uses randomized AES-GCM and binds the ciphertext to the organization, campus and channel. If the runtime key or credential is invalid, sends fail closed. Do not change the runtime encryption key without a credential migration plan.
- A test can produce a real provider message. Use an approved test address or number only; never send to a student or family just to test the connection.

## Operator checks
1. Pick the campus, open **Communication**, and check the campus shown above the channel tabs.
2. Enter only credentials provisioned for that campus directly in the corresponding sender form. Do not send API keys, access tokens or webhook secrets in chat.
3. Verify the connection through the provider without changing another campus’s configuration. After verification, use the channel’s controlled test on an authorized test contact.
4. When using webhooks, configure the callback URL shown for the selected campus, and use that campus’s verification/signing secrets.
5. Switch to a second campus and verify that it does not display the first campus’s sender, recipients’ provider records, or delivery history.

## Provider documentation
- [Resend API key permissions](https://resend.com/changelog/new-api-key-permissions)
- [Resend domain verification](https://resend.com/docs/dashboard/domains/introduction)
- [Meta WhatsApp Business Platform](https://developers.facebook.com/documentation/business-messaging/whatsapp/overview)

## Channel capabilities
- **Campus Email (Resend):** Save the sender and encrypted sending key, verify the domain (a Full Access key may be supplied for that verification only, without storing it), record verified recipient preferences, and optionally enable new fee-voucher, approved-payslip, or published-assignment email. A test can go to the signed-in administrator’s real email or a staff profile in the same campus with explicitly recorded test consent. Main Campus must disable a matching legacy automatic email rule before enabling the replacement rule.
- **Campus WhatsApp (Meta):** Save and verify the campus sender, record contact consent, and send provider-approved static utility templates. Delivery status can be updated through the campus’s signed webhook. Campus WhatsApp does not currently include the legacy automatic fee/attendance workflow or two-way inbox.
- An unconfigured sender fails closed. No campus is silently sent through the existing school sender, and an unconfigured branch cannot send access-invitation email through Main Campus.
