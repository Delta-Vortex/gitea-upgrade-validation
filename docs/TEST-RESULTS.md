# Test Results - Gitea 1.24.7 to 1.25.0 (QA-011)

## Summary

| Check | Where | Result |
|---|---|---|
| Complete validation, 1.25.0 | Linux | 128 of 128 passed. Two runs before the last change to the pipeline also passed |
| Complete validation, 1.25.0, ten times the data | Linux | 128 of 128 passed |
| Known defects before the upgrade, 1.24.7 | Linux | 5 of 5 passed |
| Known defects after the upgrade, 1.25.0 | Linux | 5 of 5 failed as registered, 0 new failures |
| Complete validation, 1.25.5 | Linux | 128 of 128 passed, before the last change to the pipeline |
| Known defects, 1.25.1 and 1.25.5 | Linux | 5 of 5 passed with both |
| Unit tests | Linux | 4 of 4 passed |
| `validation`, 1.25.0 | CI | 128 of 128 passed |
| `known-defects`, 1.24.7 and 1.25.0 | CI | 5 of 5 passed before the upgrade, 5 of 5 failed as registered after it, 0 new failures |
| `alternative`, 1.25.5 | CI | 128 of 128 passed, and 5 of 5 defect tests passed |

CI: [Upgrade Validation #1](https://github.com/Delta-Vortex/gitea-upgrade-validation/actions/runs/51464441858) on pull request #1, commit `077b8d4`, 2026-12-24, ubuntu-latest, Node.js 22, with the images `gitea/gitea` and `postgres:14`. `known-defects` is red as planned, the other jobs are green.

Linux: 2026-12-23 and 2026-12-24, 2 CPU cores, Node.js 22, Playwright 1.66.1, Docker Compose 5.8.

**Images:** Docker Hub was not reachable from this machine. The runs used replacement images: the official Gitea release files (checksums verified) with the start scripts of the official image on Ubuntu 24.04, and PostgreSQL 14.25 from Ubuntu. CI uses the official images `gitea/gitea` and `postgres:14` and has the same results.

The last change to the pipeline: it waits for the comment counters before it records the reference, see "Corrected test problems".

## Results by stage, 1.25.0

| Stage | Tests | Result |
|---|---|---|
| `baseline`, 1.24.7 | 29 | Passed |
| `upgraded`, 1.25.0 | 35 | Passed |
| `restarted`, 1.25.0 | 28 | Passed |
| `rolled-back`, 1.24.7 | 36 | Passed |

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

**Durations in seconds**

| Step | 200,000 comments, 100 MB | 2,000,000 comments, 1 GB |
|---|---|---|
| Backup | 6.95 | 55.11 |
| Upgrade | 2.30 | 2.61 |
| Verification | 8.46 | 22.44 |
| Restart | 2.93 | 2.62 |
| Restore | 6.96 | 30.92 |
| Start after the restore | 2.39 | 2.21 |
| Verification after the restore | 5.19 | 5.73 |

Both columns were measured on Linux. The download of the image is not included.

CI, official images, 200,000 comments and 100 MB, rounded: backup 7 s, upgrade 3 s, verification 5 s, restore 7 s. The download of the image took 2 s.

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
