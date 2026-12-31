-- Sign in with Google (31 Dec 2026): the Google account's id ("sub"), kept so the same Google account always opens
-- the same LastPick account (even if its e-mail changes). Accounts made this way have no password.
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub text;
CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub_idx ON users (google_sub) WHERE google_sub IS NOT NULL;
