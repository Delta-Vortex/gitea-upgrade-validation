# Execution Report - Issue Workflow, Gitea 1.25.5 (QA-013)

## Automated results

2026-12-28, Linux, Node.js 22, Playwright 1.66.1. The local runs used Chrome for Testing 159.

| Project | Local | First CI run | |
|---|---|---|---|
| `chrome-desktop`, 1280 x 800 | 26 of 26 | 26 of 26 | |
| `firefox-desktop` | - | 23 of 23 | |
| `chrome-android-emulated`, Pixel 7 | 15 of 15 | 15 of 15 | Emulation in desktop Chrome |
| `safari-ios-emulated`, iPhone 15 | - | **13 of 15** | WebKit of Playwright, not Safari |
| `known-defects` | 14 of 14 fail as registered | 13 of 14 fail as registered | 11 of the 12 defects. BUG-015 has no automated test |
| `unit` of QA-011 | 4 of 4 | 4 of 4 | |

First CI run: commit `3d99fbf`. The results after the corrections are in the [workflow runs](https://github.com/Delta-Vortex/gitea-upgrade-validation/actions/workflows/acceptance.yml).

**QA-011 is not affected.** Its suite still has the same 177 tests. In CI, `validation` and `alternative` are green and `known-defects` is red, as before.

## Corrected test problems

| Result of the first CI run | Cause | Correction |
|---|---|---|
| Two failures in `safari-ios-emulated`: the page is 1002 pixels wide instead of 320 or 640 | Test. Gitea folds the tab bar shortly after loading, and the test measured before that. The screenshots show the correct page. Reproduced in Chrome with an artificial delay | The test waits up to five seconds. What is still cut off then fails |
| BUG-006 was only seen at 320 pixels, registered were 320, 360 and 390 | Test and bug report. The width depends on the font, and CI has other fonts | The test uses 320 pixels, where the defect always occurs. The bug report names the fonts |

| Result of the run on commit `f7cbe3d` | Cause | Correction |
|---|---|---|
| One failure in `firefox-desktop`: at 320 pixels the issue is not created, the form stays open | Test. The upload field appears shortly after loading and moves the button Create Issue 40 pixels down. The server log shows that no request was sent. A movement during the click gives the same result in Chrome, 10 of 10 times | The test waits until the upload field is visible before it uses the form |

**Do the tests notice a problem?** Checked by hand: the access test fails when it runs as a user with access, the reflow test fails with the defective assignee filter, the axe test fails with an added button without a name (this check is part of the suite).

## Results by hand

15 cases on Windows 11 with Chrome and Windows Narrator: 7 passed, 8 failed because of 7 defects, one of them new (BUG-015). Details: [MANUAL-SESSION.md](MANUAL-SESSION.md).

## Observed results

| Session | Result |
|---|---|
| 1 Layout and tab order | Layout good at all sizes. Preview not in the tab order. Entries of open menus are separate tab stops |
| 2 Wrong input and interruptions | Entered text always survived. Four weaknesses: BUG-010, BUG-012, two messages of BUG-013 |
| 3 Keyboard only | Workflow possible. Selections are lost with Tab |
| 4 Small screens, zoom, long content | Good, except the assignee filter |
| 5 Screen reader Orca | New issue good. Menus, status and title poor |
| 6 Access to private issues | No leak found |
| 7 Version 1.27.3 | Same defects |

Details: [SESSION-NOTES.md](SESSION-NOTES.md).

## Environment

| | Local runs | CI |
|---|---|---|
| Gitea | 1.25.5, official release file, checksum verified, clean installation, **without Docker** | 1.24.7 with the small data set of QA-011, upgraded to 1.25.5, official images |
| Database | PostgreSQL 14.25 | PostgreSQL 14 |
| Browsers | Chrome 159 | Chrome, Firefox, WebKit |
| Screen reader | Orca 46.1 | None |

The manual session used a third installation, see [MANUAL-SESSION.md](MANUAL-SESSION.md).

Docker Hub was not reachable from the local machine, so `scripts/accept.ts` was only run completely in CI.

## Not tested

- Physical phones and tablets, real Safari, Edge
- NVDA, VoiceOver, TalkBack
- Voice control, screen magnifiers, high contrast mode, the dark theme
- Languages other than English, languages written from right to left
- Issue templates, attachments through the page (only that the file dialog opens with the keyboard), time tracking, due dates, dependencies, selecting several issues in the list
- The older editor ("Use the legacy editor instead")
