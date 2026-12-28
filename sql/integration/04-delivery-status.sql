-- INT-005: which events were not delivered, and which of them are still missing downstream?
-- outcome:   delivered    the receiver answered with 2xx. After a redirect this can be wrong (BUG-017)
--            failed       error status, timeout or no connection. Gitea never tries again
--            interrupted  Gitea ended during the delivery. Also never tried again
--            waiting      not tried yet, or being delivered at this moment
-- recovered: a later delivery of the same content succeeded. Gitea stores no link between a replay and
--            its original, so this compares the content.
-- unclear:   more failures of this content than later successes. Either a replay has failed too, or two
--            real events of the same second were identical and only one is recovered. Compare the current
--            status, see 08.
-- Result: one row for each record that was not delivered. No rows = nothing to do.
with task as (
  select id, uuid, event_type, md5(payload_content) as content, payload_content::jsonb as p, is_delivered, is_succeed, delivered,
    case when is_succeed then 'delivered' when not is_delivered then 'waiting'
      when coalesce(response_content, '') = '' then 'interrupted' else 'failed' end as outcome,
    nullif(response_content, '')::jsonb as response
  from hook_task where hook_id = :hook_id
)
select t.id as task, t.uuid, t.event_type, t.p ->> 'action' as action, (t.p #>> '{issue,number}')::int as issue, t.outcome,
  (t.response ->> 'status')::int as status, case when t.response ->> 'status' = '0' then t.response ->> 'body' end as reason,
  exists (select from task later where later.content = t.content and later.id > t.id and later.is_succeed) as recovered,
  exists (select from task later where later.content = t.content and later.id > t.id and later.is_succeed)
    and (select count(*) filter (where not s.is_succeed) > count(*) filter (where s.is_succeed and s.id > t.id)
      from task s where s.content = t.content) as unclear,
  to_char(to_timestamp(t.delivered / 1e9) at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS') as time_utc
from task t where t.outcome <> 'delivered'
order by t.id;
