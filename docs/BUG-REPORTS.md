# Bug Reports - Gitea 1.25.0 (QA-011)

| Bug ID | Title | Severity | Fixed in |
|---|---|---|---|
| BUG-001 | SSH access to a wiki opens the code repository instead | Critical | 1.25.1 |
| BUG-002 | Repeated workflow runs hang forever and cannot be cancelled | High | 1.25.1 |
| BUG-003 | Mail is sent with an invalid sender address | High | 1.25.1 |

**Environment:** Gitea 1.25.0, PostgreSQL 14, Docker Compose, upgraded from 1.24.7. **Reproducibility:** always.

All three are regressions: the same tests pass on 1.24.7. They also pass on 1.25.1 and 1.25.5. The Gitea project knows and has fixed them, so there is nothing to report to it.

## BUG-001 - SSH access to a wiki opens the code repository instead

**Severity:** Critical (confidentiality and integrity of code)

**Preconditions:** a private repository with a wiki. User `wendy` is in a team that has write access to the wiki and no access to the code. Branch `main` of the code is protected, direct pushes are disabled.

**Steps to reproduce**

1. As `wendy`, run `git clone ssh://git@<host>/acme/<repo>.git`. This is refused, as it should be.
2. Run `git clone ssh://git@<host>/acme/<repo>.wiki.git`.
3. Commit a file in this clone and run `git push origin HEAD:main`.

**Expected:** Step 2 returns the wiki. Step 3 changes only the wiki.

**Actual:** Step 2 returns the private code. Step 3 writes to the protected branch `main` of the code repository.

**Impact**

- Everybody with read access to a wiki can read the code over SSH, also without access to the code. The tests use a member with write access. In the source code, reading has the same fault.
- Everybody with write access to a wiki can change the code. Branch protection does not stop it.
- Wikis cannot be used over SSH. A normal push to a wiki can end up in the code repository.

HTTP is not affected (CORE-11).

**Cause:** `cmd/serv.go` checks the access to the wiki, but then always opens `<repo>.git`. This came with the support for old repository names over SSH ([#35416](https://github.com/go-gitea/gitea/pull/35416)) and was fixed in [#35822](https://github.com/go-gitea/gitea/pull/35822). The changelog calls it "Fix clone mixed bug" and does not mention the security impact.

**Workaround:** none without a loss of function. SSH access would have to be disabled.

**Tests:** both tests of BUG-001 in `tests/known-defects.spec.ts`

## BUG-002 - Repeated workflow runs hang forever and cannot be cancelled

**Severity:** High

**Steps to reproduce**

1. Let a workflow run finish.
2. Open the run and select "Re-run all jobs", or repeat a single job.
3. Cancel the run.

**Expected:** Step 2 gives the jobs to a runner again, and the run finishes.

**Actual:** Gitea reports success, but no job is given to a runner. The run stays in the status "waiting". Step 3 changes nothing.

**Impact:** Failed builds and deployments cannot be repeated. A new commit or a new manual start is necessary. The stuck runs remain, also after an update to a fixed version.

**Cause:** the status of the run is changed before the check whether the run is finished. Reported as [#35780](https://github.com/go-gitea/gitea/issues/35780) and [#35832](https://github.com/go-gitea/gitea/issues/35832), fixed in [#35784](https://github.com/go-gitea/gitea/pull/35784).

**Repair:** according to the Gitea project, versions from 1.25.1 repair stuck runs with `gitea doctor check --run fix-actions-unfinished-run-status --fix`. Not tested here.

**Tests:** both tests of BUG-002

## BUG-003 - Mail is sent with an invalid sender address

**Severity:** High. It depends on the mail server: a strict server refuses every mail, a tolerant one accepts them.

**Steps to reproduce**

1. Configure mail with the protocol `smtp` and a server that follows RFC 5321 strictly.
2. Assign an issue to another user.

**Expected:** Gitea sends `MAIL FROM:<gitea@example.test>`, and the mail is accepted.

**Actual:** Gitea sends `MAIL FROM:gitea@example.test`, without the angle brackets. The server answers 501, and the mail is lost.

**Impact:** With a strict server, no notification and no password reset arrives. The error is only visible in the log.

**Cause:** update of the library `go-mail`. Reported as [#35794](https://github.com/go-gitea/gitea/issues/35794), fixed in [#35824](https://github.com/go-gitea/gitea/pull/35824) and [#35837](https://github.com/go-gitea/gitea/pull/35837).

**Open question for Platform Engineering:** which mail server is used, and does it accept this address?

**Test:** the test of BUG-003. The notification itself is correct (CORE-18).

## Observations

| Topic | Observation |
|---|---|
| Documented API change | Creating an Actions variable answers 201 instead of 204 (CORE-16). Scripts that check for exactly 204 must be adapted |
| Documented metrics change | `gitea_users` has the new label `state`. Dashboards and alerts must be checked. Taken from the changelog, not tested |
| New API fields | `has_code`, `allow_manual_merge`, `autodetect_manual_merge`, `time_estimate`. Nothing was removed or changed |
| Error texts | The text of a 404 answer changed, e.g. "not found" instead of "The target couldn't be found." The status did not change |
| Old repository names over SSH | 1.24.7 answers "Cannot find repository". 1.25.0 follows them, as HTTP always did (CORE-07) |
