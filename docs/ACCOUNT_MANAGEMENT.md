# Account Management

HAZA-SMS supports two secure sign-in paths:

- **School-managed accounts** for students, guardians, staff and administrators. The school creates these accounts from Access Control and links each account to an existing official record.
- **Verified email accounts** for school owners and invited adults who prefer the existing email verification flow.

## Administrator workflow

1. Create the student, guardian or staff record first.
2. Open **Access Control → Accounts**.
3. Select the account type and linked record, then assign the role and campus scope.
4. Give the user the school code and default username. The first-use password is the normalized username followed by `123`.
5. The user signs in at `/login` and must replace the temporary password before opening the dashboard.

Administrators can filter accounts by student, teacher, parent, staff, administrator or verified-email user. Every account row includes controls to edit its username/role/campus, reset its password, enable or disable access, and remove dashboard access. Removing access preserves the official student, guardian or staff record.

Roles and their permission assignments are editable from **Access Control → Roles**. The Super Administrator role is protected from modification, system roles cannot be deleted, and a custom role cannot be deleted while users are assigned to it.

## Security model

- Usernames are unique within a school, not globally.
- First-use and reset passwords follow the school rule `username123`, are derived with PBKDF2-SHA-256, a per-account random salt and the Cloudflare-supported 100,000-iteration limit. Plain-text passwords are never stored.
- Session tokens are random, stored only as SHA-256 hashes and delivered in secure, HTTP-only, same-site cookies.
- Five failed password attempts trigger a 15-minute lockout.
- Every account creation, login, password change/reset, suspension and reactivation is audited.
- Managed accounts belong to one tenant and cannot switch organizations.
- Student, guardian and staff self-service authorization uses explicit database links rather than requiring an email address.
- Staff accounts receive a role-focused home dashboard and can see only their linked employee profile, personal attendance, leave and correction records. Administrative staff directories and payroll controls remain hidden unless separately authorized.
- Role and campus permissions continue to be checked on protected server endpoints.

## Recovery

If a user forgets a password, an authorized principal or school administrator selects the key icon in the account list. The password is reset to `username123`, old sessions are revoked, and the user must change it at the next sign-in.

The pause/play icons disable or enable login without changing official records. The delete icon removes dashboard access and role assignments only; the linked school record and audit evidence remain intact.
