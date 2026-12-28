# Manual Session (QA-013)

Carried out by hand by the assignee of the ticket. No scripts sent any input. The steps were given one at a time, the screenshots were taken during the session. Automated results are in the [execution report](EXECUTION-REPORT.md), scripted exploratory sessions in the [session notes](SESSION-NOTES.md).

| | |
|---|---|
| Date and time | 2026-12-28, 14:51 to 15:17 |
| Computer | Windows 11 Home 26H2, build 26300, large desktop monitor, mouse and keyboard |
| Browser | Chrome 159.0.8154.110, dark theme of Gitea |
| Screen reader | Windows Narrator |
| Application | Gitea 1.25.5, official Windows file with SQLite, started with `npm run manual`. Synthetic data |
| Role | `bob`, write access |

## Results

| ID | Action | Observation | Result |
|---|---|---|---|
| H-01 | New issue, description filled in, title empty, Create Issue | "Please fill out this field." The text stays | Passed |
| H-02 | Title of three spaces, Create Issue | Red message "Title cannot be empty". The text stays. [Screenshot](evidence/manual/H-02-title-of-spaces.png) | Passed |
| H-03 | Correct title, Create Issue | Issue #4 is created with title and text | Passed |
| H-04 | Edit, title emptied, Save | "It just reset and it was like nothing happened." The old title is back, no message. [Screenshot](evidence/manual/H-04-emptied-title-old-title-is-back.png) | **Failed**, BUG-010 |
| H-05 | Keyboard: Labels, "feature", Enter, Tab, reload | [Menus stay open](evidence/manual/H-05-after-tab-menus-stay-open.png) on top of each other. [After the reload](evidence/manual/H-05-after-reload-label-is-lost.png) the label is missing | **Failed**, BUG-004 |
| H-06 | The same, but Escape after Enter | [The label is saved](evidence/manual/H-06-escape-saves.png) | Passed |
| H-07 | Keyboard: Assignees, "alice", Enter, Tab, reload | [alice is not assigned](evidence/manual/H-07-after-reload-assignee-is-lost.png) | **Failed**, BUG-004 |
| H-08 | Keyboard: from the description to the comment field | "It jumps over write and preview" | **Failed**, BUG-007 |
| H-09 | 320 pixels: issue list, filter Assignee | The list fits. The menu "is cropped out" at the left, the names are readable. [Screenshot](evidence/manual/H-09-assignee-filter-320px.png) | **Failed**, BUG-006 |
| H-10 | 320 pixels: navigation menu | Complete, nothing cut off. [Screenshot](evidence/manual/H-10-navigation-320px.png) | Passed |
| H-11 | 320 pixels: open an issue, comment, close | Works, no problem reported. [Screenshot](evidence/manual/H-11-closed-320px.png) | Passed |
| H-12 | 200 % zoom: create an issue | Works. Create Issue is below the visible area, the tester asked where it is. [Screenshot](evidence/manual/H-12-zoom-200-percent.png) | Passed, with a note |
| H-13 | Narrator: choose a label | Reads "link, bug", "link, documentation", "link, feature". Never says that an entry is selected, also not for a label that is already set | **Failed**, BUG-005 |
| H-14 | Narrator: close the issue | Says that the page has finished loading and reads the navigation. Not that the issue is closed. [Screenshot](evidence/manual/H-14-closed-with-narrator.png) | **Failed**, BUG-011 |
| H-15 | Narrator: title of spaces, Create Issue | The message is visible but not read. Narrator reads it only after a click on it. [Screenshot](evidence/manual/H-15-message-not-announced.png) | **Failed**, BUG-015, new |

What Narrator said: [narrator-speech.txt](evidence/manual/narrator-speech.txt)

## Attempts without a clear result

| Attempt | What happened | Treatment |
|---|---|---|
| H-05, first try | The label was saved. The tester had clicked on the page when returning from another window, and such a click saves | Repeated without leaving the browser |
| H-07, first try | `bob` instead of `alice` was assigned and saved. The exact input is not known. In 14 scripted variations, only Escape or a click on the page saved | Not counted, repeated |
| H-13, first try | Narrator read the labels, but no label was saved. The exact input is not known | Not counted for saving. In the next try the label was saved |

## What the session changed

- **BUG-005 was too general.** It said that the menus tell a screen reader nothing. That is true for Orca, not for Narrator.
- **BUG-015 is new.** Orca reads the error message, so the scripted session had rated it as good.
- BUG-004, BUG-006, BUG-007, BUG-010 and BUG-011 were confirmed by hand on Windows.

## Limits

- One person and one session. The tester does not use a screen reader every day.
- The small screen was the device mode of Chrome, not a phone.
- At 200 % the large window still had about 970 CSS pixels. The narrower case of 640 pixels is covered by the automated tests.
- NVDA was not tested.
