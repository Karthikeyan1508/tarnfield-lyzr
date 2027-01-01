import { warningDays } from "../ownership.ts"
import {
  database,
  decisionReviewSQL,
  ownerEventsSQL,
  IntakeFailure,
} from "./workspace.ts"
import { workflowActivitySQL } from "./workflow-monitor.ts"
import { caseFilters, pageSize, type Operations } from "../operations.ts"

// Each submission contributes once. The current evidence can be newer than
// the human referral, whose assignment and resolution stay on its first review.
export async function operations(
  filter = "all",
  page = 0,
  staffId: string | null = null,
  limit = pageSize
): Promise<Operations> {
  if (
    !Object.hasOwn(caseFilters, filter) ||
    !Number.isSafeInteger(page) ||
    page < 0 ||
    page > 1000000
  )
    throw new IntakeFailure("Choose a case group and a valid page.")
  const [row] = await database().query(
    `
  with ${workflowActivitySQL},
  clock as (select (now() at time zone 'America/New_York')::date as today),
  current_cases as (
    select s.id, s.number, s.received_at, s.reference, s.applicant, r.revision,
      case when $1='referred' and d.action='refer' then d.reason end as reason,
      r.result->>'finding' as finding, r.result->>'authority' as authority,
      coalesce(r.result->'issues' ? 'VALUE_CONFLICT', false) as conflict,
      (r.result->>'propertyUSD')::bigint as property,
      case when (r.result->>'propertyUSD')::bigint>0 then (
        select case when count(distinct state)>1 then 'Multiple states'
          when count(*)=count(nullif(trim(state),'')) then min(state) end
        from jsonb_array_elements_text(r.packet->'states') as states(state)
      ) end as region,
      case when d.action is null then owner.name end as owner,
      case when d.action is null then owner.id::text end as owner_id,
      (d.action is null and handoff.detail->>'ownerId' is not null and owner.id is null)
      or (coalesce(h.event='referral_assigned',false) and eligible.id is null) as inactive,
      case when d.action is null then handoff.occurred_at when h.event='referral_assigned' then h.occurred_at end as assigned,
      case when (r.packet#>>'{lossPeriod,issued}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
           and not coalesce(r.result->'issues' ?| array['INVALID_LOSS_DATES','MISSING_LOSS_RUNS'],false) then
        90-(today-(r.packet#>>'{lossPeriod,issued}')::date)
        when r.result->'issues' ? 'STALE_LOSS_REPORT' then -1 end as remaining,
      coalesce(d.action='refer',false) as referred,
      coalesce(h.detail->>'action',d.action) as action,
      case when d.action='refer' then h.occurred_at else d.decided_at end as handled,
      case when h.event='referral_assigned' then h.detail->>'assignee'
        when h.event='referral_resolved' then h.detail->>'actor'
        when d.action<>'refer' then staff.name end as reviewer,
      case when h.event='referral_assigned' then eligible.id::text
        when h.event='referral_resolved' then h.actor_id::text
        when d.action<>'refer' then d.actor_id::text end as reviewer_id
    from tarnfield.submissions s cross join clock
    join lateral (select id,submission_id,packet,result,revision from tarnfield.reviews
      where submission_id=s.id order by revision desc limit 1) r on true
    left join tarnfield.decisions d on d.review_id=${decisionReviewSQL}
    left join lateral (${ownerEventsSQL} order by e.id desc limit 1) handoff on d.action is null
    left join tarnfield.staff owner on owner.id=(handoff.detail->>'ownerId')::uuid and owner.active and owner.role in ('underwriter','senior','cuo')
    left join tarnfield.staff staff on staff.id=d.actor_id
    left join lateral (select event,detail,actor_id,occurred_at from tarnfield.audit_events
      where review_id=d.review_id and event in ('referral_resolved','referral_assigned')
      order by id desc limit 1) h on d.action='refer'
    left join tarnfield.staff eligible on eligible.id::text=h.detail->>'assigneeId' and eligible.active and eligible.role in ('senior','cuo')
  ), classified as (
    select *,coalesce(action,case when finding='HOLD' or remaining<0 then 'held' else 'ready' end) as stage,
      coalesce(remaining<0,false) and (action is null or action='refer') as expired,
      coalesce(remaining between 0 and ${warningDays},false) and (action is null or action='refer') as expiring,
      coalesce((action is null and owner_id=$4::text) or (action='refer' and reviewer_id=$4::text),false) as personal,
      case when action in ('quote','decline') then extract(epoch from handled-received_at) end as elapsed
    from current_cases
  ), workload as (
    select *,personal or expired or expiring or inactive as notice from classified
  ), matching as (
    select * from workload where $1='all'
      or ($1='mine' and personal) or ($1='alerts' and notice)
      or ($1='expiring' and expiring) or ($1='unassigned' and action is null and owner_id is null) or stage=$1
      or ($1='conflicts' and conflict and stage='held') or ($1='expired' and expired)
      or ($1='referred' and referred)
  ), dates as (
    select today-i as day from clock,generate_series(0,29) as days(i)
  ), daily as (
    select day::text as day,coalesce(received,0) as received,seconds from dates
    left join (select (received_at at time zone 'America/New_York')::date as day,
      count(*) as received from classified group by 1) starts using(day)
    left join (select (handled at time zone 'America/New_York')::date as day,
      round(avg(elapsed)) as seconds from classified where elapsed is not null group by 1) ends using(day)
  ), exposure as (
    select coalesce(region,'Unallocated') as region, sum(property) as amount, count(*) as cases
    from classified where stage in ('held','ready','refer') and property>0 and not conflict
    group by 1 order by amount desc, region
  ), reviewers as (
    select coalesce(max(coalesce(reviewer,owner)),'Unassigned') as name,
      count(*) filter(where action is null) as owned,
      count(*) filter(where stage='refer') as pending,
      count(*) filter(where stage in ('quote','decline')) as decisions
    from classified group by coalesce(reviewer_id,owner_id)
    order by pending desc, decisions desc, name
  ), listed as (
    select id as submission, 'IN-'||number as id,applicant as name,reference,revision,
      received_at as received,stage,expired,conflict,reason,reviewer,authority,owner,inactive,assigned,personal,
      case when action is null or action='refer' then remaining end as remaining,
      finding='REFERRAL_REQUIRED' as exception
    from matching order by case when $1 in ('mine','alerts','expiring') then remaining end asc nulls last,
      case when $1='alerts' then assigned end desc nulls last,received_at,number limit $2 offset $3
  )
  select json_build_object(
    'observed',now(), 'total',count(*),
    'mine',count(*) filter(where personal),
    'alerts',count(*) filter(where notice),
    'unassigned',count(*) filter(where action is null and owner_id is null),
    'expiring',count(*) filter(where expiring),
    'held',count(*) filter(where stage='held'),
    'ready',count(*) filter(where stage='ready'),
    'refer',count(*) filter(where stage='refer'),
    'quote',count(*) filter(where stage='quote'),
    'decline',count(*) filter(where stage='decline'),
    'conflicts',count(*) filter(where conflict and stage='held'),
    'expired',count(*) filter(where expired),
    'referred',count(*) filter(where referred),
    'turnaround',round(avg(elapsed)),
    'days',(select json_agg(daily order by day) from daily),
    'property',coalesce((select json_agg(exposure) from exposure),'[]'),
    'reviewers',coalesce((select json_agg(reviewers) from reviewers),'[]'),
    'flows',(select json_build_object(
      'completed',count(*) filter(where status='completed'),
      'failed',count(*) filter(where status='failed'),
      'interrupted',count(*) filter(where status='interrupted'),
      'active',count(*) filter(where status in ('queued','running'))
    ) from activity),
    'matches',(select count(*) from matching),
    'cases',coalesce((select json_agg(listed) from listed),'[]')
  ) as snapshot from workload`,
    [filter, limit, page * limit, staffId]
  )
  return row.snapshot
}
