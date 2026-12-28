-- INT-003, INT-009: which activities in the records does Gitea never send as an event of their own?
-- A downstream service cannot learn about them through webhooks.
-- Result: one row per kind of activity in the repository of the webhook.
select case c.type when 16 then 'due date added' when 17 then 'due date changed' when 18 then 'due date removed'
    when 19 then 'dependency added' when 20 then 'dependency removed' when 23 then 'locked' when 24 then 'unlocked'
    when 36 then 'pinned' when 37 then 'unpinned' end as activity,
  count(*)::int as records
from comment c
join issue i on i.id = c.issue_id and not i.is_pull
join webhook w on w.repo_id = i.repo_id and w.id = :hook_id
where c.type in (16, 17, 18, 19, 20, 23, 24, 36, 37)
group by c.type order by c.type;
