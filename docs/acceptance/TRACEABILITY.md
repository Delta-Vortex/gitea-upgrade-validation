# Requirements Traceability Matrix (QA-013)

Files are in `tests/acceptance/`. The tests carry the criterion as a tag, e.g. `npm run accept -- --grep @UAT-004`. Every run writes the results by criterion to `summary.md`.

| Criterion | Automated tests | Observed | By hand | Defects | Status |
|---|---|---|---|---|---|
| UAT-001 | `workflow`, `keyboard` | Sessions 1, 3, 5 | H-03, H-11 | - | Met |
| UAT-002 | `workflow`, `keyboard` | Sessions 3, 5, 6 | H-05 to H-07, H-11, H-13 | BUG-004 | Met |
| UAT-003 | `validation` | Session 2 | H-01, H-02, H-04 | BUG-010, BUG-012, BUG-013 | Not met |
| UAT-004 | `access` | Session 6 | - | - | Met |
| UAT-005 | `workflow` on desktop and emulated phones | Session 4 | H-09 to H-11 | BUG-006 | Met with a restriction |
| UAT-006 | `keyboard` | Session 3 | H-05 to H-08 | BUG-004, BUG-007 | Not met |
| UAT-007 | `keyboard`, `axe` | Sessions 1, 5 | H-13 | BUG-005, BUG-008, BUG-009, BUG-014 | Not met |
| UAT-008 | `validation` | Session 5 | H-13 to H-15 | BUG-005, BUG-010, BUG-011, BUG-015 | Not met |
| UAT-009 | `reflow`, `axe` | Session 4 | H-09 to H-12 | BUG-006 | Met with a restriction |
| UAT-010 | `axe`, workflow `acceptance.yml` | - | - | - | Met if [CI](https://github.com/Delta-Vortex/gitea-upgrade-validation/actions/workflows/acceptance.yml) is green |

Every defect except BUG-015 has a test in `acceptance-defects.spec.ts`.

| Deliverable | Document |
|---|---|
| Manual test plan | [TEST-PLAN.md](TEST-PLAN.md) |
| Execution report | [EXECUTION-REPORT.md](EXECUTION-REPORT.md) |
| Manual session | [MANUAL-SESSION.md](MANUAL-SESSION.md) |
| Session notes | [SESSION-NOTES.md](SESSION-NOTES.md) |
| Compatibility matrix | [COMPATIBILITY.md](COMPATIBILITY.md) |
| Accessibility assessment | [ACCESSIBILITY.md](ACCESSIBILITY.md) |
| Defect reports | [BUG-REPORTS.md](BUG-REPORTS.md) |
| Recommendation | [RECOMMENDATION.md](RECOMMENDATION.md) |
