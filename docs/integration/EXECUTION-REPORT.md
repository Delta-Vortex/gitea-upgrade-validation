# Execution Report - Webhook Integration, Gitea 1.25.5 (QA-014)

## Automated results

2026-12-28, Linux, Node.js 22, Playwright 1.66.1, Chrome.

| Project | Webhook workers | Result |
|---|---|---|
| `one-worker` | 1 | 40 of 40 passed |
| `several-workers` | 4 | 8 of 8 passed |
| `known-defects` | 1 | 9 of 9 fail as registered: BUG-016 to BUG-022 |

The number of workers was read from the page of the queue in Gitea (ORD-01). CI: see the checks of the pull request.

### Results by criterion

| Criterion | Regression tests | Defects | Result |
|---|---|---|---|
| INT-001 Events | 8 | BUG-016 | All steps of an issue send their event. Due date, lock and pin never do |
| INT-002 Content | 3 | BUG-020 | Matches the records, except the dates of one event |
| INT-003 SQL against the records | 3 | - | No unexplained difference |
| INT-004 Errors, timeout, outage | 9 | BUG-017, BUG-021 | One attempt, never repeated |
| INT-005 Find and recover | 8 | BUG-017, BUG-018, BUG-021 | Possible by a replay, but not everything can be found |
| INT-006 Duplicates, replay, order | 7 | BUG-020 | Order is not guaranteed. A replay has a new ID |
| INT-007 Rapid updates | 5 | - | Nothing is missing or repeated. The order can differ |
| INT-008 Filters, signature | 9 | BUG-016, BUG-019, BUG-022 | Filters and signature are correct. Edits through the API are not |
| INT-009 Reproducible reconciliation | 7 | - | Finds every kind of discrepancy |

A test can belong to several criteria.

### Measured

| | Result | Limit |
|---|---|---|
| Delay of single events | 0.1 to 0.8 s | 10 s |
| Longest delay in a burst of 41 events | 1.4 to 1.7 s | 10 s |
| Delay behind three hanging deliveries, one worker | 15.3 s | Exceeded, but not normal operation |
| Recovery of 15 events by replay | 0.6 to 1.1 s | Measured separately |

Small amounts of data on a test machine. Not a load test.

## Manual investigation

Webhook pages of the repository `alice/reporting-demo`, 2026-12-28, Chrome on Linux, Gitea 1.25.5 with PostgreSQL 14, one worker. Every step was judged from the screen and compared with the database and the receiver.

| ID | Tested | Observation | Result |
|---|---|---|---|
| M-01 | New webhook, "Custom Events", all five issue events | Saved with exactly these events | Passed |
| M-02 | "Test Push Event" | No entry in the history, nothing received | **Failed**, BUG-022 |
| M-03 | Receiver answers 503 | [Red dot](evidence/M-03-list-after-failure.png) in the list. The history shows [status and answer](evidence/M-03-failed-delivery-with-reason.png) | Passed |
| M-04 | The next event succeeds | The dot is [green again](evidence/M-04-list-green-although-event-lost.png), although the earlier event is missing downstream. Only the history shows it | Note, see BUG-018 |
| M-05 | The page after an edit through the API that changes nothing | [Only "Push" is selected](evidence/BUG-016-after-api-edit.png), the authorization header is empty | **Failed**, BUG-016 |
| M-06 | Receiver redirects with 302 | [Green, status 200](evidence/BUG-017-redirect-shown-as-success.png). The receiver got a GET request without content | **Failed**, BUG-017 |
| M-07 | Gitea crashes during a delivery | [Failed, without request or response](evidence/M-07-interrupted-delivery.png). The dot in the list [stays green](evidence/M-07-list-green-after-crash.png) | Note, see BUG-021 |
| M-08 | Outage with 14 more events | The database has 16 failures, [the page shows ten](evidence/BUG-018-only-ten-of-16-failures.png) and no further pages | **Failed**, BUG-018 |
| M-09 | Secret and authorization header on the page | The secret is hidden as dots, the authorization header is readable for administrators of the repository | Passed, with a note |
| M-10 | Deactivated webhook | Replay and test are switched off. The dot in the list does not show that the webhook is inactive | Passed, with a note |

## Newest version

The known-defect tests also ran with **1.27.3**. BUG-016 to BUG-019 and BUG-021 still exist. BUG-020 did not occur. BUG-022 was not assessed, because the test did not find the button. The regression tests were not run with 1.27.3.

## Corrected assumptions and test problems

| Result | Cause | Correction |
|---|---|---|
| Events after a restart arrived in another order, with one worker | Real behaviour. The test expected a fixed order | The test checks that nothing is missing. The order is documented as not guaranteed |
| The history page showed the sign-in form | Test: another test had restarted Gitea, which ends the sessions | Every page begins with a new sign-in. Affected tests repeated five times: 65 of 65 passed |
| Four failures in the first run | Tests: too strict comparison, a wrong wait, a wrong pattern, a restart that expected a finished delivery | Corrected. The last one led to BUG-021 |

## Environment

| | Local | CI |
|---|---|---|
| Installation | `compose.yaml` and `compose.integration.yaml`: 1.24.7 with the data of QA-011, upgraded to 1.25.5 | The same |
| Images | Built locally from the official Gitea release files (checksums verified) and PostgreSQL 14.25, because Docker Hub was not reachable | Official images |

The local images start Gitea directly, the official image starts it through a process manager. For BUG-021 the CI result is therefore important.

## Effect on the existing suites

`environment/deployment.ts`, `support/known-defect.ts` and `reporters/acceptance.ts` were extended. Without the new settings they behave as before.

| Suite | Result with these changes |
|---|---|
| QA-011, unit tests | 4 of 4 passed |
| QA-011, `npm run validate` to 1.25.5, small data | 163 of 163 passed |
| QA-013, `chrome-desktop` | 26 of 26 passed |

## Not tested

- The production receiver, the production settings and large amounts of data
- Several Gitea servers with a shared queue, or a queue in Redis
- HTTPS receivers, proxies, and `ALLOWED_HOST_LIST` (the test installation allows every address)
- Pull request events and chat formats
- System webhooks of the administrator
