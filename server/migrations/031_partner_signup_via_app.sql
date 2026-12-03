-- Partners who registered in the Partner app on Google Play: the app takes no payments, so the LastPick team
-- contacts them to complete registration (verification and plan). Shown in the admin panel as "Registered in app".
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS via_app boolean NOT NULL DEFAULT false;
