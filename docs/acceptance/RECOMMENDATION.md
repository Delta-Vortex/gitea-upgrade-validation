# User Acceptance and Release Recommendation - Issue Workflow, Gitea 1.25.5 (QA-013)

**Recommendation: do not approve the wider use yet.** The workflow works with a mouse, with emulated touch and on small screens, and private issues are protected. For people who use only a keyboard or a screen reader, it does not meet the acceptance criteria.

Date: 2026-12-28. Based on automated tests, scripted exploratory sessions and a [manual session on Windows](MANUAL-SESSION.md) with Narrator. CI: [workflow runs](https://github.com/Delta-Vortex/gitea-upgrade-validation/actions/workflows/acceptance.yml).

## Acceptance criteria

| Criterion | Result | Reason |
|---|---|---|
| UAT-001 Create, view, comment | **Met** | |
| UAT-002 Assign, label, close, reopen | **Met** | With the keyboard, only if the menu is closed with Escape (BUG-004) |
| UAT-003 Understandable feedback, no lost input | **Not met** | Entered text always survived. But an emptied title is discarded without a message (BUG-010), a comment of spaces is accepted (BUG-012), two messages are technical (BUG-013) |
| UAT-004 Private issues protected | **Met** | |
| UAT-005 Desktop and mobile sizes | **Met with a restriction** | The core workflow works. The assignee filter can be cut off, depending on the font (BUG-006). Emulated phones only |
| UAT-006 Keyboard alone | **Not met** | Labels and assignees are lost when the menu is left with Tab (BUG-004). The preview cannot be reached (BUG-007) |
| UAT-007 Names, focus, order | **Not met** | Menus do not expose the selection (BUG-005), missing names (BUG-008), no visible focus on the upload area (BUG-009) |
| UAT-008 Errors and status for assistive technology | **Not met** | Narrator does not announce the error for a new issue, Orca does (BUG-015). Neither announces a closed issue or a selected label (BUG-011, BUG-005). A refused title gives no message at all (BUG-010) |
| UAT-009 200 % zoom and 320 CSS pixels | **Met with a restriction** | The core workflow works. The assignee filter is cut off at 320 pixels (BUG-006) |
| UAT-010 Reproducible automated checks | **Met** if the job `acceptance` in the [workflow runs](https://github.com/Delta-Vortex/gitea-upgrade-validation/actions/workflows/acceptance.yml) is green | The first run found two problems of the tests, both corrected. The jobs of QA-011 have the same results as before |

## Conditions for the approval

1. Fix **BUG-004, BUG-005 and BUG-008**. They stop keyboard and screen reader users from managing issues reliably.
2. Fix or accept in writing: BUG-006, BUG-007, BUG-009, BUG-010, BUG-011, BUG-014 and BUG-015.
3. Let a person who uses NVDA or another screen reader every day complete the workflow.
4. Test on at least one real Android phone and one real iPhone.

Until then, a limited use by a known group is possible if nobody in it depends on a keyboard or a screen reader.

## An upgrade to 1.27.3 does not solve it

The defects were also checked on a clean installation of **1.27.3** on 2026-12-28. Newer versions exist and were not checked. BUG-004 to BUG-012 and BUG-014 still exist there (BUG-004 and BUG-005 checked with the label menu). In BUG-008 only the name of the reaction menu was added. In BUG-013 the message for a lost connection is unchanged, a lost session was not assessed. BUG-015 was not checked. The fixes must come from the Gitea project or from an own change. Whether the project already knows the defects was not researched.

## Open points

| Risk or limitation | Consequence |
|---|---|
| No physical phone or tablet | Touch keyboard, TalkBack, VoiceOver and the real Safari are unknown |
| Narrator and Orca tested, NVDA not. No regular screen reader user | The two already behave differently, so NVDA can too |
| The local runs did not use Docker | See the [execution report](EXECUTION-REPORT.md#environment). CI used the upgraded installation of QA-011 with the official images and had the same results |
| 1.25.5 lacks security fixes of 1.26.0 | Known from [QA-011](../RELEASE-RECOMMENDATION.md) |

## Decisions needed from Product

1. Is WCAG 2.2 AA a condition for the approval, or a goal with a date?
2. Which browsers, phones and screen readers must be supported?
3. Who asks the Gitea project for the fixes, or maintains own ones?
