# Test Plan - Gitea 1.24.7 to 1.25.0 (QA-011)

## Scope

Upgrade of an existing installation on PostgreSQL 14 with Docker Compose, restart, and rollback from a backup. All data is synthetic.

## Coverage

| Acceptance criterion | What is checked | Tests |
|---|---|---|
| Upgrade of an existing installation | Version, migrated database, consistency check of Gitea, schema changes, log | UPG-01, UPG-03, UPG-07 |
| Data, history, relationships and permissions | Every column of every table, every file with owner and permissions, every branch, tag and Git object, more than 300 API answers as seven kinds of users | UPG-02, UPG-04 to UPG-06 |
| | Access to private repositories against a fixed table of expected rights | CORE-03, CORE-04 |
| Core functions after migration and restart | Login, tokens, Git over HTTP and SSH, branch protection, LFS, releases, packages, wiki, issues, pull requests, search, webhook, Actions with secrets, mail, web interface | CORE-01 to CORE-18, UI-01, UI-02 |
| | Work that was open before the upgrade is finished after it | CARRY-01, CARRY-02 |
| | The restart itself changes nothing | RST-01, RST-02 |
| Rollback of a working upgrade | The old version refuses the new database, restored data is identical, old version works again | RB-01 to RB-06, all core tests |
| Recovery after a failed upgrade | The migration really failed and left a partly migrated database, restored data is identical, old version works again. A second upgrade succeeds | FAIL-01 to FAIL-03, RB-02 to RB-05, all core tests |
| Downtime | From the shutdown to the release decision, to the confirmed rollback and to the confirmed recovery. Nothing is left out | WIN-01 to WIN-04 |
| Defects of the target version | See [BUG-REPORTS.md](BUG-REPORTS.md) | 5 tests |

## Approach

- **Real existing data:** 1.24.7 itself writes the data, through its API, Git and the runner protocol. Only the bulk comments are inserted directly.
- **Comparison without Gitea:** the database is read with `psql`, the files with `sha256sum`, the repositories with `git`. An error in Gitea cannot hide itself.
- **Independent check of the restore:** the reference is recorded before the backup is made. The restored data is recorded before Gitea starts. Neither uses the backup files.
- **Controls:** the core tests and the defect tests also run on 1.24.7. A failure there is not caused by the upgrade.
- **No empty comparison:** SEED-01 to SEED-03 prove that the compared data exists.
- **No hidden instability:** no retries. A failed stage does not stop the run, so that the rollback is always tested.
- **Real failure:** a view on `comment.tree_path` stops migration 322 of Gitea 1.25. PostgreSQL refuses the change, nothing is simulated. The view is created after the backup.
- **One procedure:** the failed and the working upgrade run the same code. Every error after the backup leads to the rollback.
- **Downtime and operations:** one clock runs from the shutdown to the last decision. The operations are measured separately and only explain the downtime.
- **Actions:** a small stub runner speaks the real runner protocol and reports results, but does not execute the steps.

## Interpretations

The ticket leaves these points open:

| Topic | Decision |
|---|---|
| Maintenance window | Starts with the shutdown and ends with the release or rollback decision, including all checks. The download of the image happens before |
| Method of the rollback | Restore of a cold backup. Gitea has no downgrade of the database |
| Size of the production data | Unknown. The runs use bulk data, and one run uses ten times as much |

## Not covered

- Production data, its size and its configuration
- Two-factor authentication, passkeys, LDAP and other external logins, mirrors, project boards, package types other than generic
- Load, high availability, object storage, reverse proxy
- Loss of power or of the database during the migration, damaged backup, full disk
- Time that people need for manual checks and decisions
- Real workflow execution with `act_runner`
