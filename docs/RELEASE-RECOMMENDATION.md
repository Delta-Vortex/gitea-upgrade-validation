# Release Recommendation - Gitea 1.24.7 to 1.25.0 (QA-011)

**Recommendation: NO-GO for 1.25.0.** The upgrade and the rollback work, but 1.25.0 gives wiki users access to private code. Change the target to **1.25.5**, which passed the same validation, or plan directly for a version that is still maintained.

Date: 2026-12-24. The decision about the deployment belongs to Platform Engineering.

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
| Rollback executed, restored data independently verified | Met |
| Durations recorded against the maintenance window | Met for synthetic data, see below |
| Repeatable automated coverage in CI | Met. [Upgrade Validation #1](https://github.com/Delta-Vortex/gitea-upgrade-validation/actions/runs/51464441858) with the official images: `validation` and `alternative` green, `known-defects` red as planned |
| Defects, limitations and recommendation documented | Met |

## Maintenance window: 15 minutes

| Step | 200,000 comments, 100 MB | 2,000,000 comments, 1 GB |
|---|---|---|
| Backup | 7 s | 55 s |
| Upgrade, until Gitea is ready | 2 s | 3 s |
| Checks | 8 s | 22 s |
| **Planned upgrade** | **18 s** | **80 s** |
| Restore | 7 s | 31 s |
| Start of 1.24.7 and checks | 8 s | 8 s |
| **Upgrade with a complete rollback** | **32 s** | **119 s** |

The migration only extends one column and hardly depends on the amount of data. Measured on Linux with 2 CPU cores. CI with the official images needs about the same time for the smaller amount of data.

**The backup and the restore decide about the window**, and they grow with it. The size of the production data is not known, so a rehearsal with a copy of it is necessary.

## Alternative versions

| Version | Result |
|---|---|
| 1.25.1 | The three defects do not exist. No complete validation |
| **1.25.5** | Complete validation passed, the three defects do not exist. Last release of the 1.25 series, from March 2026 |
| 1.26 and 1.27 | Not tested. 1.27.3 was the newest release found |

1.25.5 is a safe step for this upgrade, but not a place to stay: security fixes published with 1.26.0 (CVE-2026-28737, CVE-2026-22555 and CVE-2026-27780) are not in its history.

## Conditions for a GO

1. Change the target of the ticket to 1.25.5 or a newer, validated version.
2. Rehearse the [runbook](RUNBOOK.md) with a copy of the production data and record the durations.
3. Check scripts that create Actions variables (201 instead of 204) and dashboards that use `gitea_users`.
4. Name the person who decides about a rollback, and the latest time for it. A rollback loses everything created after the backup.

## Further risk

Support for PostgreSQL 14 [ended on 2026-11-12](https://www.postgresql.org/support/versioning/). It does not block this upgrade, but an upgrade of the database should be planned separately.

Limitations of this validation: [TEST-PLAN.md](TEST-PLAN.md#not-covered).
