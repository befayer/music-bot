-- Catalog (ids are Deezer ids, same as public/catalog.json)
create table artists (
  id        bigint primary key,
  name      text not null,
  picture   text not null default '',
  fans      integer not null default 0,
  top       bigint[] not null default '{}'
);

create table albums (
  id         bigint primary key,
  artist_id  bigint not null references artists(id),
  title      text not null,
  type       text not null check (type in ('album', 'ep', 'single', 'compile')),
  released   date not null,
  cover      text not null default '',
  cover_small text not null default '',
  explicit   boolean not null default false,
  label      text,
  live       boolean not null default false,
  track_ids  bigint[] not null default '{}'
);

create table tracks (
  id         bigint primary key,
  album_id   bigint not null references albums(id),
  title      text not null,
  artists    text[] not null default '{}',
  duration   integer not null,
  explicit   boolean not null default false,
  rank       integer not null default 0,
  isrc       text,
  -- audio
  status     text not null default 'none' check (status in ('none', 'ready', 'blocked')),
  loudness_lufs real,
  true_peak_db  real,
  audio_duration real,
  ingested_at timestamptz
);
create index tracks_isrc on tracks (isrc);
create index tracks_album on tracks (album_id);

-- Files of a track: the master (never served) and the streaming renditions.
create table track_files (
  track_id   bigint not null references tracks(id) on delete cascade,
  kind       text not null check (kind in ('master', 'aac256', 'aac128', 'flac')),
  path       text not null,           -- relative to MASTERS_DIR (master) or MEDIA_DIR (renditions)
  bytes      bigint not null,
  bitrate    integer,                 -- bits per second
  codec      text not null,
  sha256     text,
  created_at timestamptz not null default now(),
  primary key (track_id, kind)
);
create index track_files_sha on track_files (sha256);

-- Telegram users who opened the app.
create table users (
  id          bigint primary key,
  first_name  text,
  username    text,
  language    text,
  created_at  timestamptz not null default now(),
  last_seen   timestamptz not null default now()
);

-- Every playback, for statistics and rights-holder reports.
create table plays (
  id          bigserial primary key,
  user_id     bigint not null references users(id),
  track_id    bigint not null references tracks(id),
  started_at  timestamptz not null default now(),
  seconds     integer not null default 0,
  completed   boolean not null default false
);
create index plays_track_time on plays (track_id, started_at);
create index plays_user_time on plays (user_id, started_at);
