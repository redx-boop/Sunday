-- Sunday Trip Journal — initial schema
-- All primary keys are UUIDs. Timestamps are stored with time zone.

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name varchar(80) NOT NULL,
  username varchar(30) NOT NULL,
  relationship varchar(60) NOT NULL,
  role varchar(20) NOT NULL,
  pin_hash text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  failed_login_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  last_login_at timestamptz,
  session_version integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_role_check CHECK (role IN ('ADMIN', 'TRAVELER', 'FAMILY_VIEWER')),
  CONSTRAINT users_username_lowercase_check CHECK (username = lower(username)),
  CONSTRAINT users_username_format_check CHECK (username ~ '^[a-z0-9][a-z0-9._-]{2,23}$'),
  CONSTRAINT users_full_name_length_check CHECK (char_length(btrim(full_name)) BETWEEN 2 AND 80),
  CONSTRAINT users_relationship_length_check CHECK (char_length(btrim(relationship)) BETWEEN 2 AND 60),
  CONSTRAINT users_failed_attempts_check CHECK (failed_login_attempts >= 0),
  CONSTRAINT users_session_version_check CHECK (session_version >= 0)
);

CREATE UNIQUE INDEX users_username_unique_idx ON users (username);
CREATE INDEX users_role_active_idx ON users (role) WHERE is_active;

CREATE TABLE refresh_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family_id uuid NOT NULL,
  token_hash char(64) NOT NULL,
  session_version integer NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  replaced_by_id uuid REFERENCES refresh_tokens(id) ON DELETE SET NULL,
  user_agent varchar(255),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT refresh_tokens_hash_unique UNIQUE (token_hash)
);

CREATE INDEX refresh_tokens_user_active_idx ON refresh_tokens (user_id) WHERE revoked_at IS NULL;
CREATE INDEX refresh_tokens_family_idx ON refresh_tokens (family_id);
CREATE INDEX refresh_tokens_expires_idx ON refresh_tokens (expires_at);

CREATE TABLE posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  title varchar(120) NOT NULL,
  content text NOT NULL,
  category varchar(24) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT posts_category_check CHECK (category IN ('travel', 'food', 'activities', 'funny', 'places', 'memories')),
  CONSTRAINT posts_title_length_check CHECK (char_length(btrim(title)) BETWEEN 2 AND 120),
  CONSTRAINT posts_content_length_check CHECK (char_length(btrim(content)) BETWEEN 1 AND 5000)
);

CREATE INDEX posts_feed_idx ON posts (created_at DESC, id DESC);
CREATE INDEX posts_category_feed_idx ON posts (category, created_at DESC, id DESC);
CREATE INDEX posts_author_feed_idx ON posts (author_id, created_at DESC, id DESC);

CREATE TABLE post_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid REFERENCES posts(id) ON DELETE CASCADE,
  uploaded_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  storage_path text NOT NULL,
  mime_type varchar(32) NOT NULL,
  size_bytes integer NOT NULL,
  display_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT post_images_path_unique UNIQUE (storage_path),
  CONSTRAINT post_images_mime_check CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT post_images_size_check CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  CONSTRAINT post_images_order_check CHECK (display_order >= 0)
);

CREATE INDEX post_images_post_idx ON post_images (post_id, display_order, created_at);
CREATE INDEX post_images_pending_idx ON post_images (uploaded_by, created_at) WHERE post_id IS NULL;

CREATE TABLE reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  emoji varchar(8) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reactions_emoji_check CHECK (emoji IN ('❤️', '😂', '😍', '👍', '🎉', '🥰')),
  CONSTRAINT reactions_user_post_unique UNIQUE (user_id, post_id)
);

CREATE INDEX reactions_post_idx ON reactions (post_id);

CREATE TABLE audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  action varchar(64) NOT NULL,
  target_type varchar(32) NOT NULL,
  target_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX audit_logs_actor_idx ON audit_logs (actor_id, created_at DESC);
CREATE INDEX audit_logs_target_idx ON audit_logs (target_type, target_id, created_at DESC);
CREATE INDEX audit_logs_created_idx ON audit_logs (created_at DESC);

-- Keep updated_at accurate for mutable records.
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_set_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER posts_set_updated_at BEFORE UPDATE ON posts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Defense in depth for Supabase: the backend uses a direct PostgreSQL
-- connection, so the Data API roles must not be able to read these tables.
DO $$
DECLARE
  table_name text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    FOREACH table_name IN ARRAY ARRAY['users', 'refresh_tokens', 'posts', 'post_images', 'reactions', 'audit_logs']
    LOOP
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', table_name);
    END LOOP;
  END IF;
END
$$;

-- Create the private storage bucket when running on Supabase. Local
-- PostgreSQL has no storage schema, so this block is skipped there.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'storage') THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('journal-media', 'journal-media', false, 8388608, ARRAY['image/jpeg', 'image/png', 'image/webp'])
    ON CONFLICT (id) DO UPDATE
      SET public = false,
          file_size_limit = EXCLUDED.file_size_limit,
          allowed_mime_types = EXCLUDED.allowed_mime_types;
  END IF;
END
$$;
