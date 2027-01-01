-- OAuth consent belongs to a single, still-active admin session.
create table if not exists tarnfield.gmail_consent (
 session_hash text primary key references tarnfield.staff_sessions(token_hash) on delete cascade,
 state_hash text unique not null, expires_at timestamptz not null
);
create table if not exists tarnfield.gmail_link (
 singleton boolean primary key default true check(singleton),
 id uuid unique not null, account text not null, encrypted_refresh text not null,
 can_send boolean not null, connected_at timestamptz not null default now(),
 actor_id uuid not null references tarnfield.staff(id)
);
alter table tarnfield.mail_received add column if not exists gmail_key text;
create unique index if not exists gmail_receipt on tarnfield.mail_received(gmail_key) where gmail_key is not null;

-- One irreversible claim before calling Google. An uncertain outcome is
-- visible to staff and cannot be replayed on refresh or after a restart.
create table if not exists tarnfield.gmail_release (
 approval_id uuid primary key references tarnfield.broker_messages(id),
 actor_id uuid not null references tarnfield.staff(id), account text not null,
 recipient text not null, requested_at timestamptz not null default now()
);
create table if not exists tarnfield.gmail_accepted (
 approval_id uuid primary key references tarnfield.gmail_release(approval_id),
 provider_id text not null, recorded_at timestamptz not null default now()
);
create or replace trigger preserve_history before update or delete on tarnfield.gmail_release
 for each row execute function tarnfield.reject_edits();
create or replace trigger preserve_history before update or delete on tarnfield.gmail_accepted
 for each row execute function tarnfield.reject_edits();
