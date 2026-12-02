-- Record a visitor starting a form (first field focus) so form abandonment can be
-- measured and scored separately from form submission. PostgreSQL enum changes
-- are intentionally idempotent for safe production deployment.
DO $$
BEGIN
  ALTER TYPE public."EventType" ADD VALUE 'form_start';
EXCEPTION
  WHEN duplicate_object THEN NULL;
END
$$;
