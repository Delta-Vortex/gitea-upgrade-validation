# Security Test Plan - Access Control, Gitea 1.25.5 (QA-015)

## Goal

Find out whether permissions are enforced in the same way by the browser, the REST API and Git, and whether a changed permission applies at once. Decide whether 1.25.5 can be used by more teams.

## Scope

Private repositories of a user and of an organization: roles, isolation, reduced and removed permissions, tokens and their scopes, traces of a private repository. Not in scope: fixes of Gitea, a complete penetration test, load, two-factor and external sign-in, package and container registries.

## Decisions of the lead (2026-12-29)

| Topic | Decision |
|---|---|
| Effect of a change | On the next new request. Operations that are already running are assessed separately |
| Teams | Direct collaborators completely. Teams with representative cases: membership, inheritance, removal |
| Private forks | Describe what happens. A retained fork is a risk, unless it contradicts the documentation or a requirement |
| Existence of a private repository | Must not be visible through different answers or metadata |
| Git | HTTP and SSH |
| Known defects in CI | Own job that stays red while the defects exist |
| Sessions | Test existing sessions without signing out |
| Copies | Distinguish downloaded or cloned content from continued access to the server |
| Refused operations | Content, settings and permissions must be unchanged |
| Severity | By demonstrated impact |
| Token scopes | SEC-008 is assessed as two requirements, SEC-008A and SEC-008B (review of the pull request) |

## Method

- **Installation:** the one of QA-011: 1.24.7 with synthetic data, upgraded to 1.25.5, PostgreSQL 14, Docker Compose on one machine. All accounts, repositories and tokens are synthetic.
- **Vault:** a private repository with one object of every kind. Every text in it contains a marker. A marker in an answer to somebody without access is a disclosure.
- **State:** before and after refused operations, every table of the database, every file and every reference of the repositories, LFS objects and attachments are compared (`support/security.ts`). Not compared: the time of the last activity of a user or a key, and values that Gitea calculates in the background.
- **Controls:** every operation of the matrix must also work for the roles that may do it, and change something. The API requests are repeated as the owner. Without this, a wrong request would look like a correct refusal.
- **Missing repository:** every answer to a user without access is compared with the answer for a repository that does not exist.
- **Manual investigation:** pages in Chrome and commands in a terminal, see [MANUAL-TESTING.md](MANUAL-TESTING.md).

| Role | Account |
|---|---|
| Anonymous | - |
| Unrelated user | dave |
| Read-only collaborator | carol |
| Write collaborator | bob |
| Administrator of the repository | wendy |
| Owner | alice |

## Test cases and traceability

Files are in `tests/security/`. The tests carry the criterion as a tag, e.g. `npm run authorize -- --grep @SEC-005`.

| Criterion | Automated tests | Manual | Defects |
|---|---|---|---|
| SEC-001 Matrix | MATRIX-01 to MATRIX-49, SWEEP-03 | S-01 | - |
| SEC-002 No access without permission | MATRIX, SWEEP-01, DIS-01 to DIS-03 | S-03, S-04, S-06, S-08 | BUG-023, BUG-027, BUG-028, BUG-031 |
| SEC-003 Read-only | MATRIX, SWEEP-02, SWEEP-03 | S-05 | BUG-024 |
| SEC-004 Other private repository | ISO-01 to ISO-04 | - | - |
| SEC-005 Reduction | LIFE-01 to LIFE-04, TEAM-01, TEAM-02, RUN-01, RUN-02, DIS-03, SCOPE-02 | S-02 | BUG-026 |
| SEC-006 Removal | LIFE-01 to LIFE-04, TEAM-01, TEAM-02, KEEP-01 to KEEP-03 | S-03, S-04, S-09 | BUG-023, BUG-026, BUG-029 |
| SEC-007 Revoked tokens | TOK-01 to TOK-04 | - | - |
| SEC-008A Tokens cannot exceed the permissions of their user | SCOPE-01, SCOPE-02, SCOPE-04 | - | - |
| SEC-008B Tokens cannot exceed their granted scopes | SCOPE-03, SCOPE-05 | S-07 | BUG-025, BUG-030 |
| SEC-009 Refused operations | MATRIX, SWEEP-01, SWEEP-02, SWEEP-04, ISO, DIS-01, DIS-02, TOK-04, SCOPE-04 | S-02 | BUG-024, BUG-027 to BUG-031 |
| SEC-010 CI | `.github/workflows/security.yml`, SWEEP-04, SWEEP-05 | - | - |

Confirmed defects have their own tests in `security-defects.spec.ts`. They keep the normal expectation and fail while the defect exists.
