# Gitea Upgrade Validation

Validates an upgrade of [Gitea](https://about.gitea.com/) on an existing installation, and the rollback. Built with Docker Compose, [Playwright](https://playwright.dev/) and TypeScript for QA-011: Gitea 1.24.7 to 1.25.0 on PostgreSQL 14.

**Result: 1.25.0 is rejected.** The data survives the upgrade and the rollback works, but 1.25.0 has a critical security defect. 1.25.5 is the validated alternative within this scenario. See the [release recommendation](docs/RELEASE-RECOMMENDATION.md).

**Issue workflow in 1.25.5 (QA-013): not approved for wider use yet.** It works with a mouse, by touch and on small screens, but not reliably with a keyboard or a screen reader. See the [recommendation](docs/acceptance/RECOMMENDATION.md).

**Webhook integration in 1.25.5 (QA-014): webhooks alone are not ready for wider use.** Together with a regular reconciliation through the API they met the requirements for the current state of the issues in the test environment, but not for the complete history of the events. See the [recommendation](docs/integration/RECOMMENDATION.md).

**Access control in 1.25.5 (QA-015): not approved for wider use.** Direct access to private repositories is enforced correctly and at once. Indirect ways are not: a removed user can still get new private code through an old fork. See the [recommendation](docs/security/RECOMMENDATION.md).

Upgrade, QA-011:

- [Release recommendation](docs/RELEASE-RECOMMENDATION.md)
- [Test plan and coverage](docs/TEST-PLAN.md)
- [Test results](docs/TEST-RESULTS.md)
- [Bug reports](docs/BUG-REPORTS.md)
- [Runbook for the upgrade and the rollback](docs/RUNBOOK.md)

User acceptance and accessibility, QA-013:

- [Recommendation](docs/acceptance/RECOMMENDATION.md) and [bug reports](docs/acceptance/BUG-REPORTS.md)
- [Manual session on Windows with Narrator](docs/acceptance/MANUAL-SESSION.md)
- [Test plan](docs/acceptance/TEST-PLAN.md), [execution report](docs/acceptance/EXECUTION-REPORT.md) and [session notes](docs/acceptance/SESSION-NOTES.md)
- [Accessibility assessment](docs/acceptance/ACCESSIBILITY.md)
- [Traceability](docs/acceptance/TRACEABILITY.md) and [compatibility](docs/acceptance/COMPATIBILITY.md)

Webhook integration and SQL reconciliation, QA-014:

- [Recommendation](docs/integration/RECOMMENDATION.md) and [bug reports](docs/integration/BUG-REPORTS.md)
- [Event delivery and recovery](docs/integration/DELIVERY-INVESTIGATION.md) and [integration risks](docs/integration/INTEGRATION-RISKS.md)
- [SQL reconciliation](docs/integration/SQL-RECONCILIATION.md)
- [Test plan](docs/integration/TEST-PLAN.md) and [execution report](docs/integration/EXECUTION-REPORT.md)

Access control, QA-015:

- [Recommendation](docs/security/RECOMMENDATION.md) and [defect reports](docs/security/BUG-REPORTS.md)
- [Role and permissions matrix](docs/security/PERMISSIONS-MATRIX.md) and [risk assessment](docs/security/RISK-ASSESSMENT.md)
- [Test plan and traceability](docs/security/TEST-PLAN.md), [execution report](docs/security/EXECUTION-REPORT.md) and [manual evidence](docs/security/MANUAL-TESTING.md)

## Setup

Requires [Node.js](https://nodejs.org/) 22.18 or newer, Git, an SSH client, Google Chrome, and [Docker](https://docs.docker.com/get-started/get-docker/) with Compose.

```bash
git clone https://github.com/Delta-Vortex/gitea-upgrade-validation.git
cd gitea-upgrade-validation
npm ci
```

## Running the validation

| Command | What it does |
|---|---|
| `npm run validate` | Failed upgrade with recovery, then upgrade, restart and rollback, with all tests. Must pass |
| `npm run validate:known-defects` | Only the confirmed defects, before and after the upgrade. Fails while they exist |
| `npm run accept` | Acceptance and accessibility tests of the issue workflow in 1.25.5. Must pass |
| `npm run accept:known-defects` | Only the confirmed defects of the issue workflow. Fails while they exist |
| `npm run integrate` | Webhook tests and SQL reconciliation in 1.25.5, with one and with four webhook workers. Must pass |
| `npm run integrate:known-defects` | Only the confirmed defects of the webhooks. Fails while they exist |
| `npm run authorize` | Permissions, isolation, revocation and token scopes in 1.25.5. Must pass |
| `npm run authorize:known-defects` | Only the confirmed defects of the access control. Fails while they exist |
| `npm run manual` | A small Gitea for tests by hand. Needs no Docker |
| `npm run test:unit` | Unit tests of the support code. Needs no Docker |
| `npm run report` | Open the HTML report of the last run |
| `npm run clean` | Remove an installation that an interrupted run left behind |
| `npm run typecheck` | Check the TypeScript code |

A complete run takes about five minutes. It uses the ports 12222, 12525, 12580 and 13000. The acceptance tests also need `npx playwright install firefox webkit`. On Windows, use `npm.cmd` if PowerShell blocks scripts.

## What happens in a run

| Step | Tests (Playwright project) |
|---|---|
| Install 1.24.7 and fill it with synthetic data | `baseline`: data complete, core functions |
| **Maintenance window 1:** shutdown, backup, upgrade with a migration that really fails, recovery | `recovered`: real failure, data identical, core functions |
| **Maintenance window 2:** shutdown, backup, upgrade | `upgraded`: comparison, core functions |
| Restart, then the release decision | `restarted`: comparison, core functions |
| Rollback of the working upgrade | `rolled-back`: data identical, core functions |
| Start 1.24.7 on an upgraded database. Judge the downtime | `window` |

Both windows run the same function, `maintenance()` in `scripts/validate.ts`. **Every error after the backup leads to the rollback**, also one that nobody planned.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `CURRENT_VERSION` | `1.24.7` | Version in use |
| `TARGET_VERSION` | `1.25.0` | Version to validate |
| `START_TIMEOUT` | `300` | Seconds until a version that does not become ready counts as failed |
| `BULK_COMMENTS` | `200000` | Additional comments in the database |
| `BULK_MEGABYTES` | `100` | Additional Git data |
| `RUN_ID` | date and time | Name of the results folder |
| `HTTP_PORT`, `SSH_PORT`, `SMTP_PORT`, `WEBHOOK_PORT` | see above | Ports on this machine |
| `GITEA_IMAGE`, `POSTGRES_IMAGE` | `gitea/gitea`, `postgres:14` | Images, e.g. from an internal registry |

UPG-03, CORE-07 and CORE-16 contain facts about 1.24 and 1.25. Review them before validating another minor version.

## Project structure

```
compose.yaml   The installation under test
compose.integration.yaml   Number of webhook workers, only for the integration tests
environment/   Start, backup, restore, broken migration, recording of the state, downtime clock
seed/          Synthetic accounts and data, list of API questions
support/       API, Git, web session, stub runner, mail and webhook receivers, comparison
tests/         Tests by stage, core functions, browser tests, known defects, unit tests
tests/acceptance/  Issue workflow: access, wrong input, keyboard, small screens, axe
tests/integration/ Webhooks: events, content, failures, recovery, order, signature, reconciliation
tests/security/    Access control: matrix, complete API, isolation, lifecycle, tokens, traces
sql/integration/   Reconciliation queries, read-only
scripts/       The complete validation, clean-up, opening the latest report
reporters/     Results by stage, class of every failure
docs/          Recommendation, test plan, results, bug reports, runbook
docs/acceptance/   The same for the issue workflow, with evidence
docs/integration/  The same for the webhooks, with evidence
docs/security/     The same for the access control, with evidence
```

## Results and evidence

Every run writes to `test-results/<run ID>/`:

- `summary.md`: results by stage, failures with their class, operations and downtime
- `report/`, `junit.xml`: HTML report and JUnit results
- `state/`: everything that was recorded and compared
- `logs/`: log of the upgrade and of the last version

Tokens, keys and the backup are in `private/`, which is deleted at the end and never uploaded. All data is synthetic.

## Known defects

Tests of confirmed defects keep their normal assertions and fail until the defect is fixed. `knownDefect()` registers the exact wrong behaviour. Any other failure is reported as new. The same tests run before the upgrade: they pass there, which proves that the upgrade causes the defect.

## Continuous integration

`.github/workflows/upgrade-validation.yml` runs on every push and pull request to `main`, and on demand with other versions.

| Job | Expected result |
|---|---|
| `validation` | Green. A failure needs investigation: application defect, test defect or environment problem |
| `known-defects` | Red while 1.25.0 is the target: its defects are confirmed |
| `alternative` | Green. Upgrade to 1.25.5, where the defects do not exist |

`.github/workflows/acceptance.yml` tests the issue workflow in Chrome, Firefox and emulated phones:

| Job | Expected result |
|---|---|
| `acceptance` | Green. A failure needs investigation: application defect, test defect or environment problem |
| `acceptance-known-defects` | Red while 1.25.5 has the defects of the [bug reports](docs/acceptance/BUG-REPORTS.md) |

`.github/workflows/integration.yml` tests the webhooks:

| Job | Expected result |
|---|---|
| `integration` | Green. A failure needs investigation: application defect, test defect or environment problem |
| `integration-known-defects` | Red while 1.25.5 has the defects of the [bug reports](docs/integration/BUG-REPORTS.md) |

`.github/workflows/security.yml` tests the access control:

| Job | Expected result |
|---|---|
| `security` | Green. A failure needs investigation: application defect, test defect or environment problem |
| `security-known-defects` | Red while 1.25.5 has the defects of the [defect reports](docs/security/BUG-REPORTS.md) |
