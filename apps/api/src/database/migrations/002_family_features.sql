-- Sunday Trip Journal — comments, notifications, gallery, polls, timeline and announcements.

-- Photo captions (used by the family gallery and entry photos).
ALTER TABLE post_images
  ADD COLUMN caption varchar(300),
  ADD CONSTRAINT post_images_caption_length_check CHECK (caption IS NULL OR char_length(caption) <= 300);

-- Comments and replies -------------------------------------------------------
CREATE TABLE comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_id uuid,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT comments_body_length_check CHECK (char_length(btrim(body)) BETWEEN 1 AND 3000),
  CONSTRAINT comments_id_post_unique UNIQUE (id, post_id),
  -- A reply must point at a comment on the same entry as the reply itself.
  CONSTRAINT comments_parent_same_post_fk FOREIGN KEY (parent_id, post_id)
    REFERENCES comments(id, post_id) ON DELETE CASCADE
);

CREATE INDEX comments_post_idx ON comments (post_id, created_at ASC, id ASC);
CREATE INDEX comments_post_top_idx ON comments (post_id, created_at ASC, id ASC) WHERE parent_id IS NULL;
CREATE INDEX comments_parent_idx ON comments (parent_id, created_at ASC, id ASC) WHERE parent_id IS NOT NULL;
CREATE INDEX comments_author_idx ON comments (author_id);

CREATE TABLE comment_likes (
  comment_id uuid NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (comment_id, user_id)
);

CREATE INDEX comment_likes_user_idx ON comment_likes (user_id);

-- Announcements --------------------------------------------------------------
CREATE TABLE announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  title varchar(120) NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT announcements_title_length_check CHECK (char_length(btrim(title)) BETWEEN 2 AND 120),
  CONSTRAINT announcements_body_length_check CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000)
);

CREATE INDEX announcements_created_idx ON announcements (created_at DESC, id DESC);

-- Notifications --------------------------------------------------------------
CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  type varchar(32) NOT NULL,
  post_id uuid REFERENCES posts(id) ON DELETE CASCADE,
  comment_id uuid REFERENCES comments(id) ON DELETE CASCADE,
  announcement_id uuid REFERENCES announcements(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  CONSTRAINT notifications_type_check
    CHECK (type IN ('COMMENT_ON_POST', 'REPLY_TO_COMMENT', 'REACTION_ON_POST', 'ANNOUNCEMENT')),
  CONSTRAINT notifications_no_self_check CHECK (actor_id IS NULL OR actor_id <> user_id)
);

CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC, id DESC);
CREATE INDEX notifications_unread_idx ON notifications (user_id, created_at DESC) WHERE read_at IS NULL;

-- Family gallery -------------------------------------------------------------
CREATE TABLE gallery_albums (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(80) NOT NULL,
  description varchar(300),
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT gallery_albums_name_length_check CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  CONSTRAINT gallery_albums_description_length_check CHECK (description IS NULL OR char_length(description) <= 300)
);

CREATE UNIQUE INDEX gallery_albums_name_unique_idx ON gallery_albums (lower(btrim(name)));

CREATE TABLE gallery_album_photos (
  album_id uuid NOT NULL REFERENCES gallery_albums(id) ON DELETE CASCADE,
  image_id uuid NOT NULL REFERENCES post_images(id) ON DELETE CASCADE,
  added_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (album_id, image_id)
);

CREATE INDEX gallery_album_photos_image_idx ON gallery_album_photos (image_id);

-- Family polls ---------------------------------------------------------------
CREATE TABLE polls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  question varchar(200) NOT NULL,
  description varchar(500),
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT polls_question_length_check CHECK (char_length(btrim(question)) BETWEEN 3 AND 200),
  CONSTRAINT polls_description_length_check CHECK (description IS NULL OR char_length(description) <= 500)
);

CREATE INDEX polls_created_idx ON polls (created_at DESC, id DESC);

CREATE TABLE poll_options (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  poll_id uuid NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
  label varchar(120) NOT NULL,
  display_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT poll_options_label_length_check CHECK (char_length(btrim(label)) BETWEEN 1 AND 120),
  CONSTRAINT poll_options_order_check CHECK (display_order >= 0),
  CONSTRAINT poll_options_id_poll_unique UNIQUE (id, poll_id)
);

CREATE INDEX poll_options_poll_idx ON poll_options (poll_id, display_order ASC, id ASC);
CREATE UNIQUE INDEX poll_options_poll_label_unique_idx ON poll_options (poll_id, lower(btrim(label)));

CREATE TABLE poll_votes (
  poll_id uuid NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
  option_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- One vote per person per poll.
  PRIMARY KEY (poll_id, user_id),
  -- A vote can only choose an option from the poll it belongs to.
  CONSTRAINT poll_votes_option_same_poll_fk FOREIGN KEY (option_id, poll_id)
    REFERENCES poll_options(id, poll_id) ON DELETE CASCADE
);

CREATE INDEX poll_votes_option_idx ON poll_votes (option_id);

-- Trip timeline --------------------------------------------------------------
CREATE TABLE trip_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title varchar(120) NOT NULL,
  description text NOT NULL,
  location varchar(120) NOT NULL,
  starts_at timestamptz NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT trip_events_title_length_check CHECK (char_length(btrim(title)) BETWEEN 2 AND 120),
  CONSTRAINT trip_events_description_length_check CHECK (char_length(btrim(description)) BETWEEN 1 AND 2000),
  CONSTRAINT trip_events_location_length_check CHECK (char_length(btrim(location)) BETWEEN 1 AND 120)
);

CREATE INDEX trip_events_timeline_idx ON trip_events (starts_at ASC, id ASC);

-- Keep updated_at accurate for mutable records.
CREATE TRIGGER comments_set_updated_at BEFORE UPDATE ON comments
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER gallery_albums_set_updated_at BEFORE UPDATE ON gallery_albums
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER polls_set_updated_at BEFORE UPDATE ON polls
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trip_events_set_updated_at BEFORE UPDATE ON trip_events
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Defense in depth for Supabase: the backend uses a direct PostgreSQL
-- connection, so the Data API roles must not read the new tables.
DO $$
DECLARE
  table_name text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    FOREACH table_name IN ARRAY ARRAY[
      'comments', 'comment_likes', 'announcements', 'notifications',
      'gallery_albums', 'gallery_album_photos', 'polls', 'poll_options',
      'poll_votes', 'trip_events'
    ]
    LOOP
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', table_name);
    END LOOP;
  END IF;
END
$$;
