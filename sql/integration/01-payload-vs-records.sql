-- INT-002: do the recorded events match the application records?
-- Every event: identifiers, repository, and a status that fits the action.
-- Newest event of an issue or comment: also status, title and text, because older events are allowed to
-- contain older values.
-- Result: one row for each wrong field. No rows = everything matches.
with event as (
  select t.id as task, t.event_type, t.payload_content::jsonb as p, w.repo_id as hook_repo
  from hook_task t join webhook w on w.id = t.hook_id
  where t.hook_id = :hook_id and t.event_type like 'issue%'
), numbered as (
  select *, (p #>> '{issue,id}')::bigint as issue_id, (p #>> '{comment,id}')::bigint as comment_id, p ->> 'action' as action,
    row_number() over (partition by p #>> '{issue,id}' order by task desc) = 1 as newest_of_issue,
    row_number() over (partition by p #>> '{comment,id}' order by task desc) = 1 as newest_of_comment,
    bool_or(event_type = 'issues' and p ->> 'action' = 'deleted') over (partition by p #>> '{issue,id}') as issue_deleted
  from event
), field as (
  select e.task, e.action, f.name, f.payload, f.record
  from numbered e
  left join issue i on i.id = e.issue_id
  left join repository r on r.id = e.hook_repo
  left join comment c on c.id = e.comment_id
  cross join lateral (values
    ('issue exists',        true, 'true', (i.id is not null)::text),
    ('issue number',        true, p #>> '{issue,number}', i.index::text),
    ('author',              true, p #>> '{issue,user,id}', i.poster_id::text),
    ('repository id',       true, p #>> '{repository,id}', i.repo_id::text),
    ('repository of the webhook', true, p #>> '{repository,id}', e.hook_repo::text),
    ('repository name',     newest_of_issue, p #>> '{repository,full_name}', r.owner_name || '/' || r.name),
    ('status',              newest_of_issue, p #>> '{issue,state}', case when i.is_closed then 'closed' else 'open' end),
    ('title',               newest_of_issue, p #>> '{issue,title}', i.name),
    ('text',                newest_of_issue, p #>> '{issue,body}', i.content),
    ('comment belongs to the issue', comment_id is not null and action <> 'deleted' and c.id is not null, e.issue_id::text, c.issue_id::text),
    ('comment text',        comment_id is not null and newest_of_comment and action <> 'deleted', p #>> '{comment,body}', c.content)
  ) f (name, applies, payload, record)
  where f.applies and not e.issue_deleted
  union all
  select task, action, 'status fits the action', p #>> '{issue,state}', case action when 'closed' then 'closed' else 'open' end
  from numbered where event_type = 'issues' and action in ('opened', 'closed', 'reopened')
)
select task, action, name as field, payload, record
from field where payload is distinct from record
order by task, name;
