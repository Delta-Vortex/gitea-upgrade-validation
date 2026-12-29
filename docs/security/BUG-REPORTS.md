# Defect Reports - Access Control, Gitea 1.25.5 (QA-015)

| Bug ID | Title | Severity | Criterion | 1.26.4 | 1.27.3 | 29.0.0 |
|---|---|---|---|---|---|---|
| BUG-023 | A fork still gets new commits of a private repository after the access was removed | **Critical** | SEC-002, SEC-006 | Fixed | Fixed | Fixed |
| BUG-024 | Users with read access can change the wiki with Git over HTTP | **High** | SEC-003, SEC-009 | Fixed | Fixed | Fixed |
| BUG-025 | The scopes of a token are not enforced for downloads and for Git with a token header | **High** | SEC-008B | Fixed | Fixed | Fixed |
| BUG-026 | An LFS authorization stays valid after the access was reduced or removed | Medium | SEC-005, SEC-006 | Fixed | Fixed | Fixed |
| BUG-027 | Git reveals whether a private repository exists | Medium | SEC-002, SEC-009 | Exists | Exists | Partly |
| BUG-028 | The old address of a renamed private repository reveals its new name to everybody | Medium | SEC-002, SEC-009 | Exists | Exists | Fixed |
| BUG-029 | Current titles and descriptions stay visible after the access was lost | Medium | SEC-006, SEC-009 | Exists | Partly | Partly |
| BUG-030 | A token for public repositories only lists private ones | Medium | SEC-008B, SEC-009 | Fixed | Fixed | Fixed |
| BUG-031 | The public list of topics contains topics of private repositories | Low | SEC-002, SEC-009 | Exists | Exists | Exists |

**Environment:** Gitea 1.25.5, PostgreSQL 14, Docker Compose, Linux. See the [execution report](EXECUTION-REPORT.md#environment). **Reproducibility:** always. **Tests:** `tests/security/security-defects.spec.ts`. **Severity:** by demonstrated impact (decision of 2026-12-29). "Fixed" means that all tests of the defect pass in that version, "Partly" that some of them pass. 29.0.0 was the newest version on 2026-12-29.

**Preconditions** unless stated otherwise: a private repository of alice. carol may read, bob may write, dave has no access.

Some of the defects are already published. The links are given with the defect. They were found independently here, and reproduced with own tests.

## BUG-023 - A fork still gets new commits of a private repository after the access was removed

**Severity:** Critical. A former colleague can read all new code, for as long as the fork exists, with one click.

1. carol forks the repository.
2. alice removes carol. `alice/payroll` now answers with 404.
3. alice commits a new file.
4. carol opens her fork. Gitea shows "This branch is 1 commit behind alice/payroll:main". She presses "Sync fork" and "Confirm".

**Expected:** Refused, as every direct access.

**Actual:** The fork contains the new file.

**Also affected:** The API (`POST /repos/{owner}/{repo}/merge-upstream`), and everybody who forked a **public repository that became private** later, without ever having had a permission.

**Probable cause:** `MergeUpstream()` in `services/repository/merge_upstream.go` checks the permission for the fork, but not for the original.

**Workaround:** Delete the forks of removed users as site administrator, and check the forks before a public repository becomes private. The owner of the original cannot see private forks.

**Evidence:** `tests/security/security-defects.spec.ts`, group `BUG-023`. Manual session: [S-04](MANUAL-TESTING.md#browser).

**Published:** [CVE-2026-24451](https://advisories.gitlab.com/golang/code.gitea.io/gitea/CVE-2026-24451/), which describes the change from public to private.

## BUG-024 - Users with read access can change the wiki with Git over HTTP

**Severity:** High. Instructions in a wiki can be changed or replaced by people who may only read them.

1. As carol, clone `http://<host>/alice/payroll.wiki.git` with user name and token.
2. Change `Home.md`, commit and push.

**Expected:** Refused, as over SSH and in the API (403).

**Actual:** The push is accepted, the page is changed.

**Also affected:** The wiki of a **public** repository can be changed by **every signed-in user**.

**Probable cause:** `httpBase()` in `routers/web/repo/githttp.go` reduces the check to read access, because the hook checks the branches later. The hook does not check wikis. The code for SSH makes an exception for wikis, the code for HTTP does not.

**Workaround:** Disable the wiki where it is not needed. The history of the wiki shows every change.

**Evidence:** `tests/security/security-defects.spec.ts`, group `BUG-024`. Manual session: [S-05](MANUAL-TESTING.md#browser).

**Published:** fixed in [1.26.2](https://blog.gitea.com/release-of-1.26.2/) (#37695). No CVE is named there.

## BUG-025 - The scopes of a token are not enforced for downloads and for Git with a token header

**Severity:** High. A token that may only read the profile can read and **change** private code. A leaked token with a small scope is as dangerous as one with all scopes. It never exceeds the permissions of its user.

1. bob creates a token with the scope `read:user` only.
2. `curl -H "Authorization: token $TOKEN" http://<host>/alice/payroll/raw/branch/main/salaries.csv`
3. `git -c http.extraHeader="Authorization: token $TOKEN" push origin HEAD:main`

**Expected:** 403, as in the API and for Git with user name and token.

**Actual:** Step 2 returns the file, step 3 stores the commit.

**Also affected:** Archives, files of releases, attachments, tokens with `public-only`, and OAuth applications that a user allowed to read only the profile.

**Probable cause:** `CheckRepoScopedToken()` in `services/context/permission.go` returns at once when the token is not sent as a password. The download pages do not check the scope at all.

**Workaround:** None inside Gitea. Give tokens for limited purposes to separate accounts with few permissions, and approve OAuth applications as if they had full access.

**Evidence:** [terminal](evidence/terminal.txt).

**Published:** [CVE-2026-28744](https://advisories.gitlab.com/golang/code.gitea.io/gitea/CVE-2026-28744/) for Git, CVE-2026-20706 and #37698 in [1.26.2](https://blog.gitea.com/release-of-1.26.2/) for downloads.

## BUG-026 - An LFS authorization stays valid after the access was reduced or removed

**Severity:** Medium. The access continues for up to 24 hours (default of `LFS_HTTP_AUTH_EXPIRY`). To download an object, its ID must be known.

1. bob gets an LFS authorization over SSH (`git-lfs-authenticate`). Every Git LFS client does this.
2. alice removes bob, or reduces him to read.
3. bob uses the authorization again.

**Expected:** Refused.

**Actual:** After the removal: known objects can be downloaded, and the list of locks shows the names of files that were locked later. After the reduction to read: new objects are still stored. Creating a lock is refused.

**Probable cause:** `authenticate()` in `services/lfs/server.go` accepts the authorization when the permission check has failed, and does not repeat the check for its user.

**Workaround:** A short `LFS_HTTP_AUTH_EXPIRY`, for example 20 minutes. Not tested.

**Evidence:** [terminal](evidence/terminal.txt).

**Published:** fixed in [1.26.2](https://blog.gitea.com/release-of-1.26.2/) (#37695).

## BUG-027 - Git reveals whether a private repository exists

**Severity:** Medium. Names can be tried, for example of customers or projects. No content is visible.

| Request without access | Private repository | Missing repository |
|---|---|---|
| SSH, clone | "not authorized to read" | "Cannot find repository" |
| SSH, push | "not authorized to write" | "Push to create is not enabled" |
| HTTP, push, signed in | 404 | 403, "Push to create is not enabled" |
| HTTP, push, **anonymous**, archived repository | 403, "This repo is archived" | 401 |
| HTTP with a `public-only` token | 403 | 500 |

**Expected:** The same answer, as in the browser and the API (DIS-01, SWEEP-01).

**Workaround:** No confidential information in the names of repositories.

**Evidence:** [terminal](evidence/terminal.txt).

## BUG-028 - The old address of a renamed private repository reveals its new name to everybody

**Severity:** Medium. Works without an account. The old address must be known.

1. alice renames the private repository `payroll` to `merger-with-example-corp`.
2. An anonymous visitor opens the old address.

**Expected:** 404, as for a missing repository.

**Actual:** 301 to `/alice/merger-with-example-corp`. The same in the API and for Git over HTTP. The new address itself answers with 404.

**Probable cause:** `RedirectToRepo()` in `services/context/repo.go` does not check the permission.

**Workaround:** Create a new repository instead of renaming when the name is confidential.

**Evidence:** [terminal](evidence/terminal.txt).

## BUG-029 - Current titles and descriptions stay visible after the access was lost

**Severity:** Medium. These are not old copies: **changes after the removal** are visible.

| Who | Where | What |
|---|---|---|
| A removed collaborator | Notifications, page and API | The current title of the issue |
| A removed collaborator | `/user/starred` | The current description of the repository |
| A removed collaborator with a fork | `parent` of the fork in the API | The current description |
| A watcher of a public repository that became private | `/notifications/subscriptions` | The titles of new issues in which he is mentioned |

**Expected:** Nothing about the private repository.

**Workaround:** None for the lists. No confidential information in titles.

**Evidence:** `tests/security/security-defects.spec.ts`, group `BUG-029`. Manual session: [S-09](MANUAL-TESTING.md#browser).

## BUG-030 - A token for public repositories only lists private ones

**Severity:** Medium. Names, descriptions and settings of private repositories, no code. A token of the user is needed.

1. bob creates a token with `public-only`, `read:repository` and `read:user`.
2. `GET /user/repos`, `/repositories/{id}`, `/user/starred` or `/user/subscriptions`

**Expected:** Only public repositories. `GET /repos/{owner}/{repo}` correctly answers with 403.

**Actual:** Private repositories are listed.

**Published:** CVE-2026-25714, fixed in [1.26.2](https://blog.gitea.com/release-of-1.26.2/).

## BUG-031 - The public list of topics contains topics of private repositories

**Severity:** Low. It does not show which repository has the topic.

1. alice adds a new topic to the private repository.
2. An anonymous visitor calls `GET /api/v1/topics/search?q=<topic>`.

**Actual:** The topic is listed with `repo_count: 1`.

**Workaround:** No confidential words as topics.

## Observations

| Observation | Assessment |
|---|---|
| An administrator of a repository can add Actions secrets in the browser, but not through the API | Inconsistent. The API is stricter |
| Deleting the deploy key of another repository answers with 500, a missing key with 204 | The key is not deleted. Shows that a number is in use somewhere |
| Setting a milestone of another repository, or a missing one, answers with 500 | Nothing is changed |
| A feed (`.rss`) can be read with a token without the scope for repositories | The same gap as BUG-025, published as [CVE-2026-27761](https://advisories.gitlab.com/golang/code.gitea.io/gitea/CVE-2026-27761/). Seen in the exploration, no own test |
