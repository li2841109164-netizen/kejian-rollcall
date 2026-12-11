CREATE TABLE teachers (
 id TEXT PRIMARY KEY,
 username TEXT NOT NULL,
 handle TEXT NOT NULL UNIQUE,
 name TEXT NOT NULL DEFAULT '',
 salt TEXT NOT NULL,
 verifier TEXT NOT NULL,
 recovery TEXT NOT NULL,
 generation INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE TABLE sessions (
 digest TEXT PRIMARY KEY,
 teacher TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
 generation INTEGER NOT NULL,
 expires INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX session_expiry ON sessions(expires);
--> statement-breakpoint
CREATE TABLE histories (
 teacher TEXT PRIMARY KEY REFERENCES teachers(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL,
 digest TEXT NOT NULL,
 payload BLOB NOT NULL
);
--> statement-breakpoint
CREATE TABLE auth_limits (bucket TEXT PRIMARY KEY, hits INTEGER NOT NULL, until_ts INTEGER NOT NULL);
