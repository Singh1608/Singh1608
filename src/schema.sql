-- Safe to run repeatedly: `pipeline migrate` applies it as is.

create table if not exists jobs (
  id                text primary key,
  company           text not null,
  title             text not null,
  url               text not null,
  board             text,
  location          text,
  link_kind         text,
  gated_reason      text,
  why               text,
  first_seen        date not null default current_date,
  posted_at         timestamptz,

  -- Is it still open? "unconfirmed" is a real answer, never shown as open.
  state             text not null default 'unconfirmed' check (state in ('open', 'closed', 'unconfirmed')),
  state_source      text,
  state_reason      text,
  checked_at        timestamptz,
  confirmed_at      timestamptz,   -- last time there was evidence it was open
  closed_at         timestamptz,
  misses            int not null default 0,  -- complete board reads in a row without it

  text              text,
  text_hash         text,
  text_at           timestamptz,
  features          jsonb,
  meta              jsonb,
  updated_at        timestamptz not null default now()
);
create index if not exists jobs_state on jobs (state);
create index if not exists jobs_board on jobs (board);

-- Scores from reading the whole posting. One row per reading, so a changed
-- score keeps its history; the latest row counts.
create table if not exists deep_scores (
  id         bigint generated always as identity primary key,
  job_id     text not null,
  score      int not null check (score between 0 and 100),
  verdict    text not null,
  parts      jsonb,
  gap        text,
  summary    text,
  company    text,
  title      text,
  url        text,
  text_hash  text,
  note       text,
  scored_at  timestamptz not null default now()
);
create index if not exists deep_scores_job on deep_scores (job_id, scored_at desc);

-- What he did about a role. Private: only served with the edit key.
create table if not exists tracking (
  job_id      text primary key,
  status      text not null default 'new' check (status in ('new', 'flagged', 'applied', 'dismissed')),
  note        text,
  applied_on  date,
  category    text,
  updated_at  timestamptz not null default now()
);

create table if not exists runs (
  id           bigint generated always as identity primary key,
  kind         text not null,
  started_at   timestamptz not null default now(),
  finished_at  timestamptz,
  ok           boolean,
  summary      jsonb
);
create index if not exists runs_kind on runs (kind, id desc);

-- One row per board per run, with the reason when it failed.
create table if not exists board_results (
  run_id       bigint not null references runs (id) on delete cascade,
  board        text not null,
  platform     text not null,
  outcome      text not null,
  http_status  int,
  detail       text,
  fetched      int not null default 0,
  kept         int not null default 0,
  complete     boolean not null default false,
  ms           int,
  primary key (run_id, board)
);
create index if not exists board_results_board on board_results (board, run_id desc);
