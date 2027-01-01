-- An explicit grant is separate from underwriting roles. Only database
-- provisioning can grant it. Application administrators cannot manage peers.
create table if not exists tarnfield.administrators (
  staff_id uuid primary key references tarnfield.staff(id),
  granted_at timestamptz not null default now()
);
create table if not exists tarnfield.staff_history (
  id bigint generated always as identity primary key,
  actor_id uuid not null references tarnfield.staff(id),
  target_id uuid not null references tarnfield.staff(id),
  action text not null check(action in ('create','activate','deactivate','role','revoke')),
  previous_role text,
  next_role text not null,
  reason text not null check(length(btrim(reason)) between 1 and 500),
  at timestamptz not null default now()
);
create index if not exists staff_changes on tarnfield.staff_history(target_id,id);
create or replace trigger preserve_history before update or delete on tarnfield.staff_history
  for each row execute function tarnfield.reject_edits();
