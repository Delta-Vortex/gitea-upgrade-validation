# Test Plan - Issue Workflow, Gitea 1.25.5 (QA-013)

## Scope

Issues in the web interface: list, new issue, issue page, comments, labels, assignees, status, title. Not in scope: pull requests, projects, milestones, administration, fixes of Gitea.

**Roles:** maintainer = write access (`bob`), contributor = read access to a private repository (`carol`), no access (`dave`, anonymous visitor). All data is synthetic.

## How results are obtained

| Method | Meaning |
|---|---|
| **Automated** | Assertions in `tests/acceptance/`, repeatable with one command |
| **Observed** | Exploratory sessions in a real browser. The input was sent step by step by scripts, the result was judged from screenshots, the measured page and the speech output. See [SESSION-NOTES.md](SESSION-NOTES.md) |
| **By hand** | A person with mouse, keyboard and Windows Narrator, without scripts. See [MANUAL-SESSION.md](MANUAL-SESSION.md) |

An axe scan alone does not decide any criterion.

## Structured test cases

| ID | Case | Criterion | Method | Result |
|---|---|---|---|---|
| AT-01 | Contributor creates, finds and comments on an issue | 001, 005 | Automated | Passed |
| AT-02 | Contributor cannot manage issues of others, also not with direct requests | 002 | Automated | Passed |
| AT-03 | Maintainer labels, assigns, closes, reopens, removes label and assignee | 002, 005 | Automated | Passed |
| AT-04 | Empty title, title of spaces, more than 255 characters | 003, 008 | Automated | Passed |
| AT-05 | Lost connection, lost session: the text survives | 003 | Automated | Passed, messages BUG-013 |
| AT-06 | Comment without text | 003 | Automated | Button passed, Ctrl+Enter **failed**: BUG-012 |
| AT-07 | Title changed, cancelled, emptied | 003, 008 | Automated | Emptied title **failed**: BUG-010 |
| AT-08 | No access: pages, lists, search, feeds, attachments, API, withdrawn access | 004 | Automated | Passed |
| AT-09 | Complete workflow with key presses only | 006 | Automated, observed | Passed with Escape, **failed** with Tab: BUG-004 |
| AT-10 | Write and Preview with the keyboard | 006 | Automated, observed | **Failed**: BUG-007 |
| AT-11 | Tab order, no keyboard trap | 006, 007 | Automated, observed | Passed |
| AT-12 | Visible focus | 007 | Automated, observed | **Failed** for the upload area: BUG-009 |
| AT-13 | Accessible names and states | 007 | Automated, observed | **Failed**: BUG-005, BUG-008 |
| AT-14 | Contrast | 007 | Automated | **Failed**: BUG-014 |
| AT-15 | Orca: create, wrong input, label, close, change the title | 008 | Observed | **Partly failed**: BUG-005, BUG-008, BUG-010, BUG-011 |
| AT-16 | 320 CSS pixels: long content, open menus, workflow | 005, 009 | Automated, observed | Passed except the assignee filter: BUG-006 |
| AT-17 | 200 % zoom: real browser zoom, and the resulting size of 640 x 400 | 009 | Observed, automated | Passed |
| AT-18 | Larger text spacing (WCAG 1.4.12) at 320 and 640 pixels | 009 | Observed | Passed |
| AT-19 | axe on eight page states against a list of accepted violations | 010 | Automated | Passed |

## Checklist for the tests by hand

`npm run manual` starts a small Gitea 1.25.5 with synthetic data. It needs no Docker and shows the address and the password. The manual session of 2026-12-28 did its cases H-01 to H-15. Still open:

| ID | Step | Expected | Result, person, date |
|---|---|---|---|
| M-01 | NVDA with Chrome or Firefox: create an issue with a title of spaces, then with a correct title | The error and the new issue are announced | |
| M-02 | NVDA: choose a label and an assignee | Every entry and its selection are announced | |
| M-03 | NVDA: close and reopen the issue | The new status is announced | |
| M-04 | Real Android phone with Chrome: create, comment, label, close. A phone must be able to reach the test machine | Everything is usable with the touch keyboard open | |
| M-05 | Real iPhone with Safari: the same steps | The same | |
| M-06 | Windows with high contrast (contrast theme): the same steps | Text, focus and status are visible | |
