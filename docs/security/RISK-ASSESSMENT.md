# Security Risk Assessment - Access Control, Gitea 1.25.5 (QA-015)

## Risks from the defects

| Defect | What must be given | Demonstrated impact | Likelihood in a larger organization | Risk |
|---|---|---|---|---|
| BUG-023 | A fork from before | All new private code is readable, without a time limit | High: people change teams all the time, and Gitea offers the button | **Critical** |
| BUG-024 | Read access. For public repositories: any account | Wiki pages are changed | Medium: one normal `git push` | **High** |
| BUG-025 | A token of a user who may write, with any scope | Private code is read and changed | Medium: limited tokens are given to tools because they are thought to be harmless | **High** |
| BUG-026 | An LFS authorization of the last 24 hours | Known objects, names of locked files, storage | Low | Medium |
| BUG-027 | An account. For archived repositories: nothing | The existence of a name is confirmed | Medium | Medium |
| BUG-028 | The old name | The new name is revealed | Low | Medium |
| BUG-029 | Notifications, stars or a fork from before | New titles and descriptions | High: needs no action | Medium |
| BUG-030 | A `public-only` token | Names and descriptions of private repositories | Low | Medium |
| BUG-031 | Nothing | A word without its repository | Low | Low |

## Risks from intended behaviour

Not defects. The numbers continue the list of [QA-014](../integration/INTEGRATION-RISKS.md).

| ID | Behaviour | Consequence | Safeguard | Test |
|---|---|---|---|---|
| RISK-10 | A removed user keeps the own private fork with the content up to the removal | The copy stays on the server. The owner of the original cannot see or delete it | Site administrator deletes the forks when somebody leaves | KEEP-01 |
| RISK-11 | An open pull request from a fork is still updated after the removal | A user without access can add commits to a proposal. Branches do not change | Close open pull requests of removed users. Review the last commit before a merge | KEEP-02 |
| RISK-12 | Deploy keys and webhooks of a former administrator stay active | Whoever has the key can still read and push. The webhook still sends the commits to its address | Check keys and webhooks whenever an administrator is removed | KEEP-03 |
| RISK-13 | Content that was downloaded or cloned before cannot be taken back | Applies to every Git server | Change passwords and keys that were in the repository | - |
| RISK-14 | A download that is already running is completed | Only the content that was requested before. The next request is refused. **A running push is refused at the end** | None needed | RUN-01, RUN-02 |

**Access to the server or a copy?** RISK-10 and RISK-13 are copies of content that the user was allowed to see. BUG-023, BUG-026, BUG-029, RISK-11 and RISK-12 are continued access to the server.

## Published vulnerabilities that were not tested here

1.25.5 is the last version of 1.25. Later versions fix further vulnerabilities in the same area, according to the project and the advisories. They were **not reproduced** here:

| CVE | Subject | Fixed in |
|---|---|---|
| CVE-2026-27775 | A push to several branches: the permission of the first one is used for all | 1.26.3 |
| CVE-2026-26231 | Changes by users with read access through "Allow edits from maintainers" | 1.26.2 |
| CVE-2026-28740 | LFS objects of private repositories without access to the code | 1.26.3 |
| CVE-2026-27771 | Private packages and container images | 1.26.2 |
| CVE-2026-58443 | `public-only` token changes a private branch through a pull request. Rated critical | 1.27.0 |

Sources: [1.26.2](https://blog.gitea.com/release-of-1.26.2/), [1.26.3 and 1.26.4](https://blog.gitea.com/release-of-1.26.3-and-1.26.4/), [CVE-2026-58443](https://cybersecuritynews.com/gitea-vulnerability/). The list is not complete.
