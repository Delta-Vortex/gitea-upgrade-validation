# SQL Reconciliation (QA-014)

The queries compare three sources, independently of the API of Gitea:

1. **Records:** `issue`, `comment`, `issue_content_history`, `repository`
2. **Recorded events:** `hook_task`, written by Gitea for every event
3. **Received events:** the journal of the test receiver

## Queries

| File in `sql/integration/` | Question | No discrepancy means |
|---|---|---|
| `01-payload-vs-records.sql` | Do identifiers, repository, status, title and text match the records? | No rows |
| `02-activity-vs-events.sql` | Is there an event for every activity? | `missing = 0` and `unclear = 0` in every row |
| `03-activity-without-event.sql` | Which activities have no event at all? | Information only |
| `04-delivery-status.sql` | What was not delivered, why, and is it recovered? | No rows, or only `recovered = true` |
| `05-repeated-events.sql` | Which content exists more than once? | No rows |
| `06-delivery-order.sql` | Did a newer event end before an older one? | No rows |
| `07-received-vs-records.sql` | Does the receiver have the same information as Gitea? | No rows |
| `08-mirror-vs-records.sql` | Is a downstream copy of the issues correct: status, title, due date, deleted issues? | No rows |

Files 01 to 06 only need the database of Gitea. 07 needs a list of the received events and 08 the downstream copy.

Integration Engineering runs the daily reconciliation. In production, the queries need an approved read-only account, a replica or an export. QA has no direct access and validates them only in the test environment.

## How to read the results

**02 covers all issues of the repository**, also those that are older than the webhook. It compares the activity since the creation of the webhook, or since `from`.

| Column | Meaning | Action |
|---|---|---|
| `missing` | Certain. There is no event at the time of an activity. A replay of another event does not change this | Read the issue through the API |
| `unclear` | Cannot be decided. Events with identical content exist, from a replay or from several changes in the same second, and one of them can stand for a missing event | The same. It is never reported as complete |
| `first_gap` | Time of the first activity without an event, UTC | - |

**The window must be shorter than seven days.** Gitea then deletes the records of all deliveries, also of the successful ones, and older activity would be reported as missing. For a daily run, use `from` with the start of the last run minus a few minutes.

04 and 07 also report `unclear` when fewer deliveries succeeded than failed for the same content.

## Read-only access

The queries run as the database user `reconciler`. It may only read, only some columns of `webhook`, and neither the secret nor the authorization header. The test SQL-03 proves that changes and secrets are refused. `createReadOnlyRole()` in `support/reconciliation.ts` contains the commands.

By hand, on an installation that `npm run integrate -- --keep` has left running:

```bash
docker exec -i gitea-upgrade-db-1 psql -U reconciler -d gitea -v hook_id=1 < sql/integration/04-delivery-status.sql

# 02 also needs the start of the window, here the last 25 hours. 0 = since the creation of the webhook
docker exec -i gitea-upgrade-db-1 psql -U reconciler -d gitea -v hook_id=1 -v from=$(( $(date +%s) - 90000 )) < sql/integration/02-activity-vs-events.sql
```

`npm run clean` removes the installation. The test suite uses write access only in REC-08, API-04 and API-05: they make records of deliveries older to test the clean-up.

## Results

| Scenario | Test | Result |
|---|---|---|
| Mixed work of two people on six issues: 38 events, one worker | SQL-01 | No discrepancy in 01, 02, 05 and 07 |
| The same with four workers | SQL-01 | Nothing missing, altered or repeated. Only the order may differ |
| 40 rapid status changes | ORD-03 | 20 closed, 20 reopened, 1 opened in the records and in the events |
| 12 simultaneous status changes and 12 comments | ORD-04 | Records and events agree, also for refused changes |
| Special characters, private repositories, an organization, a new repository name | PAY-01 to PAY-03 | No discrepancy. Received content identical (MD5) |
| Outage with 15 events | REC-01 | 15 `missing`, after the replay 0 |
| Answer too late, then replay | REC-03 | `repeated: 2 times with 2 delivery IDs` |
| Old event replayed last | REC-04 | `wrong final status: received closed, record open` |
| Webhook deactivated for one change | REC-07 | 02 finds `closed`: 1 record, 0 events. 04 finds nothing |
| Issues older than the webhook: six activities with events, the same six without | SQL-04 | Nothing reported for the first issue. All six reported as missing for the second. Activity before the webhook is not reported |
| A `closed` and a `created` event are missing, other events of the same kind are replayed twice | SQL-05 | Both stay `missing = 1` |
| Events before the window, a gap inside it | SQL-06 | The gap is found |
| Two identical events of the same second, only one is replayed | SQL-07 | 02, 04 and 07 report `unclear` |
| Copy kept through the API: due dates, outage, redirect, deactivated webhook, lost subscription, deleted issue, failed and overlapping reads | API-01 to API-16 | 08 finds every difference before the read, and none afterwards |
| Failure older than seven days | REC-08 | 02 finds the missing event. 04 finds nothing any more |

**Do the queries notice a problem?** SQL-02 changes a correct journal and expects each kind of discrepancy: missing, repeated, altered, unknown, out of order, wrong final status.

## Limits

- Gitea stores no link between a replay and its original. The queries compare the content. Two real changes with identical content in the same second look like a replay. If one of them was delivered and the other one failed, 04 shows `recovered`, and only 02 reports `unclear`.
- 02 accepts one second of difference between a record and its event. A missing event is therefore only `unclear` if the same activity happened again on the same issue within about one second.
- 02 is reliable for the time of the window, not for the complete past.
- 02 does not cover labels and milestones, and Gitea keeps only a limited history of edited texts.
- An event that was lost in a redirect is "delivered" for 04 (BUG-017). Only 07 or 08 finds it.
- The queries were written for PostgreSQL and the tables of 1.25.5. They were not measured on a large database.
