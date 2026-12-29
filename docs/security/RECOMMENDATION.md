# Release Recommendation - Access Control, Gitea 1.25.5 (QA-015)

**Recommendation: NO-GO for wider adoption with 1.25.5.** Upgrade first. The critical defect and both defects of high severity do not occur in the newer versions that were tested.

Date: 2026-12-29. Details: [defects](BUG-REPORTS.md), [risks](RISK-ASSESSMENT.md), [matrix](PERMISSIONS-MATRIX.md), [execution report](EXECUTION-REPORT.md).

## Do permission changes take effect at once and everywhere?

**For direct access, yes.** The browser, the API, Git over HTTP and Git over SSH gave the same decision for every role, and every change applied to the next request, without signing out. No refused operation changed anything.

**For indirect access, no.** Some ways do not check the permission again:

| Defect | Severity | Blocks the adoption |
|---|---|---|
| BUG-023: a removed user gets **new** private code through an old fork, with one click | Critical | Yes |
| BUG-024: users with read access can change the wiki. In public repositories, every user | High | Yes |
| BUG-025: a token that may only read the profile can read and change private code | High | Yes |
| BUG-026 to BUG-030: LFS authorizations, names, titles and descriptions | Medium | No, but the consequences must be known |
| BUG-031: topics | Low | No |

More teams mean more changes of teams, and every one is an opportunity for BUG-023.

## Which version?

| Version | Assessment |
|---|---|
| 1.25.5 | The last version of 1.25. No correction can be expected there |
| 1.26.4 | The blocking defects do not occur. But it is affected by [CVE-2026-58443](https://cybersecuritynews.com/gitea-vulnerability/), rated critical and fixed in 1.27.0. **Not recommended** |
| 1.27.3 | The blocking defects do not occur. Not the newest line any more |
| **29.0.0** | The blocking defects do not occur, and the fewest others remain. **Recommended as the target, after its own validation** |

This ticket does not approve 29.0.0. Only the defect tests were assessed there. The complete validation is a follow-up ticket (decision of the review).

## Conditions for the adoption

1. Validate the upgrade to the chosen version with the suite of QA-011, including the rollback.
2. Run `npm run authorize` with it. Review the 12 failures that were seen with 29.0.0, and update the matrix.
3. BUG-023, BUG-024 and BUG-025 do not occur.
4. Define what happens when somebody leaves a team: forks, open pull requests, deploy keys and webhooks (RISK-10 to RISK-12).
5. Rule: no confidential words in names of repositories, titles and topics, as long as BUG-027, BUG-029 and BUG-031 exist.

## Until then

For the teams that already use 1.25.5:

- Delete the forks of users who lost their access. Check the forks before a public repository becomes private.
- Disable wikis that are not needed. Check the history of the others.
- Treat every token as if it had all scopes. Replace tokens that were given to tools, or give them to accounts with few permissions.

## Follow-up

1. Create the ticket for the complete validation of the target version.
2. Check whether somebody has already used BUG-023: compare the forks of former collaborators with the original.
3. Report BUG-027 and BUG-031 to the Gitea project, according to its rules for security reports. Whether it already knows them was not researched.
