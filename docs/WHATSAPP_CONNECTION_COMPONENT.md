# WhatsApp connection component

Registered component: `WhatsAppOnboardingPanel`, used inside Meta connection.
Uses the existing WhatsApp card, form, button, security-note and status styles.
Organization-wide WhatsApp managers only. Explicit Prepare action loads Meta SDK;
Connect action launches existing Business app onboarding. Account check is read-only;
Subscribe explicitly subscribes HAZA after API account/number matching.
Never sends messages, activates financial/academic rules, or requests migration.
Progress distinguishes API verification, account subscription and real inbound verification.
Error messages omit credentials and raw OAuth responses. Retain the current connection
unless server verification of the expected school number and ongoing token succeeds.
