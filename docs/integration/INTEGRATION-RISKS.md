# Integration Risks - Webhooks, Gitea 1.25.5 (QA-014)

Limits of the delivery. The [documentation of Gitea](https://docs.gitea.com/usage/repository/webhooks/) does not promise anything else, so they are not reported as defects. The downstream service must be prepared for them.

| ID | Limit | Consequence | Safeguard | Test |
|---|---|---|---|---|
| RISK-01 | The web page lists only the newest ten deliveries, without further pages. The API has no delivery history | After an outage, older failures are not visible | Find them with 04-delivery-status.sql, or read the issues through the API | REC-09 |
| RISK-02 | A normal restart or a crash ends a running delivery without a result. It is not repeated | At most one event for each worker and restart | Reconciliation after every restart | REC-05, REC-10 |
| RISK-03 | One attempt, no automatic retry | Every outage of the receiver loses events until somebody acts | Replay or reconciliation through the API | FAIL-01, FAIL-02 |
| RISK-04 | No guaranteed order. No sequence number, and `updated_at` has only seconds | A status that is copied from the event can be wrong | Read the current issue after every event | ORD-02, REC-06, API-10 |
| RISK-05 | A replay has a new delivery ID and contains the old status | Duplicates and outdated values | The same | REC-02 to REC-04, API-10 |
| RISK-06 | Records of deliveries are deleted after seven days, successful and failed ones | A replay is no longer possible. The original events are lost | Complete read through the API restores the current state, not the history | REC-08, API-05 |
| RISK-07 | A deactivated webhook records nothing | A gap that no delivery history shows | Complete read after every change of the webhook | REC-07, API-06 |
| RISK-08 | Due date, lock and pin have no event | The due date is outdated until the next event of the issue | Regular read of the changes through the API | EVT-06, API-01, API-02 |
| RISK-09 | With one worker, a hanging receiver delays the webhooks of all repositories. With several, the order changes more often | Three hanging deliveries: 15.3 seconds of delay | Answer at once and process afterwards | FAIL-05, ORD-03 |

## Details

**RISK-01.** Twelve failures, ten entries, and `?page=2` shows the same ones. See [the page after an outage with 16 failures](evidence/BUG-018-only-ten-of-16-failures.png). The dot in the list of webhooks only shows the last result and is [green again](evidence/M-04-list-green-although-event-lost.png) after the next success. A larger `PAGING_NUM` in the section `webhook` should show more entries (not tested).

**RISK-02.** Gitea ended about 0.3 seconds after the stop signal, although its default for `GRACEFUL_HAMMER_TIME` is 60 seconds. The delivery has [no reason in the history](evidence/M-07-interrupted-delivery.png) and the [list stays green](evidence/M-07-list-green-after-crash.png). Whether the Gitea project sees this as a defect can be asked there. Events that were still waiting are sent after the start.

RISK-01 and RISK-02 also exist in 1.27.3, the newest version on 2026-12-28.
