-- INT-005, INT-009: is a downstream copy of the issues correct?
-- :mirror is the copy as JSON: issue_id, number, title, state, due (seconds since 1970, null without).
-- For the repository of the webhook. Does not need the recorded events, so it also works after the
-- clean-up of hook_task.
-- Result: one row for each wrong field, missing issue or deleted issue that still exists. No rows = correct.
with mirror as (
  select * from json_to_recordset(:'mirror') as m (issue_id bigint, number bigint, title text, state text, due bigint)
), record as (
  select i.id as issue_id, i.index as number, i.name as title, case when i.is_closed then 'closed' else 'open' end as state,
    nullif(i.deadline_unix, 0) as due
  from issue i join webhook w on w.repo_id = i.repo_id and w.id = :hook_id where not i.is_pull
)
select coalesce(r.number, m.number) as issue, f.field, f.mirror, f.record
from record r full join mirror m using (issue_id)
cross join lateral (values
  ('exists', (m.number is not null)::text, (r.number is not null)::text),
  ('title', m.title, r.title), ('state', m.state, r.state), ('due date', m.due::text, r.due::text)
) f (field, mirror, record)
where f.mirror is distinct from f.record and (f.field = 'exists' or (m.number is not null and r.number is not null))
order by 1, 2;
