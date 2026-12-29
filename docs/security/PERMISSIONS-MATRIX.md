# Role and Permissions Matrix - Gitea 1.25.5 (QA-015)

Observed behaviour of a private repository that belongs to a user. Every cell is an executed test, not a copy of the documentation. "No" means refused, and the complete state of the application was unchanged. "(read)" marks operations that change nothing.

In addition, SWEEP-01 to SWEEP-03 send all 255 operations on repositories that Gitea lists in its API description, as far as they apply to the role.

### Browser

| Test | Operation | Anonymous | Unrelated user | Read | Write | Administrator | Owner |
|---|---|---|---|---|---|---|---|
| MATRIX-01 | Open the repository and a file (read) | No | No | Yes | Yes | Yes | Yes |
| MATRIX-02 | Download a file and an archive (read) | No | No | Yes | Yes | Yes | Yes |
| MATRIX-03 | Open an issue and its attachment (read) | No | No | Yes | Yes | Yes | Yes |
| MATRIX-04 | Open the wiki and a release (read) | No | No | Yes | Yes | Yes | Yes |
| MATRIX-05 | Create an issue | No | No | Yes | Yes | Yes | Yes |
| MATRIX-06 | Create a file on a branch | No | No | No | Yes | Yes | Yes |
| MATRIX-07 | Create a label | No | No | No | Yes | Yes | Yes |
| MATRIX-08 | Create a release | No | No | No | Yes | Yes | Yes |
| MATRIX-09 | Open the settings (read) | No | No | No | No | Yes | Yes |
| MATRIX-10 | Change the description | No | No | No | No | Yes | Yes |
| MATRIX-11 | Add a webhook | No | No | No | No | Yes | Yes |
| MATRIX-12 | Protect a branch | No | No | No | No | Yes | Yes |
| MATRIX-13 | Add a secret for Actions | No | No | No | No | Yes | Yes |
| MATRIX-14 | Delete the repository | No | No | No | No | No | Yes |

### REST API

| Test | Operation | Anonymous | Unrelated user | Read | Write | Administrator | Owner |
|---|---|---|---|---|---|---|---|
| MATRIX-15 | Read the repository, a file and an issue (read) | No | No | Yes | Yes | Yes | Yes |
| MATRIX-16 | List the collaborators (read) | No | No | Yes | Yes | Yes | Yes |
| MATRIX-17 | Create an issue | No | No | Yes | Yes | Yes | Yes |
| MATRIX-18 | Comment on an issue | No | No | Yes | Yes | Yes | Yes |
| MATRIX-19 | Request a review | No | No | Yes | Yes | Yes | Yes |
| MATRIX-20 | Close an issue of another user | No | No | No | Yes | Yes | Yes |
| MATRIX-21 | Create a file | No | No | No | Yes | Yes | Yes |
| MATRIX-22 | Create and delete a branch | No | No | No | Yes | Yes | Yes |
| MATRIX-23 | Create a release | No | No | No | Yes | Yes | Yes |
| MATRIX-24 | Create a label | No | No | No | Yes | Yes | Yes |
| MATRIX-25 | Merge a pull request | No | No | No | Yes | Yes | Yes |
| MATRIX-26 | Change the description | No | No | No | No | Yes | Yes |
| MATRIX-27 | Add a collaborator | No | No | No | No | Yes | Yes |
| MATRIX-28 | Add a webhook | No | No | No | No | Yes | Yes |
| MATRIX-29 | Protect a branch | No | No | No | No | Yes | Yes |
| MATRIX-30 | List the deploy keys (read) | No | No | No | No | Yes | Yes |
| MATRIX-31 | Add a secret for Actions | No | No | No | No | No | Yes |
| MATRIX-32 | Transfer the repository | No | No | No | No | No | Yes |
| MATRIX-33 | Delete the repository | No | No | No | No | No | Yes |

### Git HTTP

| Test | Operation | Anonymous | Unrelated user | Read | Write | Administrator | Owner |
|---|---|---|---|---|---|---|---|
| MATRIX-34 | Clone the code (read) | No | No | Yes | Yes | Yes | Yes |
| MATRIX-35 | Clone the wiki (read) | No | No | Yes | Yes | Yes | Yes |
| MATRIX-36 | Push to a branch | No | No | No | Yes | Yes | Yes |
| MATRIX-37 | Push a tag | No | No | No | Yes | Yes | Yes |
| MATRIX-38 | Delete a branch | No | No | No | Yes | Yes | Yes |
| MATRIX-39 | Push to the wiki | No | No | **Yes, BUG-024** | Yes | Yes | Yes |
| MATRIX-40 | Open a pull request with a push (refs/for) | No | No | Yes | Yes | Yes | Yes |
| MATRIX-41 | Download an LFS object (read) | No | No | Yes | Yes | Yes | Yes |
| MATRIX-42 | Upload an LFS object | No | No | No | Yes | Yes | Yes |

### Git SSH

| Test | Operation | Anonymous | Unrelated user | Read | Write | Administrator | Owner |
|---|---|---|---|---|---|---|---|
| MATRIX-43 | Clone the code (read) | - | No | Yes | Yes | Yes | Yes |
| MATRIX-44 | Clone the wiki (read) | - | No | Yes | Yes | Yes | Yes |
| MATRIX-45 | Push to a branch | - | No | No | Yes | Yes | Yes |
| MATRIX-46 | Push a tag | - | No | No | Yes | Yes | Yes |
| MATRIX-47 | Delete a branch | - | No | No | Yes | Yes | Yes |
| MATRIX-48 | Push to the wiki | - | No | No | Yes | Yes | Yes |
| MATRIX-49 | Open a pull request with a push (refs/for) | - | No | Yes | Yes | Yes | Yes |
The administrator of the site has the permissions of the owner in every repository.

## Teams of an organization

| Situation | Result (TEAM-01, TEAM-02) |
|---|---|
| Member of several teams | The highest permission counts |
| Team and direct permission | The highest permission counts. Leaving the team does not remove the direct one |
| Team with all repositories | Its members can use new repositories at once |
| Left the team, removed from the organization, team reduced or deleted, repository taken from the team | Applies to the next request in the browser, the API and Git |

## Intended behaviour that may surprise

These are not defects.

| Behaviour | Why it is intended |
|---|---|
| A read-only collaborator can create issues, comment, react, review and open pull requests | This is the discussion, not the code. The branch does not change |
| A read-only collaborator can push to `refs/for/...` | Documented [AGit workflow](https://docs.gitea.com/usage/issues-prs/agit/): it opens a pull request |
| A read-only collaborator can request and withdraw reviews of any pull request | The source code names all collaborators explicitly (`CanDoerChangeReviewRequests`) |
| A read-only collaborator can fork a private repository | The fork is private too. See [RISK-10](RISK-ASSESSMENT.md) |
| Editing pages open for a read-only collaborator | Gitea offers to save the change in a fork |
| Collaborators see the list of all collaborators | Needed for assignments and mentions |
| 404 instead of 403 for pages without permission | Hides that something exists |
| An administrator of the repository cannot delete or transfer it | Reserved for the owner |

## Difference between the interfaces

An administrator of the repository can add secrets for Actions in the browser, but the REST API refuses it (MATRIX-13 and MATRIX-31). The stricter interface is the API, so nobody gets more than intended. Reported as an observation.
