-- Store only opaque session token digests. A staff change revokes sessions
-- even if that account is later reactivated or returns to the same role.
create table if not exists tarnfield.staff_sessions (
  token_hash text primary key check(token_hash ~ '^[a-f0-9]{64}$'),
  staff_id uuid not null references tarnfield.staff(id) on delete cascade,
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null default now()+interval '8 hours',
  check (expires_at > issued_at and expires_at <= issued_at+interval '8 hours')
);
create index if not exists staff_session_owner on tarnfield.staff_sessions(staff_id);
create index if not exists staff_session_expiry on tarnfield.staff_sessions(expires_at);

create or replace function tarnfield.end_staff_sessions() returns trigger
language plpgsql as $$
begin
  delete from tarnfield.staff_sessions where staff_id=old.id;
  return new;
end $$;
create or replace trigger end_sessions after update of active,role,access_hash on tarnfield.staff
  for each row when (old.active is distinct from new.active
    or old.role is distinct from new.role or old.access_hash is distinct from new.access_hash)
  execute function tarnfield.end_staff_sessions();
