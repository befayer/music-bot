alter table track_files add column backend text not null default 'local' check (backend in ('local', 's3'));

create table ingest_jobs (
  id bigserial primary key,
  source text not null,
  track_id bigint references tracks(id),
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  attempts integer not null default 0,
  run_after timestamptz not null default now(),
  locked_at timestamptz,
  lock_token text,
  error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create unique index ingest_jobs_active_source on ingest_jobs(source) where status in ('queued', 'running');
create index ingest_jobs_pending on ingest_jobs(run_after) where status = 'queued';
