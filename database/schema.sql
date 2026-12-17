DO $accounts$
BEGIN
  IF EXISTS (SELECT FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='users' AND column_name='email') THEN
    ALTER TABLE users RENAME COLUMN email TO username;
    ALTER TABLE reports RENAME COLUMN submitted_by_email TO submitted_by_username;
    ALTER TABLE reports RENAME COLUMN verified_by_email TO verified_by_username;
    CREATE TEMP TABLE migrated_logins ON COMMIT DROP AS
      SELECT id,username AS old_login,
        CASE WHEN split_part(username,'@',1) ~ '^[a-z0-9][a-z0-9._-]{2,39}$'
          AND count(*) OVER (PARTITION BY split_part(username,'@',1))=1
          AND split_part(username,'@',1) !~ '^anggota-[0-9]+$'
        THEN split_part(username,'@',1) ELSE 'anggota-'||id END AS login FROM users;
    UPDATE reports r SET submitted_by_username=m.login FROM migrated_logins m WHERE r.submitted_by_username=m.old_login;
    UPDATE reports r SET verified_by_username=m.login FROM migrated_logins m WHERE r.verified_by_username=m.old_login;
    UPDATE users u SET username=m.login FROM migrated_logins m WHERE u.id=m.id;
  END IF;
END $accounts$;
DROP TABLE IF EXISTS oauth_attempts;
CREATE TABLE IF NOT EXISTS users (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username text NOT NULL UNIQUE CHECK (username = lower(username)),
  name text, avatar_url text,
  role text NOT NULL CHECK (role IN ('admin','viewer')),
  is_active boolean NOT NULL DEFAULT true,
  invited_by integer REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS recovery_hash text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS recovery_expires timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS owner_demo boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash text;
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS devices (
  id text PRIMARY KEY, last_seen timestamptz
);
CREATE TABLE IF NOT EXISTS members (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  full_name text NOT NULL, class_name text NOT NULL,
  division text NOT NULL,
  fingerprint_id integer CHECK (fingerprint_id BETWEEN 1 AND 65535),
  fingerprint_device text REFERENCES devices(id),
  is_active boolean NOT NULL DEFAULT true,
  CHECK ((fingerprint_id IS NULL) = (fingerprint_device IS NULL)),
  UNIQUE(fingerprint_device, fingerprint_id)
);
CREATE TABLE IF NOT EXISTS attendances (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  member_id integer NOT NULL REFERENCES members(id),
  date date NOT NULL, check_in_time time, check_out_time time,
  method text NOT NULL CONSTRAINT attendance_method_source CHECK (method IN ('fingerprint','manual')),
  status text NOT NULL CONSTRAINT attendance_status_with_absence CHECK (status IN ('present','absent','excused','competition')),
  notes text NOT NULL DEFAULT '', last_scan_at timestamptz,
  UNIQUE(member_id,date),
  CHECK (check_out_time IS NULL OR (check_in_time IS NOT NULL AND check_out_time >= check_in_time)),
  CHECK (status = 'present' OR (check_in_time IS NULL AND check_out_time IS NULL))
);
DO $$ BEGIN
  IF EXISTS (SELECT FROM pg_constraint WHERE conrelid='attendances'::regclass AND conname IN ('attendances_method_check','attendance_method_c3')) THEN
    ALTER TABLE attendances DROP CONSTRAINT IF EXISTS attendances_method_check;
    ALTER TABLE attendances DROP CONSTRAINT IF EXISTS attendance_method_c3;
    UPDATE attendances SET method='fingerprint' WHERE method IN ('esp32_c1_fingerprint','esp32_c3_fingerprint');
    ALTER TABLE attendances ADD CONSTRAINT attendance_method_source CHECK (method IN ('fingerprint','manual'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS attendance_date ON attendances(date);
CREATE TABLE IF NOT EXISTS saturday_scan_sessions (
  device_id text NOT NULL REFERENCES devices(id),
  date date NOT NULL CHECK (extract(isodow FROM date)=6),
  session_id uuid NOT NULL,
  opened_by text NOT NULL,
  opened_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(device_id,date)
);
CREATE TABLE IF NOT EXISTS scan_events (
  device_id text NOT NULL REFERENCES devices(id),
  event_id uuid NOT NULL, fingerprint_id integer NOT NULL,
  response jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(device_id,event_id)
);
ALTER TABLE devices ADD COLUMN IF NOT EXISTS sensor_ready boolean;
ALTER TABLE scan_events ALTER COLUMN fingerprint_id DROP NOT NULL;
CREATE INDEX IF NOT EXISTS scan_events_recent ON scan_events(device_id,created_at DESC);

CREATE TABLE IF NOT EXISTS picket_schedules (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 1 AND 6),
  member_id integer NOT NULL REFERENCES members(id),
  UNIQUE(day_of_week,member_id)
);
CREATE TABLE IF NOT EXISTS picket_adjustments (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  member_id integer NOT NULL REFERENCES members(id),
  from_date date CHECK (extract(isodow FROM from_date) BETWEEN 1 AND 5),
  to_date date NOT NULL CHECK (extract(isodow FROM to_date) BETWEEN 1 AND 5),
  CHECK (from_date IS NULL OR from_date <> to_date),
  UNIQUE(member_id,from_date),
  UNIQUE(member_id,to_date)
);
CREATE INDEX IF NOT EXISTS picket_adjustments_from ON picket_adjustments(from_date);
CREATE INDEX IF NOT EXISTS picket_adjustments_to ON picket_adjustments(to_date);

CREATE TABLE IF NOT EXISTS reports (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL,
  date date NOT NULL,
  division text,
  caption text NOT NULL,
  photo_key text NOT NULL UNIQUE,
  demo_asset boolean NOT NULL DEFAULT false,
  verification_status text NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending','approved','rejected')),
  verified_by_username text, verified_at timestamptz,
  verification_note text NOT NULL DEFAULT '',
  submitted_by_username text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reports_kind_with_ekskul CHECK (kind IN ('piket','dokumentasi','ekskul') AND (kind <> 'ekskul' OR extract(isodow FROM date)=6)),
  CHECK (kind <> 'dokumentasi' OR division IS NOT NULL),
  CHECK (verification_status <> 'rejected' OR length(trim(verification_note)) > 0)
);
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='reports'::regclass AND conname='reports_kind_with_ekskul') THEN
    ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_kind_check;
    ALTER TABLE reports ADD CONSTRAINT reports_kind_with_ekskul CHECK (kind IN ('piket','dokumentasi','ekskul') AND (kind <> 'ekskul' OR extract(isodow FROM date)=6));
  END IF;
END $$;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS photo_data bytea;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS before_photo bytea;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS after_photo bytea;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS participants text;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS uploader_name text;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS picket_snapshot jsonb;
CREATE TABLE IF NOT EXISTS picket_report_photos (
  report_id integer NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN ('before','after','group')),
  position integer NOT NULL CHECK (position BETWEEN 2 AND 5),
  photo_data bytea NOT NULL,
  PRIMARY KEY(report_id,category,position)
);
CREATE TABLE IF NOT EXISTS admin_changes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id integer NOT NULL REFERENCES users(id),
  action text NOT NULL CHECK (action IN ('attendance_saved','report_approved','report_revision','fingerprint_linked','fingerprint_unlinked','access_granted','access_revoked')),
  entity_id integer NOT NULL,
  detail text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS reports_status_date ON reports(verification_status, date DESC, id DESC);
CREATE INDEX IF NOT EXISTS reports_kind_date ON reports(kind, date DESC, id DESC);
ALTER TABLE members DROP CONSTRAINT IF EXISTS members_division_check;
ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_division_check;
DO $migration$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='attendances'::regclass AND conname='attendance_status_with_absence') THEN
    ALTER TABLE attendances DROP CONSTRAINT IF EXISTS attendances_status_check;
    ALTER TABLE attendances ADD CONSTRAINT attendance_status_with_absence CHECK(status IN ('present','absent','excused','competition'));
  END IF;
END $migration$;
CREATE INDEX IF NOT EXISTS reports_created_at ON reports(created_at DESC);

ALTER TABLE users DROP COLUMN IF EXISTS google_sub;
ALTER TABLE members ADD COLUMN IF NOT EXISTS user_id integer UNIQUE REFERENCES users(id);

CREATE TABLE IF NOT EXISTS picket_attendance (
  date date NOT NULL CHECK (extract(isodow FROM date) BETWEEN 1 AND 5),
  member_id integer NOT NULL REFERENCES members(id),
  full_name text NOT NULL, class_name text NOT NULL, division text NOT NULL,
  status text NOT NULL CHECK(status IN ('present','absent')),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  report_id integer NOT NULL REFERENCES reports(id),
  PRIMARY KEY(date,member_id)
);

ALTER TABLE attendances ADD COLUMN IF NOT EXISTS device_id text REFERENCES devices(id);

-- Status akun tunggal: pending | active | inactive | disabled.
-- Kolom is_active tetap ada sebagai cermin (is_active = status='active') agar query lama tetap valid.
ALTER TABLE users ADD COLUMN IF NOT EXISTS status text;
DO $status$
BEGIN
  IF EXISTS (SELECT 1 FROM users WHERE status IS NULL) THEN
    UPDATE users u SET status = CASE
      WHEN u.is_active THEN 'active'
      -- Pendaftar mandiri yang belum pernah aktif: punya sandi, tidak pernah diundang admin,
      -- profil anggotanya nonaktif dan belum punya riwayat apa pun.
      WHEN u.password_hash IS NOT NULL AND u.invited_by IS NULL AND NOT u.owner_demo
        AND EXISTS (SELECT 1 FROM members m WHERE m.user_id=u.id AND NOT m.is_active)
        AND NOT EXISTS (SELECT 1 FROM members m JOIN attendances a ON a.member_id=m.id WHERE m.user_id=u.id)
        AND NOT EXISTS (SELECT 1 FROM members m JOIN picket_schedules p ON p.member_id=m.id WHERE m.user_id=u.id)
        AND NOT EXISTS (SELECT 1 FROM members m JOIN picket_attendance p ON p.member_id=m.id WHERE m.user_id=u.id)
        AND NOT EXISTS (SELECT 1 FROM admin_changes c WHERE c.entity_id=u.id AND c.action IN ('access_granted','access_revoked'))
        AND NOT EXISTS (SELECT 1 FROM reports r WHERE r.submitted_by_username=u.username)
      THEN 'pending'
      ELSE 'inactive' END
    WHERE u.status IS NULL;
  END IF;
END $status$;
ALTER TABLE users ALTER COLUMN status SET DEFAULT 'active';
ALTER TABLE users ALTER COLUMN status SET NOT NULL;
DO $check$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='users'::regclass AND conname='users_status_check') THEN
    ALTER TABLE users ADD CONSTRAINT users_status_check CHECK (status IN ('pending','active','inactive','disabled'));
  END IF;
END $check$;
CREATE OR REPLACE FUNCTION users_sync_status() RETURNS trigger LANGUAGE plpgsql AS $sync$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NOT NEW.is_active AND NEW.status='active' THEN NEW.status:='inactive'; END IF;
  ELSIF NEW.status IS NOT DISTINCT FROM OLD.status AND NEW.is_active IS DISTINCT FROM OLD.is_active THEN
    NEW.status:=CASE WHEN NEW.is_active THEN 'active' ELSE 'inactive' END;
  END IF;
  NEW.is_active:=(NEW.status='active');
  RETURN NEW;
END $sync$;
DROP TRIGGER IF EXISTS users_sync_status ON users;
CREATE TRIGGER users_sync_status BEFORE INSERT OR UPDATE ON users FOR EACH ROW EXECUTE FUNCTION users_sync_status();

-- Tampilan peran akun demo disimpan per sesi pada tabel yang sama dengan akun lain.
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS view_role text CHECK (view_role IN ('viewer','admin'));

-- Sumber profil anggota: 'admin' = ditambahkan admin (tanpa akun login), 'register' = berasal dari pendaftaran.
DO $source$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='members' AND column_name='source') THEN
    ALTER TABLE members ADD COLUMN source text NOT NULL DEFAULT 'admin' CHECK (source IN ('admin','register'));
    -- Data lama: profil yang akunnya diaktifkan/diundang admin atau masih menunggu berasal dari pendaftaran.
    UPDATE members m SET source='register' FROM users u
      WHERE m.user_id=u.id AND NOT u.owner_demo AND (u.invited_by IS NOT NULL OR u.status='pending');
  END IF;
END $source$;

-- Absensi piket lewat fingerprint: baris kehadiran dapat dibuat oleh scan sebelum ada laporan foto.
ALTER TABLE picket_attendance ALTER COLUMN report_id DROP NOT NULL;
ALTER TABLE picket_attendance ADD COLUMN IF NOT EXISTS method text NOT NULL DEFAULT 'manual' CHECK (method IN ('manual','fingerprint'));
ALTER TABLE picket_attendance ADD COLUMN IF NOT EXISTS device_id text REFERENCES devices(id);

ALTER TABLE members ADD COLUMN IF NOT EXISTS lock_reason text;
ALTER TABLE attendances ADD COLUMN IF NOT EXISTS late_after time;
ALTER TABLE attendances ADD COLUMN IF NOT EXISTS late_resolved boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS attendance_policy (
 id integer PRIMARY KEY CHECK(id=1), cutoff time NOT NULL, consequence text NOT NULL
);

INSERT INTO attendance_policy(id,cutoff,consequence) VALUES (1,'13:15','Hubungi admin ELITE untuk menyelesaikan konsekuensi keterlambatan.') ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS picket_accounts (
  member_id integer PRIMARY KEY REFERENCES members(id),
  user_id integer NOT NULL UNIQUE REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS picket_swaps (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  requester integer NOT NULL REFERENCES members(id),
  partner integer NOT NULL REFERENCES members(id),
  own_date date NOT NULL,
  partner_date date NOT NULL,
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','approved','rejected')),
  CHECK(requester<>partner AND own_date<>partner_date)
);
CREATE UNIQUE INDEX IF NOT EXISTS pending_picket_swap ON picket_swaps(requester,partner,own_date,partner_date) WHERE state='pending';
ALTER TABLE picket_adjustments ADD COLUMN IF NOT EXISTS swap_id integer REFERENCES picket_swaps(id);

ALTER TABLE saturday_scan_sessions ADD COLUMN IF NOT EXISTS started_at timestamptz;
ALTER TABLE saturday_scan_sessions ADD COLUMN IF NOT EXISTS checkout_open boolean NOT NULL DEFAULT false;
ALTER TABLE attendances ADD COLUMN IF NOT EXISTS early_leave text;
CREATE TABLE IF NOT EXISTS duty_evidence_drafts (
  member_id integer REFERENCES members(id), date date NOT NULL, position smallint NOT NULL, image bytea NOT NULL,
  PRIMARY KEY(member_id,date,position)
);

CREATE TABLE IF NOT EXISTS material_days(date date PRIMARY KEY, started_at timestamptz NOT NULL);

ALTER TABLE reports ADD COLUMN IF NOT EXISTS evidence_member_id integer REFERENCES members(id);
CREATE UNIQUE INDEX IF NOT EXISTS personal_picket_report ON reports(date,evidence_member_id) WHERE evidence_member_id IS NOT NULL;

ALTER TABLE picket_swaps ADD COLUMN IF NOT EXISTS partner_accepted_at timestamptz;
ALTER TABLE picket_swaps ADD COLUMN IF NOT EXISTS reviewed_by integer REFERENCES users(id);
ALTER TABLE picket_swaps ADD COLUMN IF NOT EXISTS decided_at timestamptz;
