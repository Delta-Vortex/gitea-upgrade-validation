# Execution Report - Issue Workflow, Gitea 1.25.5 (QA-013)

## Automated results

2026-12-28, Linux, Node.js 22, Playwright 1.66.1, Chrome for Testing 159.

| Project | Passed | Failed | |
|---|---|---|---|
| `chrome-desktop`, 1280 x 800 | 26 | 0 | |
| `chrome-android-emulated`, Pixel 7 | 15 | 0 | Emulation in desktop Chrome |
| `firefox-desktop` | - | - | **Not run yet**, only in CI |
| `safari-ios-emulated`, iPhone 15 | - | - | **Not run yet**, only in CI. WebKit of Playwright, not Safari |
| `known-defects` | 0 | 14 | All 14 exactly as registered, 11 defects |
| `unit` of QA-011 | 4 | 0 | |

`npx playwright test --list` shows the same 177 tests for the suite of QA-011 as before. Its complete run needs Docker and happens in CI.

**Do the tests notice a problem?** Checked by hand: the access test fails when it runs as a user with access, the reflow test fails with the defective assignee filter, the axe test fails with an added button without a name (this check is part of the suite).

## Observed results

| Session | Result |
|---|---|
| 1 Layout and tab order | Layout good at all sizes. Preview not in the tab order. Entries of open menus are separate tab stops |
| 2 Wrong input and interruptions | Entered text always survived. Four weaknesses: BUG-010, BUG-012, two messages of BUG-013 |
| 3 Keyboard only | Workflow possible. Selections are lost with Tab |
| 4 Small screens, zoom, long content | Good, except the assignee filter |
| 5 Screen reader Orca | New issue good. Menus, status and title poor |
| 6 Access to private issues | No leak found |
| 7 Newest version 1.27.3 | Same defects |

Details: [SESSION-NOTES.md](SESSION-NOTES.md).

## Environment

| | Local runs | CI |
|---|---|---|
| Gitea | 1.25.5, official release file, checksum verified, clean installation, **without Docker** | 1.24.7 with the data of QA-011, upgraded to 1.25.5, official images |
| Database | PostgreSQL 14.25 | PostgreSQL 14 |
| Browsers | Chrome 159 | Chrome, Firefox, WebKit |
| Screen reader | Orca 46.1 | None |

Docker Hub was not reachable from the local machine. `scripts/accept.ts` therefore runs completely for the first time in CI.

## Not tested

- Physical phones and tablets, real Safari, Edge
- NVDA, Windows Narrator, VoiceOver, TalkBack
- Voice control, screen magnifiers, high contrast mode, the dark theme
- Languages other than English, languages written from right to left
- Issue templates, attachments through the page (only that the file dialog opens with the keyboard), time tracking, due dates, dependencies, selecting several issues in the list
- The older editor ("Use the legacy editor instead")
