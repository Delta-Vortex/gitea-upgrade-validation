# Test Plan - Webhook Integration, Gitea 1.25.5 (QA-014)

## Goal

Find out whether the reported differences between Gitea and the reporting service come from Gitea, the delivery or the receiver, and whether the integration is ready for wider use.

## Scope

Webhooks for issues: events, content, delivery, recovery, order, filters, signature, settings on the web page and through the API. Not in scope: the production receiver (not available), pull request events, chat formats such as Slack, fixes of Gitea.

## Decisions of Integration Engineering (2026-12-28)

| Topic | Decision |
|---|---|
| Events | All issue events, including comments |
| Receiver | Unknown. Describe what Gitea does, without assumptions about the receiver |
| Workers | Production is unknown. Test with one and with several, and document the effective number |
| Settings | Web page and API |
| Loss | No unnoticed loss. Failed deliveries must be identifiable and recoverable |
| Delay | At most 10 seconds in normal operation. Recovery is measured separately |
| Duplicates, order | Not automatically defects. Limits of the documented delivery are integration risks |
| Current status | The API is the source, not the order of the events. The receiver may read it |
| Reconciliation | Daily, by Integration Engineering. QA validates it in the test environment, without access to the production database |
| Outage | Recovery from up to 24 hours. After the seven days of Gitea, recovery must be possible in another way |
| Due date | The current value is needed, not the history. Check whether the API can replace the missing events |
| Production receiver | Logs and address are not available. Changes are out of scope: recommend, and check locally that it works |

## Method

- **Installation:** the one of QA-011: 1.24.7 with synthetic data, upgraded to 1.25.5, PostgreSQL 14. `compose.integration.yaml` only sets the number of webhook workers: 1, then 4.
- **Receiver:** `support/webhook-receiver.ts`. Accepts, refuses, answers late, drops the connection, redirects or is not available. Keeps a journal and does not interpret it.
- **SQL:** a read-only database user, see [SQL-RECONCILIATION.md](SQL-RECONCILIATION.md).
- **Manual investigation:** webhook pages in Chrome, step by step, judged from the screen.

## Test cases

| Criterion | Tests in `tests/integration/` | Manual |
|---|---|---|
| INT-001 Events | EVT-01 to EVT-06, SUB-01, WEB-01 | M-01 |
| INT-002 Content | PAY-01 to PAY-03, API-02 | - |
| INT-003 SQL against the records | PAY-01, SQL-01, SQL-03 to SQL-06 | - |
| INT-004 Errors, timeout, outage | FAIL-01 to FAIL-05, REC-03, REC-05, REC-06, REC-10, ORD-05 | M-03, M-06, M-07, M-08 |
| INT-005 Find and recover | FAIL-01, FAIL-02, REC-01, REC-04, REC-05, REC-07 to REC-10, WEB-02, API-01, API-03 to API-06, API-09, API-11, API-12, API-16 | M-03, M-04, M-07, M-08, M-10 |
| INT-006 Duplicates, replay, order | REC-01 to REC-04, ORD-01 to ORD-03, FAIL-05, API-10, API-13 to API-15, SQL-05, SQL-07 | - |
| INT-007 Rapid updates | ORD-02 to ORD-05, EVT-05, API-10, API-13 to API-15, SQL-07 | - |
| INT-008 Filters, signature | SUB-01 to SUB-03, SIG-01 to SIG-05, WEB-01, API-08 | M-01, M-02, M-05, M-09 |
| INT-009 Reproducible reconciliation | SQL-01, SQL-02, SQL-04 to SQL-07, PAY-02, REC-01, REC-07, EVT-06, FAIL-02, ORD-04, API-01 to API-03, API-05 to API-16 | - |
| INT-010 Regression in CI | `.github/workflows/integration.yml` | - |

Confirmed defects have their own tests in `integration-defects.spec.ts`. They keep the normal expectation and fail while the defect exists.
