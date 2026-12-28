# Accessibility Assessment - Issue Workflow, Gitea 1.25.5 (QA-013)

Assessed: issue list, new issue, issue page with its menus. This is an assessment of one workflow, not a certificate of conformance.

**Result:** the workflow does not conform to WCAG 2.2 Level AA. Ten criteria fail.

## WCAG 2.2, criteria that matter for this workflow

| Criterion | Level | Result | Method | Finding |
|---|---|---|---|---|
| 1.1.1 Non-text content | A | Fail | axe | Links of the avatars in the comments have no text |
| 1.3.1 Info and relationships | A | Fail | Observed, axe | The field for a changed title and the dependency field have no label (BUG-008) |
| 1.4.1 Use of color | A | Pass | Observed | The status has a symbol and text |
| 1.4.3 Contrast | AA | Fail | axe | 2.56 to 3.98 instead of 4.5 (BUG-014) |
| 1.4.4 Resize text | AA | Pass | Observed | 200 % |
| 1.4.10 Reflow | AA | Fail | Automated | Assignee filter (BUG-006) |
| 1.4.12 Text spacing | AA | Pass | Observed | |
| 2.1.1 Keyboard | A | Fail | Automated | Preview (BUG-007) |
| 2.1.2 No keyboard trap | A | Pass | Automated | |
| 2.4.1 Bypass blocks | A | Pass | Observed | Landmarks and headings, but no skip link |
| 2.4.2 Page titled | A | Pass | Observed | The title does not contain the status |
| 2.4.3 Focus order | A | Pass | Automated, observed | |
| 2.4.4 Link purpose | A | Fail | axe | Links of the avatars |
| 2.4.7 Focus visible | AA | Fail | Automated | Upload area (BUG-009) |
| 2.4.11 Focus not obscured | AA | Fail | Observed | An open menu covers the focused button (BUG-004) |
| 2.5.8 Target size | AA | Review | axe | Counters of 20 to 23 pixels next to Watch, Star and Fork. Exceptions of the criterion were not examined |
| 3.3.1 Error identification | A | Fail | Automated | Emptied title (BUG-010) |
| 3.3.2 Labels or instructions | A | Review | Observed | The title of a new issue has only a placeholder. Orca reads it, but it disappears while typing |
| 4.1.2 Name, role, value | A | Fail | Automated, Orca, Narrator | BUG-005, BUG-008 |
| 4.1.3 Status messages | AA | Review | Automated, Orca, Narrator | Error messages are in a live region. Orca announces them, Narrator does not (BUG-015). A changed status reloads the page, so this criterion does not cover it. UAT-008 does (BUG-011) |

## Automated scan

axe-core 4.14 with the rules for WCAG 2.0 to 2.2, A and AA. `tests/acceptance/axe.spec.ts` contains the accepted number of elements for each rule and page. More elements or a new rule fail the test.

| Rule | Assessment |
|---|---|
| `aria-required-children` | Confirmed, part of BUG-005: the search field is inside the list |
| `button-name`, `label` | Confirmed: BUG-008 |
| `color-contrast` | Confirmed: BUG-014 |
| `link-name` | Confirmed in the accessibility tree of Chrome. Orca derives a name from the address |
| `target-size` | See 2.5.8 |
| `aria-allowed-attr`, `aria-prohibited-attr` | Wrong attribute on the font button and on a symbol. No effect noticed |
| `label-content-name-mismatch` | Number of notifications is not in the name. Depends on the data |

**What the scan did not find:** BUG-004, BUG-006, BUG-007, BUG-009, BUG-010, BUG-011, BUG-015 and the missing selection of BUG-005. They needed a keyboard, a small screen or a screen reader. Two screen readers gave two different results, so one is not enough.
