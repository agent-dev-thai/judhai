-- bkk-all-in-one schema. Every statement is idempotent so `make seed` can run again.
-- See docs/spec/06-index-and-trust.md (index) and docs/spec/03-api-data.md (application tables).

create extension if not exists vector;

-- ---------- index ----------

create table if not exists domains (
  domain text primary key,                       -- host without "www."
  tier text not null check (tier in ('T1','T2')),   -- how trust was established: suffix rule or checked evidence
  -- who runs the site (decision 18): thai_gov | thai_public | foreign_gov | private
  source_type text not null default 'thai_gov',
  status text not null check (status in ('active','rejected','needs_review','flagged')),
  agency_id text,
  name_th text,
  name_en text,
  name_en_source text check (name_en_source in ('official','generated')),
  level text,                                    -- bma | bma_district | bma_department | state_enterprise |
                                                 -- ministry | department | province | local | independent
  scope text not null default 'national' check (scope in ('bangkok','national')),
  crawl_tier text not null default 'C' check (crawl_tier in ('A','B','C')),
  evidence jsonb not null default '[]',          -- [{url, quote, fetched_at, check}]
  verified_by text,                              -- rule:gov-suffix | ai:<model id>
  verified_at timestamptz,
  flagged_reason text,
  robots_ok boolean,
  last_crawled_at timestamptz
);

-- Source type (added 2026-11-28) for databases made before it. A .go.th host is always the Thai government.
alter table domains add column if not exists source_type text;
update domains set source_type = case when tier = 'T1' then 'thai_gov' else 'thai_public' end where source_type is null;
alter table domains alter column source_type set default 'thai_gov';
alter table domains alter column source_type set not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'domains_source_type_check') then
    alter table domains add constraint domains_source_type_check check (
      source_type in ('thai_gov', 'thai_public', 'foreign_gov', 'private')
      and (tier <> 'T1' or source_type = 'thai_gov'));
  end if;
end $$;

-- Hosts outside .go.th that a trusted page links to; waiting for evidence (tier T2).
create table if not exists domain_candidates (
  domain text primary key,
  found_on_url text not null,
  link_text text,
  status text not null default 'queued' check (status in ('queued','verified','rejected')),
  seen_count int not null default 1,
  created_at timestamptz not null default now()
);

-- The crawl frontier.
create table if not exists pages (
  url text primary key,
  domain text not null references domains(domain),
  depth int not null default 0,
  status text not null default 'queued'
    check (status in ('queued','fetched','indexed','skipped','failed','removed')),
  kind text,                                     -- classifier result or skip reason
  content_type text,
  etag text,
  last_modified text,
  discovered_from text,
  last_checked_at timestamptz,
  fail_count int not null default 0,
  priority smallint not null default 0             -- higher is fetched first: service pages before news
);
alter table pages add column if not exists priority smallint not null default 0;
create index if not exists pages_queue on pages (domain, status, depth);
create index if not exists pages_status on pages (status);

create table if not exists documents (
  id bigserial primary key,
  page_url text not null unique references pages(url),
  domain text not null references domains(domain),
  canonical_url text not null,
  title text,
  content_hash text not null,
  fetched_at timestamptz not null,
  status text not null default 'active' check (status in ('active','removed')),
  agency_id text,
  district text,
  scope text not null default 'national' check (scope in ('bangkok','national')),
  kind text not null,                            -- service_info | contact | regulation
  topics text[] not null default '{}',
  summary_th text,
  language text
);
create index if not exists documents_hash on documents (content_hash);
create index if not exists documents_domain on documents (domain, status);

create table if not exists chunks (
  id bigserial primary key,
  document_id bigint not null references documents(id) on delete cascade,
  ordinal int not null,
  heading_path text,
  text text not null,
  token_count int not null,
  embedding vector(1024) not null,               -- EMBEDDING_DIM; changing it means rebuilding this table
  tsv tsvector                                   -- Thai tokens joined by spaces, 'simple' config
);
create index if not exists chunks_document on chunks (document_id);
create index if not exists chunks_embedding_hnsw on chunks using hnsw (embedding vector_cosine_ops);
create index if not exists chunks_tsv on chunks using gin (tsv);

create table if not exists meta (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- ---------- application ----------

create table if not exists reports (
  id text primary key,                           -- R-XXXXXXXX
  district text not null,
  status text not null check (status in ('draft','submitted')),
  created_at timestamptz not null default now(),
  is_mock boolean not null default true
);

create table if not exists cases (
  id text primary key,                           -- C-XXXXXXXX
  report_id text not null references reports(id) on delete cascade,
  issue_type text not null,
  agency_id text not null,
  status text not null check (status in ('received','forwarded','in_progress','needs_info','done')),
  rule_verified boolean not null default false,
  rule_source_url text,
  is_default_route boolean not null default false,
  note_key text,                                 -- key into the message templates, not free text
  eta_days int,
  expected_done date,
  timeline jsonb not null default '[]',
  is_mock boolean not null default true
);
create index if not exists cases_report on cases (report_id);

create table if not exists feedback (
  id bigserial primary key,
  answer_id text not null,
  rating text not null check (rating in ('up','down')),
  comment text,
  created_at timestamptz not null default now()
);

-- One row per day: how many chat requests the app has answered. Caps model spend on a public demo.
create table if not exists usage_daily (
  day date primary key,
  chat_requests int not null default 0
);
-- Voice transcription secrets minted per day (each one can open a paid realtime session).
alter table usage_daily add column if not exists voice_sessions int not null default 0;
-- LINE requests answered per day (separate cap from chat_requests).
alter table usage_daily add column if not exists line_requests int not null default 0;

-- LINE conversation state, one row per LINE user (hashed key).
create table if not exists line_threads (
  user_key text primary key,
  history jsonb not null default '[]',
  district text,
  report_id text,
  place_question text,
  updated_at timestamptz not null default now()
);

-- Webhook event ids already handled, so LINE redeliveries are ignored.
create table if not exists line_events (
  event_id text primary key,
  created_at timestamptz not null default now()
);

-- Saved profile used to prefill forms. One row per owner (HMAC of a random cookie token on the web, or of the LINE user id).
-- fields_enc is AES-256-GCM (iv | tag | ciphertext) of the profile JSON, keyed by PROFILE_ENC_KEY; nothing readable is stored.
-- Hackathon scope: consent is a recorded checkbox only. PDPA review (retention, DSAR, DPO) is still to do.
create table if not exists profiles (
  owner_key text primary key,
  fields_enc bytea not null,
  consented_at timestamptz not null,
  consent_version text not null,
  updated_at timestamptz not null default now()
);
