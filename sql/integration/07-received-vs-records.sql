-- INT-009: does the downstream side have the same information as Gitea?
-- :received is the journal of the receiver as JSON: position, uuid, md5 of the event, issue_id, action,
-- state. It only contains events that the receiver has processed.
-- Result: one row for each discrepancy. No rows = both sides agree.
--   missing              recorded by Gitea, never processed downstream. detail = what Gitea believes
--   unclear              fewer received than recorded events with this content: a replay that failed too, or
--                        a missing event that is hidden by an identical one of the same second
--   altered              the received content differs from the recorded content
--   unknown              received, but Gitea has no record
--   repeated             the same content was processed more than once
--   out of order         processed after a newer event of the same issue
--   wrong final status   the event that arrived last says something else than the issue record
with received as (
  select * from json_to_recordset(:'received') as r (position int, uuid text, md5 text, issue_id bigint, action text, state text)
), task as (
  select id, uuid, md5(payload_content) as md5, payload_content::jsonb as p, is_delivered, is_succeed
  from hook_task where hook_id = :hook_id and event_type like 'issue%'
), arrived as (
  select r.*, t.id as task from received r left join task t using (uuid)
), last_event as (
  select distinct on (issue_id) issue_id, action, state from received where issue_id is not null order by issue_id, position desc
)
select 'missing' as discrepancy, t.id as task, (t.p #>> '{issue,id}')::bigint as issue_id, t.p ->> 'action' as action,
  case when t.is_succeed then 'recorded as delivered' when t.is_delivered then 'recorded as failed' else 'waiting' end as detail
from task t where not exists (select from received r where r.uuid = t.uuid)
  -- A failed delivery is covered by a later one with the same content, a "successful" one is not.
  and (t.is_succeed or not exists (select from arrived a where a.md5 = t.md5 and a.task > t.id))
union all
select 'unclear', min(t.id), min((t.p #>> '{issue,id}')::bigint), min(t.p ->> 'action'), count(*) || ' failed, ' || covered.later || ' received later'
from task t
cross join lateral (select count(*) as later from arrived a where a.md5 = t.md5
  and a.task > (select min(f.id) from task f where f.md5 = t.md5 and not f.is_succeed and not exists (select from received r where r.uuid = f.uuid))) covered
where not t.is_succeed and not exists (select from received r where r.uuid = t.uuid) and covered.later > 0
group by t.md5, covered.later having count(*) > covered.later
union all
select 'altered', a.task, a.issue_id, a.action, a.md5 || ' instead of ' || t.md5
from arrived a join task t on t.id = a.task where t.md5 <> a.md5
union all
select 'unknown', null, issue_id, action, uuid from arrived where task is null
union all
select 'repeated', min(a.task), min(a.issue_id), min(a.action), count(*) || ' times with ' || count(distinct a.uuid) || ' delivery IDs'
from arrived a group by a.md5 having count(*) > 1
union all
select 'out of order', late.task, late.issue_id, late.action, 'after task ' || max(early.task)
from arrived late join arrived early on early.issue_id = late.issue_id and early.position < late.position and early.task > late.task
group by late.task, late.issue_id, late.action
union all
select 'wrong final status', null, i.id, l.action, 'received ' || l.state || ', record ' || case when i.is_closed then 'closed' else 'open' end
from last_event l join issue i on i.id = l.issue_id where l.state <> case when i.is_closed then 'closed' else 'open' end
order by 1, 2;
