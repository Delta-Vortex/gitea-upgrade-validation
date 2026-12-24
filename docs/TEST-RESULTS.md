# Test Results - Gitea 1.24.7 to 1.25.0 (QA-011)

## Summary

| Check | Where | Result |
|---|---|---|
| Complete validation, 1.25.0 | Linux | 163 of 163 passed |
| Complete validation, 1.25.0, ten times the data | Linux | 163 of 163 passed |
| Complete validation, 1.25.5 | Linux | 163 of 163 passed |
| Known defects before the upgrade, 1.24.7 | Linux | 5 of 5 passed |
| Known defects after the upgrade, 1.25.0 | Linux | 5 of 5 failed as registered, 0 new failures |
| Known defects, 1.25.5 | Linux | 5 of 5 passed |
| Known defects, 1.25.1 | Linux | 5 of 5 passed, before the review changes |
| Recovery after an unplanned crash | Linux | Recovered, run red as intended, see below |
| Unit tests | Linux | 4 of 4 passed |
| First version, before the review changes | CI | `validation` 128 of 128, `known-defects` 5 of 5 as registered, `alternative` 128 of 128 and 5 of 5 |
| Version after the review changes | CI | See the checks of [pull request #1](https://github.com/Delta-Vortex/gitea-upgrade-validation/pull/1) |

CI of the first version: [Upgrade Validation #1](https://github.com/Delta-Vortex/gitea-upgrade-validation/actions/runs/51464441858), commit `077b8d4`, 2026-12-24, ubuntu-latest, Node.js 22, with the images `gitea/gitea` and `postgres:14`.

Linux: 2026-12-23 and 2026-12-24, 2 CPU cores, Node.js 22, Playwright 1.66.1, Docker Compose 5.8.

**Images:** Docker Hub was not reachable from this machine. The runs used replacement images: the official Gitea release files (checksums verified) with the start scripts of the official image on Ubuntu 24.04, and PostgreSQL 14.25 from Ubuntu. CI uses the official images `gitea/gitea` and `postgres:14` and has the same results.

## Results by stage, 1.25.0

| Stage | Tests | Result |
|---|---|---|
| `baseline`, 1.24.7 | 29 | Passed |
| `recovered`, 1.24.7 after a failed upgrade | 33 | Passed |
| `upgraded`, 1.25.0 | 35 | Passed |
| `restarted`, 1.25.0 | 28 | Passed |
| `rolled-back`, 1.24.7 | 33 | Passed |
| `window` | 5 | Passed |

## Findings

**Upgrade**

- The version of the database changed from 321 to 323. The only change of the structure is `comment.tree_path`, from 255 to 4000 characters.
- No row in more than 100 tables changed, apart from the version number.
- All files are identical. `git fsck` finds no error, and all branches, tags and objects are the same.
- More than 300 API answers are the same for all users. Four fields are new.
- Secrets, tokens, SSH keys, the runner and the webhook from before the upgrade still work.

**Rollback**

- 1.24.7 refuses the upgraded database: "Your database (migration version: 323) is for a newer Gitea".
- The restored database is identical in every column, index and sequence. The restored files are identical, with owner and permissions.
- Everything created after the backup is gone, as expected.

**Recovery after a failed upgrade**

- Migration 322 failed with "cannot alter type of a column used by a view or rule". Gitea 1.25.0 did not start.
- The database was partly migrated: version 322, but the column still had 255 characters. 1.24.7 needs version 321.
- After the recovery, the database and the files were identical to the original, and 1.24.7 passed all core tests.
- The recovered installation was then upgraded successfully.

**Unplanned crash:** checked by hand with an image whose Gitea ends immediately. Both windows recovered the installation, and all comparisons and core tests passed. The run was red: FAIL-01 and FAIL-02 noticed that this was not the planned failure.

## Maintenance windows

In seconds, 1.25.0 on Linux. *Time* is the duration of one operation. *Downtime* is the time on the clock since the shutdown began. It also contains the short gaps between the operations.

**Upgrade and rollback**

| Operation | Time, 100 MB | Downtime, 100 MB | Time, 1 GB | Downtime, 1 GB |
|---|---|---|---|---|
| Shutdown | 1.32 | 1.32 | 1.32 | 1.32 |
| Record reference | 3.17 | 4.49 | 15.94 | 17.25 |
| Backup | 6.68 | 11.17 | 56.45 | 73.70 |
| Upgrade | 2.44 | 13.62 | 2.79 | 76.49 |
| Record upgraded state | 9.05 | 22.77 | 21.63 | 98.23 |
| Tests: upgraded | 25.99 | 48.77 | 27.98 | 126.20 |
| Restart with recording | 16.03 | 64.80 | 29.70 | 155.90 |
| Tests: restarted | 22.12 | 86.92 | 20.62 | 176.52 |
| **Release decision** | | **86.92** | | **176.52** |
| Shutdown of the new version | 0.33 | 87.45 | 0.30 | 176.99 |
| Restore | 6.49 | 93.94 | 30.61 | 207.60 |
| Record restored state | 3.12 | 97.07 | 16.68 | 224.28 |
| Start of the old version | 2.26 | 99.33 | 2.37 | 226.65 |
| Record API answers | 4.87 | 104.20 | 6.33 | 232.97 |
| Tests: rolled-back | 23.52 | 127.72 | 26.06 | 259.04 |
| **Rollback confirmed** | | **127.72** | | **259.04** |

**Failed upgrade and recovery**

| Operation | Time, 100 MB | Downtime, 100 MB | Time, 1 GB | Downtime, 1 GB |
|---|---|---|---|---|
| Shutdown | 1.30 | 1.30 | 1.44 | 1.44 |
| Record reference | 3.16 | 4.46 | 17.05 | 18.49 |
| Backup | 6.71 | 11.17 | 57.67 | 76.16 |
| Upgrade | 35.71 | 47.03 | 37.71 | 114.04 |
| **Upgrade failure detected** | | **47.03** | | **114.04** |
| Shutdown of the new version | 0.11 | 47.43 | 0.09 | 114.36 |
| Restore | 7.06 | 54.48 | 30.88 | 145.24 |
| Record restored state | 3.36 | 57.85 | 16.97 | 162.21 |
| Start of the old version | 2.49 | 60.33 | 2.25 | 164.46 |
| Record API answers | 5.82 | 66.15 | 6.14 | 170.61 |
| Tests: recovered | 21.40 | 87.55 | 24.12 | 194.73 |
| **Rollback confirmed** | | **87.55** | | **194.73** |

The download of the image happens before the window.

## Does the validation detect damage?

Checked by hand on 1.24.7 with the same recording and comparison:

| Damage | Detected |
|---|---|
| None (control) | 0 differences |
| One letter in one comment | Yes |
| Access of a team raised from read to write | Yes |
| One index deleted | Yes |
| One attachment deleted | Yes |
| One Git object damaged | Yes, by the checksum and by `git fsck` |

## Corrected test problems

These failures of earlier runs were caused by the tests or the pipeline, not by Gitea:

| Problem | Correction |
|---|---|
| The reference was recorded while Gitea still corrected its comment counters in the background. Only visible with 2,000,000 comments | The pipeline waits until all counters are correct |
| Lists of subscribers have no fixed order | Sorted before the comparison |
| The subject of a mail was split into two lines | The test searches for one short word |
| The comparison after the restart also saw changes made by tests | The state is recorded directly before the restart |

## Changes after the review

| Finding | Change |
|---|---|
| The reported durations were sums of selected operations, without the test suites | One clock from the shutdown to the decision, separate from the operations. WIN-04 checks that nothing is left out |
| An upgrade that did not start ended in the clean-up instead of the rollback | Every error after the backup leads to the rollback. A real failed migration is part of every run |
