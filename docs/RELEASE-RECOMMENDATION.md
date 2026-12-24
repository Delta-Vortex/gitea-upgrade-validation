# Release Recommendation - Gitea 1.24.7 to 1.25.0 (QA-011)

**Recommendation: NO-GO for 1.25.0.** The upgrade and the rollback work, but 1.25.0 gives wiki users access to private code. **1.25.5** passed the same validation.

Date: 2026-12-24.

## Decisions of Platform Engineering

| Topic | Decision |
|---|---|
| Gitea 1.25.0 | Rejected |
| Gitea 1.25.5 | Accepted as the validated alternative within this historical test scenario. **This is not an unconditional approval for a current production deployment** |
| Production data | A rehearsal with data of the production size is required |
| PostgreSQL 14 | The upgrade of the database is tracked separately |
| CI job `known-defects` | Stays red as intended |

## Reasons

| Defect of 1.25.0 | Severity | Blocks the release |
|---|---|---|
| [BUG-001](BUG-REPORTS.md): over SSH, a wiki address opens the code repository. Wiki users can read private code and write to protected branches | Critical | Yes |
| [BUG-002](BUG-REPORTS.md): repeated workflow runs hang forever | High | Yes, if Gitea Actions is used |
| [BUG-003](BUG-REPORTS.md): strict mail servers refuse all mail | High | Yes, if the mail server is strict |

None of them exists in 1.24.7. A smoke test on a clean installation does not find them: they need a wiki over SSH, a repeated run and a strict mail server.

## Acceptance criteria

| Criterion | Result |
|---|---|
| Upgrade validated against an existing installation | Met |
| Data, history, relationships and permissions intact | Met for the stored data. **Permissions are not enforced for wikis over SSH (BUG-001)** |
| Core functions after migration and restart | **Not met:** BUG-001, BUG-002, BUG-003. All other tested functions work |
| Rollback executed, restored data independently verified | Met, after a working upgrade and after a failed one |
| Durations recorded against the maintenance window | Met for synthetic data, see below |
| Repeatable automated coverage in CI | Met. Jobs `validation`, `known-defects` and `alternative` with the official images, see the checks of [pull request #1](https://github.com/Delta-Vortex/gitea-upgrade-validation/pull/1) |
| Defects, limitations and recommendation documented | Met |

## Maintenance window: 15 minutes

**Downtime** is the time on the clock from the beginning of the shutdown to the decision, without interruption. It contains the backup, the upgrade, the recording and comparison of all data, the restart and all test suites.

| Downtime until | 200,000 comments, 100 MB | 2,000,000 comments, 1 GB |
|---|---|---|
| Release decision | 87 s | **177 s** (2 min 57 s) |
| Confirmed rollback after a completely verified upgrade | 128 s | **259 s** (4 min 19 s) |
| Confirmed recovery after a failed migration | 88 s | **195 s** (3 min 15 s) |

All of them fit into the window. The slowest single operations with 1 GB are the backup (56 to 58 s) and the restore (31 s). The upgrade itself takes 3 s. A failed migration is detected after 36 to 38 s, because Gitea repeats it ten times before it gives up. All operations: [TEST-RESULTS.md](TEST-RESULTS.md#maintenance-windows).

- Measured on Linux with 2 CPU cores.
- The checks are automated. Manual checks and the time that people need for the decision come on top.
- The backup, the restore and the comparison grow with the amount of data. The size of the production data is not known, so these values are **not a forecast for production**.

An earlier version of this document reported 80 s and 119 s. Those were sums of selected operations without the test suites and the restart, not the downtime.

## Alternative versions

| Version | Result |
|---|---|
| 1.25.1 | The three defects do not exist. No complete validation |
| **1.25.5** | Complete validation passed, the three defects do not exist. Last release of the 1.25 series, from March 2026 |
| 1.26 and 1.27 | Not tested. 1.27.3 was the newest release found |

1.25.5 is not a place to stay: security fixes published with 1.26.0 (CVE-2026-28737, CVE-2026-22555 and CVE-2026-27780) are not in its history.

## Conditions for a GO

1. Change the target to a version that is approved for production at that time. 1.25.5 is validated here, but had no newer release in its series since March 2026.
2. Rehearse the [runbook](RUNBOOK.md) with data of the production size and record the downtime.
3. Check scripts that create Actions variables (201 instead of 204) and dashboards that use `gitea_users`.
4. Name the person who decides about a rollback, and the latest time for it. A rollback loses everything created after the backup.

## Further risk

Support for PostgreSQL 14 [ended on 2026-11-12](https://www.postgresql.org/support/versioning/). It does not block this upgrade, and the upgrade of the database is tracked separately.

Limitations of this validation: [TEST-PLAN.md](TEST-PLAN.md#not-covered).
