# Badge component registration

`app/ui/BadgeAchievementCard.tsx` is the registered presentation component for Sprint 19 awards. It uses existing LMS panel surfaces and form controls, a distinct symbol/name/status, earned date, and a text explanation. Locked and invalidated awards are labelled rather than shown as earned. No public credentials, certificates, ranking or claims of Open Badges compliance.

`app/BadgeAchievementsPanel.tsx` composes the registered card into the Learning workspace. Scope follows current enrollment and assigned teaching. Opening the workspace reads status; Check earned badges makes an authenticated, same-origin reconciliation request. Organization reviewers can permanently revoke an award with a recorded reason.
