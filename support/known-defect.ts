import { expect, test } from '@playwright/test';

/**
 * Confirmed defects of the target version (docs/BUG-REPORTS.md, docs/acceptance/BUG-REPORTS.md,
 * docs/integration/BUG-REPORTS.md, docs/security/BUG-REPORTS.md). Their tests keep the normal assertions and FAIL while the
 * defect exists.
 */
export const bugs = {
  'BUG-001': 'SSH access to a wiki opens the code repository instead',
  'BUG-002': 'Repeated workflow runs hang forever and cannot be cancelled',
  'BUG-003': 'Mail is sent with an invalid sender address',
  // Issue workflow of 1.25.5, docs/acceptance/BUG-REPORTS.md
  'BUG-004': 'Labels and assignees chosen with the keyboard are lost when the menu is left with Tab',
  'BUG-005': 'The label and assignee menus do not expose which entry is active or selected',
  'BUG-006': 'The assignee filter is cut off on small screens',
  'BUG-007': 'The preview cannot be opened with the keyboard',
  'BUG-008': 'Controls have no accessible name',
  'BUG-009': 'The upload area does not show the focus',
  'BUG-010': 'An empty new title is discarded without a message',
  'BUG-011': 'A changed status is not announced and the focus is lost',
  'BUG-012': 'A comment of spaces is accepted with Ctrl+Enter',
  'BUG-013': 'Error messages are not understandable',
  'BUG-014': 'The contrast of buttons, links and the status is too low',
  // Webhooks of 1.25.5, docs/integration/BUG-REPORTS.md
  'BUG-016': 'An edit through the API silently removes settings of a webhook',
  'BUG-017': 'An event that is lost in a redirect is recorded as delivered',
  'BUG-019': 'A new secret sent through the API is ignored without an error',
  'BUG-020': 'The assigned event of a new issue has invalid dates and is sent before the opened event',
  'BUG-022': 'The test button reports success but sends nothing to a webhook without push events',
  // Access control of 1.25.5, docs/security/BUG-REPORTS.md
  'BUG-023': 'A fork still gets new commits of a private repository after the access was removed',
  'BUG-024': 'Users with read access can change the wiki with Git over HTTP',
  'BUG-025': 'The scopes of a token are not enforced for downloads and for Git with a token header',
  'BUG-026': 'An LFS authorization stays valid after the access was reduced or removed',
  'BUG-027': 'Git reveals whether a private repository exists',
  'BUG-028': 'The old address of a renamed private repository reveals its new name to everybody',
  'BUG-029': 'Current titles and descriptions stay visible after the access was lost',
  'BUG-030': 'A token for public repositories only lists private ones',
  'BUG-031': 'The public list of topics contains topics of private repositories',
} as const;

export const DEFECT = 'issue';
export const REGISTERED = 'registered-behaviour';
export const OBSERVED = 'observed-behaviour';

/** `behaviour` is what the defect does today. Another wrong behaviour is reported as a new failure. */
export function knownDefect(bug: keyof typeof bugs, behaviour: string) {
  return {
    annotation: [
      { type: DEFECT, description: `${bug}: ${bugs[bug]}` },
      { type: REGISTERED, description: behaviour },
    ],
  };
}

/** Compares the behaviour and records it for the summary. The last step of a known-defect test. */
export function expectBehaviour(observed: string, expected: string): void {
  test.info().annotations.push({ type: OBSERVED, description: observed });
  expect(observed).toBe(expected);
}
