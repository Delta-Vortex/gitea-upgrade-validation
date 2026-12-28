# Event Delivery and Recovery (QA-014)

How Gitea 1.25.5 really delivers webhooks. Every statement was observed with a controlled receiver. The number in brackets is the automated test, M-xx a [manual case](EXECUTION-REPORT.md#manual-investigation).

## Delivery guarantees

The [documentation](https://docs.gitea.com/usage/repository/webhooks/) describes the delivery ID as a UUID for each attempt, and a replay by hand. It does not mention retries, order, duplicates or the time limit.

| Question | Observed behaviour |
|---|---|
| Automatic retry? | **No.** One attempt. Nothing more within 30 seconds or after a restart, also not with `Retry-After` (FAIL-01) |
| What is a success? | Every status 2xx, also at the end of a redirect (FAIL-04, BUG-017) |
| Time limit | 5 seconds, the default of Gitea (FAIL-01) |
| Exactly once? | **No.** Gitea itself sent nothing twice. Every replay is a second delivery (REC-02, REC-03) |
| Order? | **Not guaranteed.** See below |
| Delay in normal operation | At most 0.8 seconds for single events, 1.7 seconds in a burst of 41. The limit is 10 (ORD-03, ORD-05) |

## The reported symptoms

The production receiver and its logs were not available. These causes were reproduced, but which of them happened in production is unknown.

| Symptom | Reproduced cause | Origin |
|---|---|---|
| Missing status changes | A failed delivery is never repeated (FAIL-01) | Delivery |
| | An edit through the API removed the subscription (BUG-016) | Gitea |
| | A redirect lost the event, recorded as delivered (BUG-017) | Gitea and the address of the receiver |
| | The webhook was deactivated for a while (REC-07) | Configuration |
| Duplicates after failures | The receiver processed the event but answered after 5 seconds. The replay is correct for Gitea and a duplicate for the receiver (REC-03) | Delivery and slow receiver |
| Wrong status after consecutive updates | With several workers, a newer event overtakes a slower one (ORD-02) | Delivery |
| | A replayed old event arrives last (REC-04) | Recovery procedure |
| Missing after an outage | Failed events are not sent when the receiver returns (FAIL-02) and are deleted after seven days (REC-08) | Delivery |

The records of Gitea themselves were always complete: every change of an issue in the database had its event, except the activities listed under "Never sent".

## Order

| Situation | One worker | Four workers |
|---|---|---|
| 40 rapid status changes | In order | Up to 23 of 41 events arrived after a newer one, different in every run |
| Slow answer to `closed`, then `reopened` | In order | `closed` is processed last, although the issue is open |
| Restart with waiting events | **Order can change**: seen in 3 of 9 runs | Not tested |

The default is half of the CPU cores, at most ten. A server with four or more cores therefore has several workers. The effective number is on the page "Monitoring > Queues" for `webhook_sender` (ORD-01).

**The receiver cannot restore the order from the event:**

- There is no sequence number.
- `updated_at` has only seconds. 41 events had two or three different values.
- Different events can have identical content. The 41 events had five to seven different contents.

**One worker is not free of risk.** Three hanging deliveries delayed the webhook of a different repository by 15.3 seconds (FAIL-05). This is more than the limit of 10 seconds.

## Failures and recovery

| Situation | Can it be found? | Can it be recovered? |
|---|---|---|
| Error status, timeout, no connection | Yes, with the reason. On the web page only among the newest ten (RISK-01) | Yes, by a replay |
| Crash or restart during a delivery | Yes, as failed without a reason. The dot in the list stays green | Yes, by a replay |
| Waiting during a crash or restart | Not necessary, they are sent after the start (REC-05, REC-06) | - |
| Redirect 301, 302, 303 | **No** (BUG-017) | **Through the API: yes** (API-06) |
| Deactivated webhook | **Only by comparing** issues and events, 02-activity-vs-events.sql | Not by a replay. **Through the API: yes** (API-06) |
| Subscription lost through the API | The same | Not by a replay. **Through the API: yes** (API-06) |
| Failed more than seven days ago | The same. The daily clean-up deletes it (REC-08) | Not by a replay. **Through the API: yes** (API-05) |

Gitea sends no message about a failed delivery.

## Recovery procedure

Tested with an outage of 15 events: all recovered in about one second, nothing missing afterwards (REC-01).

1. Make sure that the receiver works. Keep the webhook active: events of a deactivated webhook are not recorded.
2. List the failures with [04-delivery-status.sql](../../sql/integration/04-delivery-status.sql).
3. Replay every row with `recovered = false`, **oldest first**. On the web page with the button of the delivery. For those that are not listed there, with the same request as the button: `POST /{owner}/{repo}/settings/hooks/{id}/replay/{uuid}` in a signed-in session. This address is not part of the documented API.
4. Run 04 again. No row may have `recovered = false`.
5. Read the current status of the affected issues from Gitea. A replay contains the **old** status and can overwrite a newer one (REC-04).

Do this within seven days, or raise `OLDER_THAN` in the section `cron.cleanup_hook_task_table`.

## Never sent

Due date, lock and pin change an issue without an event (EVT-06). According to the source code the same is true for dependencies and a renamed label. The reporting service needs the current due date, so webhooks alone are not sufficient. See below.

## Reconciliation through the API

Integration Engineering treats the API as the source of the current status. A small copy of the issues (`support/issue-mirror.ts`) was kept this way to check that it works, with one and with four workers. The copy was compared with the database by [08-mirror-vs-records.sql](../../sql/integration/08-mirror-vs-records.sql) every time. It is not the production receiver.

| Method | Request | Finds | Does not find |
|---|---|---|---|
| **After every event** | `GET /repos/{owner}/{repo}/issues/{number}` | The current status, title and due date, also after late, repeated and overtaken events (API-10) | Changes without an event |
| **Read of the changes** | `GET /repos/{owner}/{repo}/issues?type=issues&state=all&since=...` | New and changed issues, **including the due date** (API-01, API-03) | Deleted issues |
| **Complete read** | The same without `since`, all pages | Everything, also deleted issues and losses that Gitea does not record (API-05, API-06) | - |

**Can it compensate for the missing due date events? Yes.** Adding, changing and removing a due date were all found by the read of the changes. Between two reads the due date can be outdated, unless another event of the issue arrives: every event contains the current due date (API-02).

**Outage of 24 hours.** The failed events are still there and can be replayed (API-04). For the current status, a complete read is simpler and does not depend on the seven days: it restored the copy after the failed events were deleted (API-05). The age was simulated by changing the time of the records.

### What cannot be recovered

The API restores the **current state**. It does not restore the **complete history of the events**. In test API-16, 11 events of an outage were lost. Afterwards:

| Information | After the events are lost |
|---|---|
| Current status, title and due date of every issue, and which issues exist | Restored by a complete read (checked with SQL) |
| Current text of issues, existing comments with their current text | Can be read from the API (API-09, API-16) |
| Earlier changes of status and title, with time and person | Can be read from the timeline of the issue, as long as the issue exists (API-09, API-16) |
| Earlier texts of issues and comments | **Lost** |
| Comments that were created and deleted | **Lost** |
| Issues that were created and deleted | **Lost**. That a known issue was deleted is noticed, but not when or by whom |
| The events themselves: content at that time, delivery ID, order | **Lost** |

As long as the failed deliveries are still recorded (seven days), a replay delivers the original events. That is the only way to recover the complete events, and it does not include events that were never recorded (RISK-07, BUG-016) or that are recorded as delivered (BUG-017).

### Suggested procedure

1. After every event, read the issue. If the read fails, the next event or the next read of the changes must correct it. One failed or hanging request must not block later ones (API-11).
2. Read the changes regularly, with a small overlap, because `since` works with whole seconds. The interval decides how old a due date can be. After a failure, repeat it with the **same** start time (API-12).
3. Once a day, after an outage, after a restart and after every change of the webhook: a complete read. Remove an issue only after a request of its own has confirmed that it is deleted.
4. **Reads that overlap must not replace each other.** The answer of a long read can be older than an event that arrived in the meantime. `updated_at` cannot decide this, because it has only seconds. The copy therefore ignores an answer if another read of the same issue ended after this one had begun, and reads the issue again (API-13 to API-15).

A token with the permission `read:issue` is sufficient, also for a private repository of its owner (API-08). A complete read of 120 issues took 4 requests and less than one second. Larger numbers were not measured.

## What the receiver needs

| Safeguard | Because |
|---|---|
| Treat an event as a hint and read the current issue from the API, instead of applying the status in the event | Order, duplicates and replays then no longer matter (API-10) |
| Do not use `X-Gitea-Delivery` alone to find duplicates | A replay has a new ID, and no header marks it as a replay (REC-02) |
| Do not drop events only because their content is identical | Two real changes in the same second can look the same |
| Store the event, answer with 2xx at once, and process it afterwards | Limit of 5 seconds, and slow receivers delay other webhooks |
| Never redirect | BUG-017 |
| Check the signature with the raw body, before reading the JSON. For a form body with the field `payload`. Refuse empty signatures | Without a secret, the headers exist but are empty (SIG-01 to SIG-03) |
| Distinguish events with `X-Gitea-Event-Type` | `X-Gitea-Event` is `issues` for labels, assignees and milestones too (EVT-03) |
| Accept events of unknown issues | BUG-020 |
| Use the ID of the repository, not its name | The name can change (PAY-03) |
| Compare with Gitea regularly | The only protection against the unnoticed losses above. See below |
