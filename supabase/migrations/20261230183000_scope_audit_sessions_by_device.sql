-- Scope active inventory audit sessions per device/phone.
-- When multiple concurrent active audit sessions exist, each phone only sees
-- and enters its own session (identified by persistent client device_id).
-- Legacy active sessions with device_id IS NULL and completed sessions remain accessible.

ALTER TABLE public.audit_sessions
  ADD COLUMN IF NOT EXISTS device_id text,
  ADD COLUMN IF NOT EXISTS device_label text;

CREATE INDEX IF NOT EXISTS idx_audit_sessions_company_active_device
  ON public.audit_sessions USING btree (company_id, device_id)
  WHERE (status = 'active'::text AND device_id IS NOT NULL);
