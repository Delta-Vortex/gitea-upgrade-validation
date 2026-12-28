-- INT-003: has Gitea recorded one event for every activity in its own records?
-- The left side comes only from the issue tables, the right side only from the recorded events.
-- Every replay adds an event, so missing is negative after a replay.
-- Result: one row per issue and activity. missing <> 0 is a discrepancy.
with hook as (
  select id, repo_id, created_unix from webhook where id = :hook_id
), item as (
  select i.* from issue i join hook h on h.repo_id = i.repo_id where not i.is_pull and i.created_unix >= h.created_unix
), activity as (
  select id as issue_id, 'opened' as activity, 1 as records from item
  union all
  select c.issue_id, case c.type when 0 then 'comment created' when 1 then 'reopened' when 2 then 'closed'
      when 9 then 'assignee changed' when 10 then 'title or text edited' end, count(*)
  from comment c join item on item.id = c.issue_id where c.type in (0, 1, 2, 9, 10) group by 1, 2
  union all
  select h.issue_id, case when h.comment_id = 0 then 'title or text edited' else 'comment edited' end, count(*)
  from issue_content_history h join item on item.id = h.issue_id
  where not h.is_first_created and (h.comment_id = 0 or exists (select from comment c where c.id = h.comment_id))
  group by 1, 2
), expected as (
  select issue_id, activity, sum(records)::int as records from activity group by 1, 2
), event as (
  select t.id, t.payload_content::jsonb as p, t.event_type from hook_task t where t.hook_id = :hook_id and t.event_type like 'issue%'
), recorded as (
  select (p #>> '{issue,id}')::bigint as issue_id, case
      when event_type = 'issue_comment' then 'comment ' || (p ->> 'action')
      when event_type = 'issue_assign' then 'assignee changed'
      when p ->> 'action' = 'edited' then 'title or text edited'
      else p ->> 'action' end as activity, count(*)::int as events
  from event
  where event_type in ('issues', 'issue_assign', 'issue_comment')
    -- Events of a deleted comment have no record any more.
    and (event_type <> 'issue_comment' or exists (select from comment c where c.id = (p #>> '{comment,id}')::bigint))
  group by 1, 2
)
select coalesce(e.issue_id, r.issue_id) as issue_id, coalesce(e.activity, r.activity) as activity,
  coalesce(e.records, 0) as records, coalesce(r.events, 0) as events, coalesce(e.records, 0) - coalesce(r.events, 0) as missing
from expected e full join recorded r using (issue_id, activity)
where coalesce(r.activity, '') <> 'deleted' and (r.issue_id is null or r.issue_id in (select id from item))
order by 1, 2;
