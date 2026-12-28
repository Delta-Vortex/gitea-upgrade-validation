# Release Recommendation - Webhook Integration, Gitea 1.25.5 (QA-014)

**Recommendation: not ready for wider use yet.** The events are complete and correct in normal operation. But events can be lost unnoticed, and Integration Engineering allows no unnoticed loss.

Date: 2026-12-28. Details: [investigation](DELIVERY-INVESTIGATION.md), [SQL results](SQL-RECONCILIATION.md), [defects](BUG-REPORTS.md), [execution report](EXECUTION-REPORT.md).

## Where do the discrepancies come from?

| Origin | Finding |
|---|---|
| **Records of Gitea** | Complete. Every tested change of an issue had its event, also with rapid and simultaneous changes |
| **Settings in Gitea** | An edit through the API can switch off the issue events without a message (BUG-016) |
| **Delivery** | One attempt, no retry, no guaranteed order. This explains missing events after outages and wrong status values |
| **Receiver** | Not available. A slow answer, a redirect or a status that is copied from the event without a check each produce the reported symptoms |

Which of these causes occurred in production cannot be decided without its logs.

## Requirements

| Requirement | Result |
|---|---|
| No unnoticed loss | **Not met**: BUG-016, BUG-017, deactivated webhooks, clean-up after seven days |
| Failed deliveries can be identified | **Partly**: on the web page only the newest ten (BUG-018), completely with SQL |
| Failed deliveries can be recovered | **Partly**: by hand, within seven days |
| At most 10 seconds in normal operation | **Met**: at most 1.7 seconds |
| Duplicates and order | Not guaranteed by Gitea. Safeguards needed in the receiver |

## Conditions for the approval

1. **Reconciliation with an alarm.** Run 02 and 04 regularly against production, at least once a day, and compare the issues with the reporting service. Without this, "no unnoticed loss" cannot be met with 1.25.5.
2. **The receiver is checked against the [safeguards](DELIVERY-INVESTIGATION.md#what-the-receiver-needs)**: it reads the current issue from the API, answers at once, never redirects and checks the signature.
3. **An agreed [recovery procedure](DELIVERY-INVESTIGATION.md#recovery-procedure)** with a responsible person, tested once with the real receiver.
4. **A rule for changes of the webhook:** on the web page, or through the API with all settings. Afterwards check the events and send a real test issue.

A limited pilot with a few repositories is possible once condition 1 is in place.

## Remaining risks

| Risk | Consequence |
|---|---|
| Number of workers in production unknown | Several workers change the order. One worker lets a hanging receiver delay all webhooks |
| Due date, lock and pin have no event | Reports about them stay wrong |
| Every restart or crash can interrupt running deliveries (BUG-021) | Check with 04 after every restart |
| The replay of old deliveries uses an address that is not part of the documented API | It can change with an upgrade |
| An upgrade does not solve the main problems | BUG-016 to BUG-019 and BUG-021 also exist in 1.27.3 |

## Questions to Integration Engineering

1. Who operates the reconciliation, and may it read the production database?
2. Can the receiver read issues from the API instead of using the status in the event?
3. Can the logs and the address of the production receiver be provided, to find out which cause really occurred?
4. How long may an outage last? This decides whether seven days in `cleanup_hook_task_table` are sufficient.
5. Do the reports need the due date?
6. Who reports the defects to the Gitea project? Whether it already knows them was not researched.
