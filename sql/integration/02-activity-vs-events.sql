-- INT-003: has Gitea recorded an event for every activity in its own records?
-- The left side comes only from the issue tables, the right side only from the recorded events.
-- Covers all issues of the repository, also those that are older than the webhook.
--
-- :from (seconds since 1970) is the start of the window, 0 for the creation of the webhook. The window
-- must be shorter than the time that Gitea keeps the events (seven days by default, also for successful
-- ones), otherwise everything older is reported as missing. Let two windows overlap a little.
--
-- Result: one row per issue and activity.
--   missing    certain: no event at the time of the activity, or fewer events than activities
--   unclear    cannot be decided here: events with identical content exist, from a replay or from several
--              changes in the same second. One of them can stand for a missing event
--   first_gap  time of the first activity without an event
-- missing = 0 and unclear = 0: complete. In all other cases compare the current status, see 08.
with hook as (
  select id, repo_id, greatest(created_unix, :from) as start from webhook where id = :hook_id
), item as (
  select i.id, i.created_unix, h.start from issue i join hook h on h.repo_id = i.repo_id where not i.is_pull
), record as (
  select id as issue_id, 'opened' as activity, null::bigint as comment_id, created_unix as at from item where created_unix >= start
  union all
  select c.issue_id, case c.type when 0 then 'comment created' when 1 then 'reopened' when 2 then 'closed'
      when 9 then 'assignee changed' when 10 then 'title or text edited' end, case when c.type = 0 then c.id end, c.created_unix
  from comment c join item on item.id = c.issue_id where c.type in (0, 1, 2, 9, 10) and c.created_unix >= item.start
  union all
  select h.issue_id, case when h.comment_id = 0 then 'title or text edited' else 'comment edited' end, nullif(h.comment_id, 0), h.edited_unix
  from issue_content_history h join item on item.id = h.issue_id
  where not h.is_first_created and h.edited_unix >= item.start
    and (h.comment_id = 0 or exists (select from comment c where c.id = h.comment_id))
), task as (
  select t.id, t.event_type, t.payload_content::jsonb as p, md5(t.payload_content) as content
  from hook_task t where t.hook_id = :hook_id and t.event_type in ('issues', 'issue_assign', 'issue_comment')
), named as (
  select (p #>> '{issue,id}')::bigint as issue_id, (p #>> '{comment,id}')::bigint as comment_id, content, case
      when event_type = 'issue_comment' then 'comment ' || (p ->> 'action')
      when event_type = 'issue_assign' then 'assignee changed'
      when p ->> 'action' = 'edited' then 'title or text edited'
      else p ->> 'action' end as activity,
    extract(epoch from (coalesce(p #>> '{comment,updated_at}', p #>> '{issue,updated_at}'))::timestamptz)::bigint as at
  from task
), event as (
  select n.issue_id, n.activity, n.comment_id, n.content,
    case when n.at > 0 then n.at else item.created_unix end as at -- BUG-020: 1970
  from named n join item on item.id = n.issue_id
  where n.activity <> 'deleted' and case when n.at > 0 then n.at else item.created_unix end >= item.start
    -- Events of a deleted comment have no record any more.
    and (n.comment_id is null or exists (select from comment c where c.id = n.comment_id))
), recorded as (
  select issue_id, activity, count(*)::int as records,
    -- A clock tick can lie between the record and its event, so one second of difference is accepted.
    count(*) filter (where not matched)::int as without_event, min(at) filter (where not matched) as first_gap
  from (
    select r.*, exists (select from event e where e.issue_id = r.issue_id and e.activity = r.activity
      and e.comment_id is not distinct from r.comment_id and abs(e.at - r.at) <= 1) as matched
    from record r
  ) r group by 1, 2
), received as (
  select issue_id, activity, count(*)::int as events, count(distinct content)::int as contents from event group by 1, 2
), compared as (
  select coalesce(r.issue_id, e.issue_id) as issue_id, coalesce(r.activity, e.activity) as activity, coalesce(r.records, 0) as records,
    coalesce(e.events, 0) as events, coalesce(e.contents, 0) as contents, r.first_gap,
    greatest(coalesce(r.without_event, 0), coalesce(r.records, 0) - coalesce(e.events, 0)) as missing
  from recorded r full join received e using (issue_id, activity)
)
select issue_id, activity, records, events, missing, greatest(records - contents - missing, 0) as unclear,
  to_char(to_timestamp(first_gap) at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS') as first_gap
from compared order by issue_id, activity;
