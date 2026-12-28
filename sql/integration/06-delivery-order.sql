-- INT-006, INT-007: were the events of an issue completed in the order in which they were created?
-- The ID of the record is the order of creation, "delivered" is the end of the delivery.
-- Result: one row for each delivery that ended before an older one of the same issue. No rows = in order.
with task as (
  select id, delivered, payload_content::jsonb as p from hook_task where hook_id = :hook_id and is_succeed and event_type like 'issue%'
)
select newer.id as task, newer.p ->> 'action' as action, newer.p #>> '{issue,state}' as state,
  max(older.id) as overtaken_task, round(max(older.delivered - newer.delivered) / 1e6)::int as milliseconds
from task newer join task older on older.p #>> '{issue,id}' = newer.p #>> '{issue,id}' and older.id < newer.id and older.delivered > newer.delivered
group by newer.id, 2, 3 order by newer.id;
