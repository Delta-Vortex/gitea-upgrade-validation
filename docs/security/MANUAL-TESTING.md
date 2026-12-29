# Manual Testing Evidence - Access Control, Gitea 1.25.5 (QA-015)

Tested on 2026-12-29 in Chrome on Linux and in a terminal, on the isolated installation. The results were compared with the database. Confirmed findings became automated tests afterwards.

**Data:** the private repository `alice/payroll` with synthetic files. Three users were signed in at the same time and never signed out: alice (owner), wendy (administrator), carol (read).

## Browser

| ID | Tested | Observation | Result |
|---|---|---|---|
| S-01 | Roles on the page of the collaborators | Read, Write and Administrator are shown as assigned. Only wendy and alice see "Settings" | Passed |
| S-02 | wendy has the settings open. alice reduces her to read. wendy changes the description and saves | 404. She is still signed in and can still read. The description in the database is unchanged | Passed |
| S-03 | alice removes carol, who opens the repository in the same session | 404, the same page as for a missing repository | Passed |
| S-04 | carol opens the fork that she made before | "This branch is 1 commit behind", with a button to update it. After "Confirm" the fork has the file created after the removal | **Failed**, BUG-023 |
| S-05 | carol, read-only again, pushes to the wiki over HTTP. The page before and after | The page has no button to edit it. After the push, the page is changed, "carol edited this page" | **Failed**, BUG-024 |
| S-06 | alice renames the repository. An anonymous visitor opens the old address | The page shows 404, but the address bar shows the new name | **Failed**, BUG-028 |
| S-09 | alice changes the title of an issue after the removal. carol opens her notifications | The list shows the new title | **Failed**, BUG-029 |

## Terminal

Commands and answers: [terminal.txt](evidence/terminal.txt)

| ID | Tested | Observation | Result |
|---|---|---|---|
| S-07 | Token with `read:user`: API, download, clone, push | The API refuses it. Download, clone and push work when the token is sent in a header. The same push with user name and token is refused | **Failed**, BUG-025 |
| S-08 | Clone and push as a user without access, to a private and to a missing repository | Different messages | **Failed**, BUG-027 |
| S-10 | LFS authorization, used again after the removal | The object is delivered | **Failed**, BUG-026 |

## Exploration

**Charter:** explore indirect ways to a private repository after the access was lost, to find ways that the permission check forgets.

- Lists, feeds, search, notifications, stars, mail: 22 API lists and 30 pages searched for the name and the marker. → BUG-029, BUG-031. No mail after a removal (LIFE-04).
- Numbers of comments, labels, milestones, files, hooks and keys of another private repository in the address of the own one: always refused (ISO-01).
- Texts that mention another private repository: only the written text is shown, not the title.
- A Git connection over SSH that stays open during the removal shows no branch that was created afterwards. The same happens without a removal, so this is no protection.
- Pushes, also forced ones, of a read-only collaborator to branches, tags, notes and pull requests of others: refused.

## Corrected during the session

The first attempt of S-04 seemed to pass, because the dialog after "Sync fork" was not confirmed. The step was repeated with the confirmation.
