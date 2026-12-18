-- One login per app: the customer app and the partner app each keep their own "one device" counter, so the same
-- phone can stay logged into both apps. token_version still logs out everywhere (password change, role change...).
ALTER TABLE users ADD COLUMN IF NOT EXISTS device_versions jsonb NOT NULL DEFAULT '{}'::jsonb;
