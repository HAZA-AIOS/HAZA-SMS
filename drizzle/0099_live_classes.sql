CREATE TABLE live_sessions (
 id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES organizations(id), campus_id TEXT NOT NULL REFERENCES campuses(id),
 title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL CHECK(kind IN ('class','staff')), host_staff_id TEXT NOT NULL REFERENCES staff(id), created_by TEXT NOT NULL REFERENCES users(id),
 academic_year_id TEXT, class_id TEXT, section_id TEXT, subject_id TEXT, starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL,
 provider TEXT NOT NULL CHECK(provider IN ('daily','external')), external_url TEXT, room_name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','completed','cancelled')),
 created_at INTEGER NOT NULL DEFAULT (unixepoch()*1000), updated_at INTEGER NOT NULL DEFAULT (unixepoch()*1000)
);
CREATE INDEX live_sessions_scope ON live_sessions(organization_id,campus_id,starts_at);
CREATE TABLE live_session_invitees (session_id TEXT NOT NULL REFERENCES live_sessions(id), staff_id TEXT NOT NULL REFERENCES staff(id), PRIMARY KEY(session_id,staff_id));
CREATE TABLE live_session_access (id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL, session_id TEXT NOT NULL REFERENCES live_sessions(id), user_id TEXT NOT NULL REFERENCES users(id), accessed_at INTEGER NOT NULL DEFAULT (unixepoch()*1000));
CREATE INDEX live_session_access_session ON live_session_access(organization_id,session_id,accessed_at);
