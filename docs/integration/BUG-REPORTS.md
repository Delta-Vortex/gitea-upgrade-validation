# Bug Reports - Webhooks, Gitea 1.25.5 (QA-014)

| Bug ID | Title | Severity | Criterion | In 1.27.3 |
|---|---|---|---|---|
| BUG-016 | An edit through the API silently removes settings of a webhook | High | INT-001, INT-008 | Exists |
| BUG-017 | An event that is lost in a redirect is recorded as delivered | High | INT-004, INT-005 | Exists |
| BUG-018 | Failed deliveries beyond the newest ten cannot be found or replayed in the web interface | High | INT-005 | Exists |
| BUG-019 | A new secret sent through the API is ignored without an error | Medium | INT-008 | Exists |
| BUG-020 | The assigned event of a new issue has invalid dates and is sent before the opened event | Medium | INT-002, INT-006 | Not reproduced |
| BUG-021 | A normal restart ends a running delivery without a result and never repeats it | Medium | INT-004, INT-005 | Exists |
| BUG-022 | The test button reports success but sends nothing to a webhook without push events | Low | INT-008 | Not assessed |

**Environment:** Gitea 1.25.5, PostgreSQL 14, Docker Compose, Linux. See the [execution report](EXECUTION-REPORT.md#environment). **Reproducibility:** always. **Tests:** `tests/integration/integration-defects.spec.ts`, one or more for each defect. 1.27.3 was the newest version on 2026-12-28.

**Basis:** Integration Engineering requires that no event is lost unnoticed. What Gitea does not promise is **not** reported as a defect: no automatic retry, no guaranteed order, a new delivery ID for a replay. See [DELIVERY-INVESTIGATION.md](DELIVERY-INVESTIGATION.md).

**Preconditions** unless stated otherwise: a private repository, a webhook for issue events, a receiver that answers with 200.

## BUG-016 - An edit through the API silently removes settings of a webhook

**Severity:** High. The webhook stays active and green, but issue events stop. A possible cause of "missing issue status changes".

1. Create a webhook with `"events": ["issues"]` and an authorization header.
2. Send `PATCH /api/v1/repos/{owner}/{repo}/hooks/{id}` with `{"active": true}`.
3. Close an issue.

**Expected:** Settings that the request does not mention stay as they are.

**Actual:** The answer is 200. The webhook is now subscribed to `push` only and the authorization header is deleted. The closed event is neither recorded nor sent.

**Probable cause:** `editHook()` in `routers/api/v1/utils/hook.go` always overwrites the events, the branch filter and the authorization header. An empty list of events becomes `push`.

**Workaround:** Send all settings with every edit, or use the web page, which keeps the events (test WEB-01).

**Evidence:** [the page after the edit](evidence/BUG-016-after-api-edit.png): only "Push" is selected, the authorization header is empty.

## BUG-017 - An event that is lost in a redirect is recorded as delivered

**Severity:** High. An unnoticed loss: the delivery history, the status and the database all say "delivered".

1. Let the receiver answer with 301, 302 or 303 and another address. Typical reasons: a login page, HTTP to HTTPS, a moved service.
2. Create an issue.

**Expected:** The event reaches the new address, or the delivery is recorded as failed.

**Actual:** Gitea follows the redirect with a GET request without a body. If that page answers with 200, the delivery counts as successful.

**Not affected:** 307 and 308. They keep the method and the content (test FAIL-03).

**Workaround:** Use the final address of the receiver. The receiver must never redirect.

**Evidence:** [the delivery history](evidence/BUG-017-redirect-shown-as-success.png) of an event that was lost.

## BUG-018 - Failed deliveries beyond the newest ten cannot be found or replayed in the web interface

**Severity:** High. After an outage with more than ten events, the older failures are invisible, and the only way to replay a delivery is this page.

1. Let the receiver fail.
2. Cause twelve events.
3. Open the webhook.

**Expected:** All failed deliveries can be found and replayed.

**Actual:** Only the newest ten deliveries are listed, successful or not. There are no further pages, `?page=2` shows the same ones, and the API has no delivery history. Ten newer successful deliveries are enough to hide a failure.

**Also:** The coloured dot in the list of webhooks only shows the last result. It is [green again](evidence/M-04-list-green-although-event-lost.png) after the next success.

**Probable cause:** `checkWebhook()` in `routers/web/repo/setting/webhook.go` always reads page 1.

**Workaround:** Find the failures with [04-delivery-status.sql](../../sql/integration/04-delivery-status.sql) and replay them with their ID, see the [investigation](DELIVERY-INVESTIGATION.md#recovery-procedure). A larger `PAGING_NUM` in the section `webhook` should show more entries (not tested).

**Evidence:** [ten of 16 failures](evidence/BUG-018-only-ten-of-16-failures.png)

## BUG-019 - A new secret sent through the API is ignored without an error

**Severity:** Medium. After a leaked secret, the administrator believes that it was replaced.

1. Create a webhook with a secret.
2. Send `PATCH .../hooks/{id}` with `{"events": ["issues"], "config": {"secret": "new-secret"}}`.
3. Cause an event.

**Expected:** The new secret is used, or the request is refused.

**Actual:** The answer is 200, but the events are still signed with the old secret.

**Workaround:** Create the webhook again. Changing the secret on the web page was not tested.

## BUG-020 - The assigned event of a new issue has invalid dates and is sent before the opened event

**Severity:** Medium. The first event of an issue that the receiver does not know yet has a date of 1970.

1. Create an issue with an assignee through the API.

**Expected:** `opened`, then `assigned`, both with the dates of the issue.

**Actual:** `assigned` is sent first, also with one worker. Its `created_at` and `updated_at` are 1970-01-01T00:00:00Z.

**Probable cause:** `NewIssue()` in `services/issue/issue.go` notifies about the assignee before the issue is completely saved.

**Workaround:** The receiver must accept events of unknown issues and must not use these dates.

## BUG-021 - A normal restart ends a running delivery without a result and never repeats it

**Severity:** Medium. At most one event for each webhook worker and restart.

1. Let the receiver answer after two seconds. The limit is five.
2. Create an issue and stop Gitea with `docker compose stop -t 60` as soon as the receiver has the event.
3. Start Gitea.

**Expected:** Gitea waits for the running delivery (`GRACEFUL_HAMMER_TIME` is 60 seconds by default) or repeats it later.

**Actual:** Gitea ends after about 0.3 seconds. The delivery is marked as failed without a response and is not sent again. Events that were still waiting are sent after the start (test REC-06).

**Probable cause:** The stop signal also cancels the main context of the program, so it does not wait for the running work.

**Workaround:** After every restart, look for the outcome `interrupted` with 04-delivery-status.sql.

**Evidence:** [the history](evidence/M-07-interrupted-delivery.png) has no reason, and the [list of webhooks](evidence/M-07-list-green-after-crash.png) stays green. Both pictures were made after a crash, which has the same result (test REC-05).

## BUG-022 - The test button reports success but sends nothing to a webhook without push events

**Severity:** Low. The built-in check of the connection cannot be used for an issue webhook, and its message is wrong.

1. Create a webhook for issue events only.
2. Press "Test Push Event".

**Expected:** An event is sent, or a message says why not.

**Actual:** "An event has been added to the delivery queue." Nothing is recorded or sent. The API (`POST .../hooks/{id}/tests`) answers 204 and sends nothing either.

**Workaround:** Test with a real issue in a test repository.

## Observations

| Observation | Assessment |
|---|---|
| Simultaneous status changes of the same issue are partly refused with status 500 (4 or 5 of 12) | Not a webhook problem. Database and events agree: a refused change has no record and no event |
| An `assigned` event is queued while the transaction of the new issue is still open. In theory it could be lost | Not reproduced in 240 attempts |
| The secret of a webhook is stored as plain text in the database, the authorization header is encrypted | For the security team. The SQL user of this ticket cannot read either |
