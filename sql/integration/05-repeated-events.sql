-- INT-006: which events exist more than once?
-- A replay has a new delivery ID and no reference to the original. Only the content is the same.
-- Result: one row for each content with more than one record.
select md5(payload_content) as content, min(event_type) as event_type, min(payload_content::jsonb ->> 'action') as action,
  count(*)::int as records, count(*) filter (where is_succeed)::int as successful, count(distinct uuid)::int as delivery_ids,
  min(id) as first_task, max(id) as last_task
from hook_task where hook_id = :hook_id
group by md5(payload_content) having count(*) > 1
order by first_task;
