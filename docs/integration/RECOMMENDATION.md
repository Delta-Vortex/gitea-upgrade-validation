# Release Recommendation - Webhook Integration, Gitea 1.25.5 (QA-014)

**Recommendation: webhooks alone are not ready for wider use. Webhooks together with a regular reconciliation through the API can meet the requirements.** This was shown in the test environment. Approve the wider use when the conditions below are met.

Date: 2026-12-28. Details: [investigation](DELIVERY-INVESTIGATION.md), [risks](INTEGRATION-RISKS.md), [defects](BUG-REPORTS.md), [SQL results](SQL-RECONCILIATION.md), [execution report](EXECUTION-REPORT.md).

## Where do the discrepancies come from?

| Origin | Finding |
|---|---|
| **Records of Gitea** | Complete. Every tested change of status, title, text and comments had its event, also with rapid and simultaneous changes |
| **Settings in Gitea** | An edit through the API can switch off the issue events without a message (BUG-016) |
| **Delivery** | One attempt, no retry, no guaranteed order. This explains missing events after outages and wrong status values |
| **Receiver** | Not available. A slow answer, a redirect, or copying the status from the event each produce the reported symptoms |

Which of these causes occurred in production cannot be decided without its logs.

## Requirements

| Requirement | Webhooks alone | With reconciliation through the API |
|---|---|---|
| No unnoticed loss | **Not met**: BUG-016, BUG-017, RISK-07 | Met for the current status, title and due date (API-03, API-05, API-06) |
| Failed deliveries can be identified and recovered | **Partly**: by hand, web page only the newest ten | The current status does not depend on the deliveries any more |
| Outage of up to 24 hours | Met: the failed events can be replayed (API-04) | Met |
| Recovery after more than seven days | **Not met**: the events are deleted | Met (API-05) |
| Current due date | **Not met**: no event | Met, as fresh as the interval of the reads (API-01) |
| Correct status in spite of duplicates and changed order | **Not met** | Met (API-10) |
| At most 10 seconds in normal operation | Met: at most 1.7 seconds | Met for events. Changes without an event wait for the next read |

## Conditions for the approval

1. **The receiver reads the current issue from the API after every event**, and reads the changes regularly. A complete read runs daily, and after an outage, a restart or a change of the webhook. [Procedure](DELIVERY-INVESTIGATION.md#reconciliation-through-the-api)
2. **Integration Engineering runs the daily reconciliation** and gets an alarm when it finds differences.
3. **The receiver is checked against the other [safeguards](DELIVERY-INVESTIGATION.md#what-the-receiver-needs)**: it answers at once, never redirects and checks the signature.
4. **A rule for changes of the webhook:** on the web page, or through the API with all settings, because of BUG-016. Afterwards a complete read.
5. The whole procedure is tested once with the real receiver.

Changes of the receiver are not part of this ticket. A limited pilot with a few repositories is possible when conditions 1 and 2 are in place.

## Remaining risks

| Risk | Consequence |
|---|---|
| Performance of the reads with many repositories and issues | Not measured. Decide the interval after a test with realistic data |
| The number of webhook workers in production is unknown | RISK-09. With condition 1, only the delay matters |
| An upgrade does not solve the main problems | BUG-016, BUG-017, BUG-019, RISK-01 and RISK-02 also exist in 1.27.3 |

## Follow-up

1. Request the logs and the address of the production receiver, to find out which cause really occurred.
2. Decide how old a due date may be. This gives the interval of the reads.
3. Arrange an approved read-only account, a replica or an export for the reconciliation in production.
4. Report the defects to the Gitea project. Whether it already knows them was not researched.
