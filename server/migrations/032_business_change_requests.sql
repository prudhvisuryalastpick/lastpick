-- Partner shop details are locked after registration (customers trust them). A partner asks for a change here;
-- the LastPick team checks it (video KYC where needed), changes the details in the admin panel and closes the request.
CREATE TABLE IF NOT EXISTS business_change_requests (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id) ON DELETE CASCADE,
  field       text NOT NULL CHECK (field IN ('name', 'phone', 'address', 'area', 'other')),
  details     text NOT NULL,
  reason      text NOT NULL DEFAULT '',
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'rejected')),
  note        text NOT NULL DEFAULT '',
  decided_by  uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  decided_at  timestamptz
);
CREATE INDEX IF NOT EXISTS business_change_requests_open_idx ON business_change_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS business_change_requests_biz_idx ON business_change_requests (business_id, created_at DESC);
