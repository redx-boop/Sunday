-- Sunday Trip Journal — self-managed profile photographs.

CREATE TABLE user_avatars (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  storage_path text NOT NULL UNIQUE,
  mime_type varchar(32) NOT NULL,
  size_bytes integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_avatars_mime_check CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT user_avatars_size_check CHECK (size_bytes > 0 AND size_bytes <= 8388608)
);

ALTER TABLE users
  ADD COLUMN avatar_id uuid REFERENCES user_avatars(id) ON DELETE SET NULL;

-- Defense in depth for Supabase: the backend uses a direct PostgreSQL
-- connection, so the Data API roles must not read this table.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    ALTER TABLE public.user_avatars ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON TABLE public.user_avatars FROM anon, authenticated;
  END IF;
END
$$;
