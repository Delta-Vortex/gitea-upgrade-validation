# Exploratory Session Notes (QA-013)

2026-12-28, Gitea 1.25.5, Chrome 159 on Linux. The sessions were driven step by step with scripts that send real key presses and clicks. The results were judged from screenshots, the measured page and the speech output. They are observations, not automated assertions. The session by hand is in [MANUAL-SESSION.md](MANUAL-SESSION.md). Confirmed findings became tests afterwards.

## Session 1: layout and tab order

**Charter:** explore the issue list, a new issue and an issue page as `bob` to find navigation problems.

- From the top of an issue page it takes about 45 presses of Tab to the button "Close Issue". There is no link to skip the navigation. Landmarks and headings exist, so WCAG 2.4.1 is met.
- "Write" and "Preview" are links without an address and never get the focus. → BUG-007
- Tab opens every sidebar menu and then stops at each entry of it.
- The title of a new issue has the focus at once.
- The disabled filters "Milestone" and "Project" are tab stops without a visible focus. They do nothing, so this is only a note.

## Session 2: wrong input and interruptions

**Charter:** explore the forms as `carol` with invalid data, a lost connection and a lost session to find lost text and unclear messages.

| Try | Observation |
|---|---|
| Empty title | Message of the browser, focus on the title, text kept |
| Title of spaces | "Title cannot be empty", text kept |
| 300 characters | The field stops at 255 without a message. If the limit is removed, the server refuses with "form.Title must contain...". Users cannot reach this message |
| Lost connection | "Error request: TypeError: Failed to fetch", text kept. → BUG-013 |
| Lost session | "Error 400: Invalid CSRF token.", text kept, no hint to sign in again. → BUG-013 |
| Comment of spaces | Button disabled, but Ctrl+Enter stores it. An empty field is refused. → BUG-012 |
| Emptied title | The page reloads with the old title, no message. → BUG-010 |
| Label changed while a comment is written | The browser asks before the text is lost. Good |

## Session 3: keyboard only

**Charter:** complete the workflow as `bob` without a pointer.

- Creating, commenting, closing and the file dialog work.
- Choosing a label with Enter shows a check mark. Escape saves it. Tab does not: the menu stays open over the next controls, nothing is stored. A later mouse click outside stored it. → BUG-004
- After closing, commenting or labelling, the page reloads and the focus starts at the top. → BUG-011

## Session 4: small screens, zoom and long content

**Charter:** explore the pages at 320 and 390 pixels and at 200 % zoom to find cut off content.

- Title without spaces, long address, wide table, long code: no horizontal scrolling of the page.
- All filters, menus and the navigation were opened. Only the assignee filter leaves the screen: 90 pixels at the left, up to a width of 390. At 412 it fits. A later check showed that this depends on the font. → BUG-006
- Real zoom of 200 % (Ctrl and +) in a window of 1280 pixels: create, comment and close work. [Screenshot](evidence/zoom-200-percent-chrome.png)
- Text spacing of WCAG 1.4.12: nothing cut off.
- The link counters for watchers, stars and forks are 20 to 23 pixels wide, less than 24.

## Session 5: screen reader

**Charter:** complete the workflow with Orca and note what is announced. [Speech output](evidence/screen-reader-orca.txt)

| Step | Announced |
|---|---|
| New issue | "Title entry required." Good |
| Title of spaces | "Title cannot be empty". Good with Orca. Narrator does not read it → BUG-015 |
| Empty title | "Title entry required." The message of the browser itself was not heard |
| Issue created | Title of the new page. Good |
| Down, Down, Enter in the label menu | **Nothing** with Orca. Narrator reads the names, but not the selection → BUG-005 |
| Issue closed | Only the unchanged title of the page, **not the status** → BUG-011 |
| Edit | "Screen reader issue", the old title, but not what the field is → BUG-008 |
| Emptied title saved | Only the title of the page → BUG-010 |
| Menus of a comment | "menu", twice, without a purpose → BUG-008 |

## Session 6: private issues

**Charter:** try to reach issues of a private repository without access.

- Pages, feeds, labels, users, suggestions and the API answer 404. The page for a new issue sends visitors to the sign-in.
- Another public issue that mentions a private one shows only the text that its author wrote, no title.
- `carol` sent the requests of hidden buttons directly: refused.

## Session 7: version 1.27.3

**Charter:** find out whether 1.27.3 solves the defects. Clean installation, known-defect tests, and BUG-004 and BUG-005 checked separately because the menu changed.

- All of them still exist, details in the [recommendation](RECOMMENDATION.md#an-upgrade-to-1273-does-not-solve-it).
- Seen once and not examined further: in the label menu of 1.27.3, typing a name and pressing Enter did not select the match.
- Some acceptance tests need changes before they can judge 1.27.
