-- Pilot mail has no network delivery worker. Keep receipts independent
-- from AI attempts and preserve each application in the same transaction.
create table if not exists tarnfield.mail_received (
 id uuid primary key,
 digest text not null unique,
 message_id text unique,
 sender text not null,
 subject text not null,
 reference text not null,
 filenames text[] not null,
 actor_id uuid not null references tarnfield.staff(id),
 received_at timestamptz not null default now()
);
create table if not exists tarnfield.mail_applied (
 mail_id uuid primary key references tarnfield.mail_received(id),
 review_id uuid not null unique references tarnfield.reviews(id),
 actor_id uuid not null references tarnfield.staff(id),
 reason text not null,
 applied_at timestamptz not null default now()
);
create table if not exists tarnfield.pilot_outbox (
 approval_id uuid primary key references tarnfield.broker_messages(id),
 recipient text not null,
 actor_id uuid not null references tarnfield.staff(id),
 recorded_at timestamptz not null default now()
);
create or replace trigger preserve_history before update or delete on tarnfield.mail_received
 for each row execute function tarnfield.reject_edits();
create or replace trigger preserve_history before update or delete on tarnfield.mail_applied
 for each row execute function tarnfield.reject_edits();
create or replace trigger preserve_history before update or delete on tarnfield.pilot_outbox
 for each row execute function tarnfield.reject_edits();
