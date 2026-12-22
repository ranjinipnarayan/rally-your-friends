-- Refuse to orphan account-owned plans. Delete their content explicitly first.
ALTER TABLE public.rallies DROP CONSTRAINT rallies_user_id_fkey,
  ADD CONSTRAINT rallies_user_id_fkey FOREIGN KEY (user_id)
    REFERENCES auth.users(id) ON DELETE RESTRICT;

-- Keep only irreversible lookup digests for the temporary "deleted" page.
UPDATE public.deleted_rallies SET
  invite_token = encode(sha256(convert_to(invite_token, 'UTF8')), 'hex'),
  creator_token = encode(sha256(convert_to(creator_token, 'UTF8')), 'hex');

CREATE FUNCTION private.digest_deleted_links() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  NEW.invite_token := encode(sha256(convert_to(NEW.invite_token, 'UTF8')), 'hex');
  NEW.creator_token := encode(sha256(convert_to(NEW.creator_token, 'UTF8')), 'hex');
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.digest_deleted_links() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER digest_deleted_links BEFORE INSERT ON public.deleted_rallies
FOR EACH ROW EXECUTE FUNCTION private.digest_deleted_links();
CREATE INDEX deleted_rallies_expiry ON public.deleted_rallies(deleted_at);

CREATE TABLE private.request_windows (
  bucket text NOT NULL, subject text NOT NULL, starts timestamptz NOT NULL,
  hits integer NOT NULL, PRIMARY KEY (bucket, subject, starts)
);
CREATE INDEX request_windows_expiry ON private.request_windows(starts);
ALTER TABLE private.request_windows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.request_windows FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON private.request_windows TO service_role;

CREATE FUNCTION private.cleanup_rally_data() RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  DELETE FROM public.deleted_rallies WHERE deleted_at <= now() - interval '30 days';
  DELETE FROM private.request_windows WHERE starts < now() - interval '2 hours';
END $$;
REVOKE ALL ON FUNCTION private.cleanup_rally_data() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.cleanup_rally_data() TO service_role;
SELECT private.cleanup_rally_data();

CREATE FUNCTION public.reserve_rally_request(p_bucket text, p_subject text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  ceiling integer := CASE p_bucket WHEN 'guest' THEN 10 WHEN 'account' THEN 30
    WHEN 'reply' THEN 60 WHEN 'places' THEN 60 WHEN 'email' THEN 20
    WHEN 'image' THEN 120 WHEN 'read' THEN 600 END;
  window_start timestamptz := date_trunc('hour', now(), 'UTC');
  used integer;
BEGIN
  IF ceiling IS NULL OR p_subject IS NULL OR p_subject !~ '^[a-f0-9]{64}$' THEN
    RETURN false;
  END IF;
  INSERT INTO private.request_windows AS w VALUES (p_bucket, p_subject, window_start, 1)
  ON CONFLICT (bucket, subject, starts) DO UPDATE SET hits = w.hits + 1
    WHERE w.hits < ceiling RETURNING hits INTO used;
  -- Also sweep on traffic for installations without a scheduler.
  IF used = 1 THEN PERFORM private.cleanup_rally_data(); END IF;
  RETURN used IS NOT NULL;
END $$;
REVOKE ALL ON FUNCTION public.reserve_rally_request(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_rally_request(text,text) TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_extension WHERE extname='pg_cron') THEN
    PERFORM cron.schedule('rally-retention', '17 * * * *', 'SELECT private.cleanup_rally_data()');
  END IF;
END $$;

CREATE INDEX rallies_owner_page ON public.rallies(user_id, created_at DESC, id);
CREATE INDEX responses_rally_page ON public.responses(rally_id, id);

-- Existing response edits remain available after a plan fills up.
CREATE FUNCTION private.bound_participation() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  PERFORM 1 FROM public.rallies WHERE id = NEW.rally_id FOR UPDATE;
  IF EXISTS (SELECT FROM public.responses WHERE rally_id = NEW.rally_id OFFSET 499) THEN
    RAISE EXCEPTION 'This Rally has reached its 500 response limit.';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.bound_participation() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER bound_participation BEFORE INSERT ON public.responses
FOR EACH ROW EXECUTE FUNCTION private.bound_participation();

-- Lock only the current page, in the same order as the lifecycle routines.
CREATE FUNCTION public.rally_page(p_owner uuid, p_after uuid DEFAULT NULL)
RETURNS SETOF public.rallies LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  pivot timestamptz;
  ids uuid[];
  item uuid;
BEGIN
  IF p_after IS NOT NULL THEN
    SELECT created_at INTO pivot FROM public.rallies WHERE id=p_after AND user_id=p_owner;
    IF NOT FOUND THEN RAISE EXCEPTION 'Refresh your list to continue.'; END IF;
  END IF;
  ids := ARRAY(SELECT id FROM public.rallies WHERE user_id=p_owner
    AND (p_after IS NULL OR created_at < pivot OR (created_at=pivot AND id>p_after))
    ORDER BY created_at DESC,id LIMIT 101);
  FOR item IN SELECT unnest(ids) ORDER BY 1 LOOP
    PERFORM public.refresh_rallies(p_owner,item);
  END LOOP;
  RETURN QUERY SELECT r.* FROM public.rallies r WHERE r.user_id=p_owner AND r.id=ANY(ids)
    ORDER BY r.created_at DESC,r.id;
END $$;
REVOKE ALL ON FUNCTION public.rally_page(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rally_page(uuid,uuid) TO service_role;
