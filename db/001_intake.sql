-- Additive pilot schema. The migration runner executes this file in a transaction.
create schema tarnfield;
create table tarnfield.staff (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  role text not null check (role in ('assistant','underwriter','senior','cuo','compliance')),
  access_hash text unique not null check (access_hash ~ '^[a-f0-9]{64}$'),
  active boolean not null default true
);

create table tarnfield.guide_versions (
  version text primary key,
  rules jsonb not null check (rules->>'version' is not null and rules->>'version' = version),
  recorded_at timestamptz not null default now()
);

create table tarnfield.submissions (
  id uuid primary key,
  number bigint generated always as identity unique,
  applicant text not null check (btrim(applicant) <> ''),
  broker text,
  effective_date date,
  reference text,
  received_at timestamptz not null default now(),
  created_by uuid not null references tarnfield.staff,
  fingerprint text not null unique
);
create index received_order on tarnfield.submissions(received_at,number);

create table tarnfield.documents (
  id uuid primary key,
  submission_id uuid not null references tarnfield.submissions,
  kind text not null check (kind in ('application','schedule','loss','note','other')),
  filename text not null,
  object_key text unique not null check (object_key = 'intake/' || submission_id || '/' || id),
  sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
  byte_length integer not null check (byte_length between 1 and 5242880),
  unique(submission_id,sha256),
  unique(submission_id,id)
);

create table tarnfield.reviews (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references tarnfield.submissions,
  revision integer not null check (revision > 0),
  guide_version text not null references tarnfield.guide_versions,
  reviewed_on date not null,
  packet jsonb not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  unique(submission_id,revision),
  unique(submission_id,id),
  check (result ? 'guideVersion' and result->>'guideVersion' = guide_version),
  check (result ? 'finding' and result->>'finding' in
    ('HOLD','STANDARD_REVIEW','SENIOR_REVIEW','CUO_REVIEW','REFERRAL_REQUIRED'))
);

-- A citation belongs to one specific review and document in the same case.
create table tarnfield.evidence (
  submission_id uuid not null,
  review_id uuid not null,
  document_id uuid not null,
  field text not null,
  value jsonb not null,
  locator text not null check (btrim(locator) <> ''),
  primary key (review_id,document_id,field),
  foreign key (submission_id,review_id) references tarnfield.reviews(submission_id,id),
  foreign key (submission_id,document_id) references tarnfield.documents(submission_id,id)
);
create table tarnfield.decisions (
  review_id uuid primary key references tarnfield.reviews,
  actor_id uuid not null references tarnfield.staff,
  actor_role text not null,
  action text not null check (action in ('quote','decline','refer')),
  reason text not null check (reason ~ '[^[:space:]]'),
  decided_at timestamptz not null default now()
);
-- A row represents human approval of this exact text. No mail delivery is implied.
create table tarnfield.broker_messages (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references tarnfield.reviews,
  body text not null check (body ~ '[^[:space:]]'),
  approved_by uuid not null references tarnfield.staff,
  approved_at timestamptz not null default now()
);
create table tarnfield.audit_events (
  id bigint generated always as identity primary key,
  review_id uuid not null references tarnfield.reviews,
  actor_id uuid not null references tarnfield.staff,
  event text not null,
  detail jsonb not null,
  occurred_at timestamptz not null default now()
);
create index audit_timeline on tarnfield.audit_events(review_id,id);

create function tarnfield.guard_decision() returns trigger language plpgsql as $$
declare
  r tarnfield.reviews%rowtype;
  tiv bigint;
  issued date;
  today date := (now() at time zone 'America/New_York')::date;
begin
  select role into new.actor_role from tarnfield.staff where id=new.actor_id and active;
  if new.actor_role is null or new.actor_role not in ('underwriter','senior','cuo') then
    raise exception 'Underwriter required';
  end if;
  select * into strict r from tarnfield.reviews where id=new.review_id;
  perform 1 from tarnfield.submissions where id=r.submission_id for update;
  if exists(select from tarnfield.reviews where submission_id=r.submission_id and revision>r.revision) then
    raise exception 'Review superseded';
  end if;
  issued := (r.packet#>>'{lossPeriod,issued}')::date;
  if r.result->>'finding'='HOLD' or jsonb_array_length(r.result->'issues') is distinct from 0
    or issued is null or issued not between today-90 and today then
    raise exception 'Review incomplete or expired';
  end if;
  if (r.result->>'finding'='REFERRAL_REQUIRED' or (r.result->>'requiresReferral')::boolean is distinct from false)
    and new.action <> 'refer' then raise exception 'Guide exception requires referral'; end if;
  if new.action='quote' then
    tiv := (r.result->>'propertyUSD')::bigint;
    if (r.packet->>'coverage' is distinct from 'gl' and coalesce(tiv,0)<=0)
       or (tiv>50000000 and new.actor_role <> 'cuo')
       or (tiv>10000000 and new.actor_role='underwriter') then
       raise exception 'Insufficient quoting authority';
    end if;
  end if;
  new.decided_at := now();
  return new;
end $$;
create trigger human_authority before insert on tarnfield.decisions
  for each row execute function tarnfield.guard_decision();

create function tarnfield.record_action() returns trigger language plpgsql as $$
begin
  if tg_table_name='decisions' then
    insert into tarnfield.audit_events(review_id,actor_id,event,detail)
      values(new.review_id,new.actor_id,'decision',to_jsonb(new));
  else
    if not exists(select from tarnfield.staff where id=new.approved_by and active and role <> 'compliance') then
      raise exception 'Approver required';
    end if;
    insert into tarnfield.audit_events(review_id,actor_id,event,detail)
      values(new.review_id,new.approved_by,'message_approved',jsonb_build_object('messageId',new.id));
  end if;
  return new;
end $$;
create trigger log_decision after insert on tarnfield.decisions for each row execute function tarnfield.record_action();
create trigger log_message after insert on tarnfield.broker_messages for each row execute function tarnfield.record_action();

create function tarnfield.reject_edits() returns trigger language plpgsql as $$
begin
  raise exception 'Append a new record to preserve the audit trail';
end $$;
do $$
declare t text;
begin
  foreach t in array array['guide_versions','submissions','documents','evidence','reviews','decisions','broker_messages','audit_events'] loop
    execute format('create trigger preserve_history before update or delete on tarnfield.%I for each row execute function tarnfield.reject_edits()', t);
  end loop;
end $$;
