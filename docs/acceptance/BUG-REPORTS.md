# Bug Reports - Issue Workflow, Gitea 1.25.5 (QA-013)

| Bug ID | Title | Severity | WCAG | Criterion |
|---|---|---|---|---|
| BUG-004 | Labels and assignees chosen with the keyboard are lost when the menu is left with Tab | High | 2.4.11 | UAT-006 |
| BUG-005 | The label and assignee menus tell a screen reader nothing | High | 4.1.2 | UAT-007, UAT-008 |
| BUG-008 | Controls have no accessible name | High | 4.1.2, 1.3.1 | UAT-007 |
| BUG-006 | The assignee filter is cut off on small screens | Medium | 1.4.10 | UAT-005, UAT-009 |
| BUG-007 | The preview cannot be opened with the keyboard | Medium | 2.1.1 | UAT-006 |
| BUG-009 | The upload area does not show the focus | Medium | 2.4.7 | UAT-007 |
| BUG-010 | An empty new title is discarded without a message | Medium | 3.3.1 | UAT-003, UAT-008 |
| BUG-011 | A changed status is not announced and the focus is lost | Medium | - | UAT-008 |
| BUG-014 | The contrast of buttons, links and the status is too low | Medium | 1.4.3 | UAT-007 |
| BUG-012 | A comment of spaces is accepted with Ctrl+Enter | Low | - | UAT-003 |
| BUG-013 | Error messages are not understandable | Low | - | UAT-003 |

**Environment:** Gitea 1.25.5, PostgreSQL 14, Chrome 159, Linux, and with the upgraded installation of QA-011 in CI. **Reproducibility:** always. **Tests:** `tests/acceptance/acceptance-defects.spec.ts`, one or more for each defect. BUG-001 to BUG-003 belong to [QA-011](../BUG-REPORTS.md).

**Preconditions** unless stated otherwise: a private repository with labels and an issue, signed in with write access, issue page open.

## BUG-004 - Labels and assignees chosen with the keyboard are lost when the menu is left with Tab

**Severity:** High. Silent loss of a change.

1. Press Tab until the field "Filter Label" or "Filter Assignee" has the focus. The menu opens.
2. Type the name of an entry and press Enter. A check mark appears.
3. Press Tab until the focus is behind the menu.

**Expected:** The menu closes and the selection is saved, as with a click outside.

**Actual:** The menu stays open and covers the controls behind it, which also get the focus. Nothing is saved, and there is no message. If the page is left now, the selection is lost.

**Workaround:** Press Escape after the selection.

**Evidence:** [screenshot](evidence/BUG-004-menu-left-with-tab.png): `alice` is checked, the focus is already on the button of the due date, the issue has no assignee.

## BUG-005 - The label and assignee menus tell a screen reader nothing

**Severity:** High. Without sight, nobody can know what is selected.

1. Start a screen reader and press Tab until "Filter Label" has the focus.
2. Press Down twice, then Enter.

**Expected:** The entry and its selection are announced.

**Actual:** Orca is silent. The focused field has neither `aria-expanded` nor `aria-activedescendant`, and a checked entry has no `aria-selected`.

**Probable cause:** `web_src/js/modules/fomantic/dropdown.ts` sets the attributes on `input.search`. The field in the sidebar does not have this class, so they go to the surrounding element, which does not have the focus.

**Evidence:** [speech output](evidence/screen-reader-orca.txt), section "Labels"

## BUG-006 - The assignee filter is cut off on small screens

**Severity:** Medium

1. Open the issue list with a width of 320 CSS pixels.
2. Open the filter "Assignee".

**Expected:** The menu is completely visible.

**Actual:** The left part is outside the screen and cannot be scrolled into view. The search field and the beginning of the names are not visible.

The font of the device decides how much is missing and up to which width:

| Font | Missing at 320 | Cut off at 360 to 390 |
|---|---|---|
| Inter | 90 pixels | Yes |
| Liberation Sans | 60 pixels | No |
| DejaVu Sans | 41 pixels | No |

At 412 pixels it fits with all three. The fonts of real phones were not tested.

**Evidence:** [screenshot](evidence/BUG-006-assignee-filter-320px.png)

## BUG-007 - The preview cannot be opened with the keyboard

**Severity:** Medium

1. On a new issue or an issue page, press Tab through the editor.

**Expected:** "Write" and "Preview" get the focus and can be activated.

**Actual:** Both are skipped. They are links without an address (`<a data-tab-for="...">`) and have no role as tabs.

## BUG-008 - Controls have no accessible name

**Severity:** High

| Control | What a screen reader gets |
|---|---|
| Reactions, menu of a comment | "menu" |
| Monospace font | "push button", the tooltip follows later |
| Field for a changed title | Only its content |
| Button next to the due date, button next to the dependency | "push button" |
| Field for a dependency | No label |

**Expected:** Every control has a name that describes its purpose.

## BUG-009 - The upload area does not show the focus

**Severity:** Medium

1. On a new issue, press Tab until the area "Drop files or click here to upload." has the focus. Enter opens the file dialog, so it does have the focus.

**Expected:** The focus is visible.

**Actual:** The area looks exactly the same.

**Evidence:** [without and with the focus](evidence/BUG-009-upload-area-without-and-with-focus.png)

## BUG-010 - An empty new title is discarded without a message

**Severity:** Medium

1. Select "Edit" next to the title, delete the text and select "Save".

**Expected:** A message explains that a title is necessary. The field stays open.

**Actual:** The page reloads with the old title. The user can believe that the change was saved.

## BUG-011 - A changed status is not announced and the focus is lost

**Severity:** Medium

1. Start a screen reader and activate "Close Issue" with the keyboard.

**Expected:** The new status is announced, or the focus is at a place that shows it.

**Actual:** The page reloads. The screen reader reads the unchanged title of the page, and the focus is at the top. It takes about 45 presses of Tab to get back.

**Evidence:** [speech output](evidence/screen-reader-orca.txt), section "Close"

## BUG-012 - A comment of spaces is accepted with Ctrl+Enter

**Severity:** Low

1. Type only spaces as a comment. The button "Comment" is disabled.
2. Press Ctrl+Enter.

**Expected:** Nothing is sent, as with the button.

**Actual:** The comment is stored and shown as "No description provided." Read access is enough for this.

**Evidence:** [screenshot](evidence/BUG-012-blank-comment.png)

## BUG-013 - Error messages are not understandable

**Severity:** Low. The entered text is kept.

| Situation while an issue is submitted | Actual message | Expected |
|---|---|---|
| Connection lost | "Error request: TypeError: Failed to fetch" | The server cannot be reached, the text is kept |
| Session ended | "Error 400: Invalid CSRF token." | Sign in again, the text is kept |

**Evidence:** [screenshot](evidence/BUG-013-lost-connection.png)

## BUG-014 - The contrast of buttons, links and the status is too low

**Severity:** Medium. Default light theme.

| Text | Contrast | Required |
|---|---|---|
| "Open" on green | 2.56 | 4.5 |
| "New Issue" on blue, links on white | 3.98 | 4.5 |
| Links in the footer | 3.72 | 4.5 |
