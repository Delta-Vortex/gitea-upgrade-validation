# Execution Report - Access Control, Gitea 1.25.5 (QA-015)

## Automated results

2026-12-29, Linux, Node.js 22, Playwright 1.66.1, Chrome.

| Project | Result |
|---|---|
| `authorization` | 85 of 85 passed, 14 minutes |
| `known-defects` | 22 of 22 fail as registered: BUG-023 to BUG-031 |

**CI** with the official images: see the [workflow runs](https://github.com/Delta-Vortex/gitea-upgrade-validation/actions/workflows/security.yml).

### Results by criterion

| Criterion | Tests | Defects | Result |
|---|---|---|---|
| SEC-001 Matrix | 50 | - | **Met.** 49 operations with six roles, in the browser, the API, Git over HTTP and SSH |
| SEC-002 No access without permission | 56 | BUG-023, BUG-027, BUG-028, BUG-031 | **Not met.** Direct access is always refused. A fork opens an indirect way to the content, and Git reveals the existence |
| SEC-003 Read-only | 51 | BUG-024 | **Not met.** Code and settings are protected, the wiki is not |
| SEC-004 Other private repository | 5 | - | **Met** |
| SEC-005 Reduction | 10 | BUG-026 | **Met with a restriction.** Applies to the next request, also in sessions, tokens and SSH. Exception: LFS authorizations |
| SEC-006 Removal | 9 | BUG-023, BUG-026, BUG-029 | **Not met** |
| SEC-007 Revoked tokens | 4 | - | **Met.** Also for OAuth and SSH keys |
| SEC-008A Tokens cannot exceed the permissions of their user | 3 | - | **Met.** Also for the widest scope, and after a later reduction |
| SEC-008B Tokens cannot exceed their granted scopes | 2 | BUG-025, BUG-030 | **Not met.** The API and Git with user name and token respect the scope. Downloads and Git with a token header do not |
| SEC-009 Refused operations | 65 | BUG-024, BUG-027 to BUG-031 | **Partly met.** No refused operation changed anything. Disclosures: see the defects |
| SEC-010 CI | 2 | - | **Met** if CI is green. Own workflow |

A test can belong to several criteria.

## Does the suite find problems?

| Check | Result |
|---|---|
| Every operation of the matrix also with the roles that may do it | All work and change something |
| All 130 changing operations of the API as the owner | 99 work. For 31 the test data has no object, or nobody may do it. They are listed in `api-sweep.spec.ts`. A refusal of these proves less |
| Wrong permission on purpose: the read-only user may write, and a removal has no effect | The 8 tests that depend on it fail. KEEP-01 did not notice that the removal had no effect. It was corrected, and KEEP-03 in the same way |
| BUG-024 | Found by the comparison of the state in the matrix, not by a planned test |

## Other versions

The defect tests with the installation upgraded from 1.24.7:

| Version | Defects that no longer occur | Still there |
|---|---|---|
| 1.26.4 | BUG-023 to BUG-026, BUG-030 | BUG-027, BUG-028, BUG-029, BUG-031 |
| 1.27.3 | BUG-023 to BUG-026, BUG-030 | BUG-027, BUG-028, BUG-029 partly, BUG-031 |
| **29.0.0**, the newest on 2026-12-29 | BUG-023 to BUG-026, BUG-028, BUG-030 | BUG-027 partly, BUG-029 partly, BUG-031 |

The regression suite was also run once with 29.0.0: 73 of 85 passed. **The 12 failures were not assessed completely.** Some come from the new version, for example 34 new or changed API operations without test data, and a list of workflow runs that is now open to collaborators. They are reviewed in the follow-up ticket for the upgrade, not here.

Since 28.0.0, the version numbers of Gitea have no leading "1.".

## Corrected test problems

| Result | Cause | Correction |
|---|---|---|
| Four failures in the first complete run, "changes after a refused action" | Gitea finishes statistics, activities and the check for conflicts up to four seconds after an earlier, permitted change | Longer quiet time before the comparison. Calculated values are not compared. No retries |
| A defect test for LFS passed | It read the object with a wrong kind of sign-in | Corrected, with a check that the owner can read objects |
| A mention of the repository on a page for anonymous visitors | It was the own search word in the address for the sign-in | Removed before the comparison |
| Setup failed with 1.27.3 | Gitea sends a header that `fetch()` does not accept | Header removed in `seed/lfs.ts` |

## Changes after the review

| Finding | Change |
|---|---|
| REV-001 Token scopes | SEC-008 is split into SEC-008A (met) and SEC-008B (not met, BUG-025). The tests carry the new tags |
| Scope | The complete validation of 29.0.0 belongs in a follow-up ticket |

## Environment

| | Local | CI |
|---|---|---|
| Installation | `compose.yaml`: 1.24.7 with the data of QA-011, upgraded to 1.25.5 | The same |
| Images | Built locally from the official Gitea release files (checksums verified) and PostgreSQL 14.25, because Docker Hub was not reachable. OpenSSH as in the official image | Official images |

## Effect on the existing suites

`support/git.ts`, `support/known-defect.ts` and `seed/lfs.ts` were extended.

| Suite | Result with these changes |
|---|---|
| QA-011, unit tests | 4 of 4 passed |
| QA-011, `npm run validate` to 1.25.5, small data | 163 of 163 passed |
| QA-013 and QA-014 | Not repeated locally, they run in CI |

## Not tested

- Packages and container registries, projects, Actions runs and their logs
- Two-factor sign-in, external sign-in, several Gitea servers
- Limited visibility of users and organizations
- Response times as a sign that a repository exists
- The published vulnerabilities listed in the [risk assessment](RISK-ASSESSMENT.md#published-vulnerabilities-that-were-not-tested-here)
